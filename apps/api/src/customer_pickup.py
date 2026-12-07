import logging
from bisect import bisect_left, bisect_right
from collections import OrderedDict
from dataclasses import dataclass
from heapq import nsmallest
from math import asin, cos, degrees, radians, sin
from threading import Lock
from time import monotonic
from typing import Annotated
from unicodedata import category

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
from .ozon import OzonClient, OzonNotConfigured, OzonUnavailable
from .schemas import PICKUP_ADDRESS_MAX_LENGTH, PickupPoint

PICKUP_POINTS_PATH = "/api/customer/checkout/pickup-points"
INDEX_TTL = 6 * 3600
DETAIL_TTL = 10 * 60
MISSING_DETAIL_TTL = 2 * 60
ERROR_COOLDOWN = 30
MAX_RESULTS = 50
MAX_CANDIDATES = 100
MAX_CACHED_DETAILS = 8192
EARTH_RADIUS_KM = 6371.0088
PICKUP_TYPE = 1002
MAX_PICKUP_THREADS = 4

customer_session = APIKeyCookie(
    name="__Host-" + SESSION_COOKIE, scheme_name="CustomerSession", auto_error=False
)
router = APIRouter(route_class=AuthRoute, dependencies=[Depends(customer_session)])


class PickupQueryLogFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        # Uvicorn passes the request target, including the query, as its third access-log argument.
        arguments = record.args
        if isinstance(arguments, tuple) and len(arguments) == 5:
            target = arguments[2]
            if (
                isinstance(target, str)
                and target.partition("?")[0] == PICKUP_POINTS_PATH
            ):
                record.args = (*arguments[:2], PICKUP_POINTS_PATH, *arguments[3:])
        return True


pickup_query_log_filter = PickupQueryLogFilter()


class PickupPoints(BaseModel):
    points: list[PickupPoint] = Field(max_length=MAX_RESULTS)


@dataclass(frozen=True, slots=True)
class _Coordinate:
    id: str
    latitude: float
    longitude: float


@dataclass(frozen=True, slots=True)
class _CoordinateIndex:
    points: tuple[_Coordinate, ...]
    latitudes: tuple[float, ...]
    expires_at: float


@dataclass(frozen=True, slots=True)
class _Detail:
    point: PickupPoint | None
    expires_at: float


def _point_id(value: object) -> str | None:
    if type(value) is int and 0 < value < 10**20:
        return str(value)
    if (
        isinstance(value, str)
        and 1 <= len(value) <= 20
        and value.isascii()
        and value.isdecimal()
    ):
        return value.lstrip("0") or None
    return None


def _coordinates(value: object) -> tuple[float, float] | None:
    if not isinstance(value, dict):
        return None
    latitude, longitude = value.get("lat"), value.get("long")
    if (
        type(latitude) in (float, int)
        and type(longitude) in (float, int)
        and -90 <= latitude <= 90
        and -180 <= longitude <= 180
    ):
        return float(latitude), float(longitude)
    return None


def _read_index(ozon: OzonClient) -> _CoordinateIndex:
    rows = ozon.read_delivery_point_coordinates()
    locations: dict[str, _Coordinate] = {}
    for row in rows:
        if not isinstance(row, dict):
            continue
        point_id = _point_id(row.get("map_point_id"))
        location = _coordinates(row.get("coordinate"))
        if point_id and location:
            locations.setdefault(point_id, _Coordinate(point_id, *location))
    if rows and not locations:
        raise OzonUnavailable
    points = tuple(sorted(locations.values(), key=lambda point: point.latitude))
    return _CoordinateIndex(
        points, tuple(point.latitude for point in points), monotonic() + INDEX_TTL
    )


def _read_details(ozon: OzonClient, point_ids: list[str]) -> dict[str, PickupPoint]:
    requested = set(point_ids)
    details: dict[str, PickupPoint] = {}
    for row in ozon.read_delivery_point_details(point_ids):
        if not isinstance(row, dict) or row.get("enabled") is not True:
            continue
        method = row.get("delivery_method")
        if not isinstance(method, dict):
            continue
        point_id = _point_id(method.get("map_point_id"))
        delivery_type = method.get("delivery_type")
        location = _coordinates(method.get("coordinates"))
        address = method.get("address")
        if (
            not point_id
            or point_id not in requested
            or not location
            or not isinstance(delivery_type, dict)
            or delivery_type.get("id") != PICKUP_TYPE
            or not isinstance(address, str)
        ):
            continue
        address = address.strip()
        if (
            not address
            or len(address) > PICKUP_ADDRESS_MAX_LENGTH
            or any(category(char).startswith("C") for char in address)
        ):
            continue
        details[point_id] = PickupPoint(
            id=point_id, address=address, latitude=location[0], longitude=location[1]
        )
    return details


class _Circle:
    def __init__(self, latitude: float, longitude: float, radius_km: float):
        angular_radius = radius_km / EARTH_RADIUS_KM
        self.latitude = latitude
        self.longitude = longitude
        self.latitude_delta = degrees(angular_radius)
        self.latitude_cosine = cos(radians(latitude))
        self.longitude_delta = degrees(
            asin(min(1, sin(angular_radius) / self.latitude_cosine))
        )
        self.max_metric = sin(angular_radius / 2) ** 2

    def distance_metric(self, latitude: float, longitude: float) -> float | None:
        latitude_gap = latitude - self.latitude
        longitude_gap = (longitude - self.longitude + 180) % 360 - 180
        if (
            abs(latitude_gap) > self.latitude_delta
            or abs(longitude_gap) > self.longitude_delta
        ):
            return None
        # Sorting by the haversine metric is equivalent to sorting by great-circle distance.
        metric = sin(radians(latitude_gap) / 2) ** 2 + (
            self.latitude_cosine
            * cos(radians(latitude))
            * sin(radians(longitude_gap) / 2) ** 2
        )
        return metric if metric <= self.max_metric else None

    def candidates(self, index: _CoordinateIndex) -> list[str]:
        low = bisect_left(index.latitudes, self.latitude - self.latitude_delta)
        high = bisect_right(index.latitudes, self.latitude + self.latitude_delta)
        nearby = (
            (metric, point.id)
            for point in index.points[low:high]
            if (metric := self.distance_metric(point.latitude, point.longitude))
            is not None
        )
        return [point_id for _, point_id in nsmallest(MAX_CANDIDATES, nearby)]


class PickupPointService:
    def __init__(self, ozon: OzonClient):
        self._ozon = ozon
        self._threads = CapacityLimiter(MAX_PICKUP_THREADS)
        self._index: _CoordinateIndex | None = None
        self._index_lock = Lock()
        self._index_retry_at = 0.0
        self._details: OrderedDict[str, _Detail] = OrderedDict()
        self._detail_lock = Lock()
        self._detail_retry_at = 0.0

    async def search(
        self, latitude: float, longitude: float, radius_km: float
    ) -> list[PickupPoint]:
        return await to_thread.run_sync(
            self.nearby, latitude, longitude, radius_km, limiter=self._threads
        )

    async def resolve(self, point_id: str) -> PickupPoint | None:
        return await to_thread.run_sync(self._resolve, point_id, limiter=self._threads)

    def _resolve(self, point_id: str) -> PickupPoint | None:
        with self._detail_lock:
            cached = self._details.get(point_id)
            if cached is not None and cached.expires_at > monotonic():
                self._details.move_to_end(point_id)
                return cached.point
            return self._cache_details([point_id]).get(point_id)

    def _coordinate_index(self) -> _CoordinateIndex:
        current = self._index
        if current and current.expires_at > monotonic():
            return current
        with self._index_lock:
            now = monotonic()
            if self._index and self._index.expires_at > now:
                return self._index
            if self._index_retry_at > now:
                raise OzonUnavailable
            try:
                self._index = _read_index(self._ozon)
            except (OzonUnavailable, OzonNotConfigured):
                self._index_retry_at = monotonic() + ERROR_COOLDOWN
                raise
            return self._index

    def _cache_details(self, point_ids: list[str]) -> dict[str, PickupPoint]:
        if self._detail_retry_at > monotonic():
            raise OzonUnavailable
        try:
            points = _read_details(self._ozon, point_ids)
        except (OzonUnavailable, OzonNotConfigured):
            self._detail_retry_at = monotonic() + ERROR_COOLDOWN
            raise
        now = monotonic()
        for point_id in point_ids:
            point = points.get(point_id)
            self._details[point_id] = _Detail(
                point, now + (DETAIL_TTL if point else MISSING_DETAIL_TTL)
            )
            self._details.move_to_end(point_id)
        while len(self._details) > MAX_CACHED_DETAILS:
            self._details.popitem(last=False)
        return points

    def nearby(
        self, latitude: float, longitude: float, radius_km: float
    ) -> list[PickupPoint]:
        circle = _Circle(latitude, longitude, radius_km)
        candidates = circle.candidates(self._coordinate_index())
        matches: list[tuple[float, str, PickupPoint]] = []
        missing: list[str] = []

        def append_inside_circle(point: PickupPoint) -> None:
            metric = circle.distance_metric(point.latitude, point.longitude)
            if metric is not None:
                matches.append((metric, point.id, point))

        with self._detail_lock:
            now = monotonic()
            for point_id in candidates:
                cached = self._details.get(point_id)
                if cached is None or cached.expires_at <= now:
                    missing.append(point_id)
                else:
                    self._details.move_to_end(point_id)
                    if cached.point:
                        append_inside_circle(cached.point)
                    if not missing and len(matches) >= MAX_RESULTS:
                        break
            if missing:
                # Fetch one limited batch, with some useful overlap for neighboring map views.
                for point in self._cache_details(missing).values():
                    append_inside_circle(point)
        return [point for _, _, point in sorted(matches)[:MAX_RESULTS]]


def _check_session(request: Request, token: str) -> None:
    with request.app.state.sessions() as session:
        require_customer_session(session, token)


@router.get(
    PICKUP_POINTS_PATH,
    responses={
        401: {"description": "Требуется сессия покупателя"},
        503: {"description": "Список пунктов выдачи временно недоступен"},
    },
)
async def checkout_pickup_points(
    request: Request,
    lat: Annotated[float, Query(ge=-85, le=85, allow_inf_nan=False)],
    lon: Annotated[float, Query(ge=-180, le=180, allow_inf_nan=False)],
    radius_km: Annotated[float, Query(ge=0.5, le=35, allow_inf_nan=False)] = 10,
) -> PickupPoints:
    _, secure = _origin(request.app.state.settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    await run_in_threadpool(_check_session, request, token)
    try:
        points = await request.app.state.pickup_points.search(lat, lon, radius_km)
    except (OzonUnavailable, OzonNotConfigured):
        raise HTTPException(503, "Пункты выдачи временно недоступны") from None
    return PickupPoints(points=points)
