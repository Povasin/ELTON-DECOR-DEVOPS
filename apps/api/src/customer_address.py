import logging
from collections import defaultdict
from typing import Annotated, Any
from unicodedata import category

import httpx2
from anyio import CapacityLimiter, to_thread
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.security import APIKeyCookie
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool

from .customer_auth import (
    SESSION_COOKIE,
    AuthRoute,
    _cookie_token,
    _origin,
    require_customer_session,
)

ADDRESS_SUGGESTIONS_PATH = "/api/customer/checkout/address-suggestions"
PHOTON_URL = "https://photon.komoot.io/api/"
MAX_SUGGESTIONS = 5
MAX_PROVIDER_FEATURES = 20
MAX_QUERY_LENGTH = 160
MAX_ADDRESS_THREADS = 4

customer_session = APIKeyCookie(
    name="__Host-" + SESSION_COOKIE, scheme_name="CustomerSession", auto_error=False
)
router = APIRouter(route_class=AuthRoute, dependencies=[Depends(customer_session)])


class AddressQueryLogFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        # Both loggers interpolate their target from positional arguments.
        args = record.args
        if isinstance(args, tuple) and len(args) == 5:
            if record.name == "uvicorn.access" and isinstance(args[2], str):
                path = args[2].partition("?")[0]
                if path in (ADDRESS_SUGGESTIONS_PATH, ADDRESS_SUGGESTIONS_PATH + "/"):
                    record.args = (*args[:2], path, *args[3:])
            if record.name == "httpx2":
                url = str(args[1]).partition("?")[0]
                if url == PHOTON_URL:
                    record.args = (args[0], url, *args[2:])
        return True


address_query_log_filter = AddressQueryLogFilter()


class AddressSuggestions(BaseModel):
    suggestions: list[str] = Field(max_length=MAX_SUGGESTIONS)


class AddressSuggestionsUnavailable(Exception):
    pass


def _component(properties: dict[str, Any], key: str) -> str:
    value = properties.get(key)
    if key == "housenumber" and type(value) is int and 0 <= value <= 1_000_000:
        value = str(value)
    if (
        not isinstance(value, str)
        or len(value) > 160
        or any(category(character).startswith("C") for character in value)
    ):
        return ""
    return " ".join(value.split())


def _join_components(*parts: str) -> str:
    seen: set[str] = set()
    unique = []
    for part in parts:
        key = part.casefold()
        if key and key not in seen:
            seen.add(key)
            unique.append(part)
    return ", ".join(unique)


def _address_label(properties: dict[str, Any]) -> tuple[str, str] | None:
    country = properties.get("countrycode")
    if isinstance(country, str) and country.upper() != "RU":
        return None
    name = _component(properties, "name")
    street = _component(properties, "street")
    house = _component(properties, "housenumber")
    place = (
        _component(properties, "city")
        or _component(properties, "locality")
        or _component(properties, "district")
    )
    region = _component(properties, "state") or _component(properties, "county")
    if (street or house) and (place or street or name):
        return _join_components(place, street or name, house), region
    if name or place:
        if not place or not name or place.casefold() == name.casefold():
            return _join_components(name or place, region), ""
        return _join_components(place, name), region
    return None


def _labels(payload: dict[str, Any]) -> list[str]:
    features = payload.get("features")
    if not isinstance(features, list):
        raise AddressSuggestionsUnavailable
    labels = []
    regions: dict[str, set[str]] = defaultdict(set)
    for feature in features[:MAX_PROVIDER_FEATURES]:
        properties = feature.get("properties") if isinstance(feature, dict) else None
        if not isinstance(properties, dict) or not (
            entry := _address_label(properties)
        ):
            continue
        label, region = entry
        labels.append(entry)
        if region:
            regions[label.casefold()].add(region.casefold())

    suggestions: list[str] = []
    seen: set[str] = set()
    for label, region in labels:
        if len(regions[label.casefold()]) > 1:
            label = _join_components(label, region)
        if label.casefold() not in seen:
            suggestions.append(label)
            seen.add(label.casefold())
        if len(suggestions) == MAX_SUGGESTIONS:
            break
    return suggestions


class AddressSuggestionService:
    def __init__(self) -> None:
        self._threads = CapacityLimiter(MAX_ADDRESS_THREADS)
        self._http = httpx2.Client(
            timeout=httpx2.Timeout(4, connect=2),
            follow_redirects=False,
            trust_env=False,
        )

    def close(self) -> None:
        self._http.close()

    def _fetch(self, query: str) -> dict[str, Any]:
        try:
            response = self._http.get(
                PHOTON_URL,
                params={
                    "q": query,
                    "limit": MAX_SUGGESTIONS,
                    "countrycode": "RU",
                    "lang": "default",
                },
            )
            response.raise_for_status()
            payload = response.json()
        except (httpx2.HTTPError, ValueError):
            raise AddressSuggestionsUnavailable from None
        if not isinstance(payload, dict):
            raise AddressSuggestionsUnavailable
        return payload

    def _suggest(self, query: str) -> list[str]:
        return _labels(self._fetch(query))

    async def suggest(self, query: str) -> list[str]:
        return await to_thread.run_sync(self._suggest, query, limiter=self._threads)


def _check_session(request: Request, token: str) -> None:
    with request.app.state.sessions() as session:
        require_customer_session(session, token)


@router.get(
    ADDRESS_SUGGESTIONS_PATH,
    responses={
        200: {
            "headers": {
                "Cache-Control": {"schema": {"type": "string", "const": "no-store"}}
            }
        },
        401: {"description": "Требуется сессия покупателя"},
        503: {"description": "Подсказки адресов временно недоступны"},
    },
)
async def checkout_address_suggestions(
    request: Request,
    q: Annotated[str, Query(min_length=3, max_length=MAX_QUERY_LENGTH)],
) -> AddressSuggestions:
    _, secure = _origin(request.app.state.settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    if not token:
        raise HTTPException(401, "Войдите в личный кабинет")
    await run_in_threadpool(_check_session, request, token)
    query = " ".join(q.split())
    if len(query) < 3 or any(category(character).startswith("C") for character in q):
        raise HTTPException(422, "Введите не менее трёх символов адреса")
    try:
        suggestions = await request.app.state.address_suggestions.suggest(query)
    except AddressSuggestionsUnavailable:
        raise HTTPException(503, "Подсказки адресов временно недоступны") from None
    return AddressSuggestions(suggestions=suggestions)
