import re
from asyncio import gather
from collections import Counter, OrderedDict
from collections.abc import Callable, Hashable
from datetime import date, datetime, timedelta, timezone
from hmac import digest
from secrets import token_bytes
from threading import Lock
from time import monotonic
from typing import Annotated, Any, Literal, Self

from anyio import CapacityLimiter, to_thread
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import APIKeyCookie
from pydantic import (
    BaseModel,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)
from pydantic.json_schema import SkipJsonSchema
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from .customer_auth import (
    CUSTOMER_ORIGIN_PARAMETER,
    CUSTOMER_PHONE_PATTERN,
    SESSION_COOKIE,
    AuthInput,
    AuthRoute,
    _check_origin,
    _cookie_token,
    require_customer_session,
)
from .models import CustomerAccount, Product
from .ozon import DeliveryQuoteLine, OzonClient, OzonNotConfigured, OzonUnavailable

ESTIMATES_PATH = "/api/customer/checkout/pickup-estimates"
MAX_INDIVIDUAL_ITEMS = 12
MAX_ORDER_ITEMS = 100
MAX_INT64 = 2**63 - 1
ELIGIBILITY_TTL = 300
ESTIMATE_TTL = 60
MAX_CACHE_ENTRIES = 2048
MAX_ESTIMATE_THREADS = 4
CheckoutPointId = Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,18}$")]
EstimateStatus = Literal["ok", "phone_required", "pickup_required", "unavailable"]

customer_session = APIKeyCookie(
    name="__Host-" + SESSION_COOKIE, scheme_name="CustomerSession", auto_error=False
)
router = APIRouter(route_class=AuthRoute, dependencies=[Depends(customer_session)])


def _positive_int64(value: object) -> int | None:
    if (
        isinstance(value, str)
        and 1 <= len(value) <= 19
        and value.isascii()
        and value.isdecimal()
    ):
        value = int(value)
    if type(value) is int and 0 < value <= MAX_INT64:
        return value
    return None


class EstimateLine(AuthInput):
    offer_id: str = Field(min_length=1, max_length=255)
    quantity: int = Field(strict=True, ge=1, le=1000)


class EstimateRequest(AuthInput):
    mode: Literal["individual", "order"]
    lines: list[EstimateLine] = Field(min_length=1, max_length=MAX_ORDER_ITEMS)
    pickup_point_id: CheckoutPointId | SkipJsonSchema[None] = Field(
        default_factory=lambda: None
    )

    @field_validator("pickup_point_id")
    @classmethod
    def valid_pickup_point_id(cls, value: str | None) -> str:
        if value is None or _positive_int64(value) is None:
            raise ValueError("Укажите пункт выдачи")
        return value

    @model_validator(mode="after")
    def valid_lines(self) -> Self:
        if self.mode == "individual" and len(self.lines) > MAX_INDIVIDUAL_ITEMS:
            raise ValueError("Слишком много товаров для расчёта по отдельности")
        if len({line.offer_id for line in self.lines}) != len(self.lines):
            raise ValueError("Укажите каждый товар один раз")
        return self


class ItemEstimate(BaseModel):
    offer_id: str
    delivery_date: date | None


class PickupEstimates(BaseModel):
    status: EstimateStatus
    delivery_date: date | None
    items: list[ItemEstimate] = Field(max_length=MAX_INDIVIDUAL_ITEMS)


def _empty_estimates(status: EstimateStatus) -> PickupEstimates:
    return PickupEstimates(status=status, delivery_date=None, items=[])


def _read_context(
    request: Request, token: str, data: EstimateRequest
) -> tuple[str, int, tuple[DeliveryQuoteLine, ...]] | PickupEstimates:
    with request.app.state.sessions() as session:
        auth = require_customer_session(session, token)
        account = session.get_one(CustomerAccount, auth.account_id)
        phone = account.effective_contact_phone
        if not phone or not re.fullmatch(CUSTOMER_PHONE_PATTERN, phone):
            return _empty_estimates("phone_required")
        saved = account.pickup_point or {}
        point_id = _positive_int64(data.pickup_point_id or saved.get("id"))
        if point_id is None:
            return _empty_estimates("pickup_required")
        products = {
            offer_id: _positive_int64(sku)
            for offer_id, sku in session.execute(
                select(Product.offer_id, Product.sku).where(
                    Product.offer_id.in_([line.offer_id for line in data.lines])
                )
            )
        }
        if len(products) != len(data.lines):
            raise HTTPException(
                422, "Один или несколько товаров отсутствуют в каталоге"
            )
        return (
            phone[1:],
            point_id,
            tuple(
                DeliveryQuoteLine(line.offer_id, line.quantity, products[line.offer_id])
                for line in data.lines
            ),
        )


def _aware_datetime(value: object) -> datetime | None:
    if not isinstance(value, str):
        return None
    try:
        parsed = datetime.fromisoformat(value)
    except ValueError:
        return None
    return parsed if parsed.tzinfo is not None else None


def _slot_time(
    slot: object, range_key: str, *, end_of_window: bool = False
) -> datetime | None:
    window = slot.get(range_key) if isinstance(slot, dict) else None
    if not isinstance(window, dict):
        return None
    start = _aware_datetime(window.get("from"))
    if start is not None and ("to" in window or end_of_window):
        end = _aware_datetime(window.get("to"))
        if end is None or end < start:
            return None
        if end_of_window:
            return end
    return start


def _split_date(split: dict[str, Any]) -> date | None:
    method = split.get("delivery_method")
    if (
        split.get("delivery_schema") not in (None, "FBO")
        or split.get("unavailable_reason") not in (None, "UNSPECIFIED")
        or not isinstance(method, dict)
        or method.get("delivery_type") not in (None, "PVZ")
        or method.get("unavailable_reason") not in (None, "UNSPECIFIED")
        or not isinstance(slots := method.get("timeslots"), list)
    ):
        return None
    delivery_time = min(
        (
            stamp
            for slot in slots
            if (stamp := _slot_time(slot, "client_date_range")) is not None
        ),
        default=None,
    )
    if delivery_time is None:
        # PVZ quotes can contain only the window when the parcel reaches the point.
        delivery_time = min(
            (
                stamp
                for slot in slots
                if (
                    stamp := _slot_time(slot, "logistic_date_range", end_of_window=True)
                )
                is not None
            ),
            default=None,
        )
    if delivery_time is None:
        return None
    offset = method.get("delivery_time_zone_offset")
    if isinstance(offset, str) and re.fullmatch(r"[+-]?[0-9]{1,4}", offset):
        offset = int(offset)
    if type(offset) is int and -1440 < offset < 1440:
        try:
            delivery_time = delivery_time.astimezone(
                timezone(timedelta(minutes=offset))
            )
        except OverflowError:
            return None
    return delivery_time.date()


def _split_quantities(
    items: object, requested: dict[str, DeliveryQuoteLine], by_sku: dict[int, str]
) -> Counter[str]:
    quantities: Counter[str] = Counter()
    if not isinstance(items, list):
        return quantities
    for item in items:
        if not isinstance(item, dict):
            return Counter()
        offer_id = item.get("offer_id")
        sku = _positive_int64(item.get("sku"))
        if offer_id in (None, "") and sku is not None:
            offer_id = by_sku.get(sku)
        if not isinstance(offer_id, str) or not (line := requested.get(offer_id)):
            return Counter()
        quantity = _positive_int64(item.get("quantity"))
        if quantity is None or (line.sku and sku and line.sku != sku):
            return Counter()
        quantities[offer_id] += quantity
    return quantities


def _complete_order_date(
    splits: list[Any], lines: tuple[DeliveryQuoteLine, ...]
) -> date | None:
    requested = {line.offer_id: line for line in lines}
    expected = Counter({line.offer_id: line.quantity for line in lines})
    sku_counts = Counter(line.sku for line in lines)
    by_sku = {
        line.sku: line.offer_id
        for line in lines
        if line.sku is not None and sku_counts[line.sku] == 1
    }
    accounted: Counter[str] = Counter()
    dates: list[date] = []
    for split in splits:
        if not isinstance(split, dict) or (day := _split_date(split)) is None:
            continue
        quantities = _split_quantities(split.get("items"), requested, by_sku)
        if quantities:
            accounted.update(quantities)
            dates.append(day)
    return max(dates) if dates and accounted == expected else None


class PickupEstimateService:
    def __init__(self, ozon: OzonClient):
        self._ozon = ozon
        self._threads = CapacityLimiter(MAX_ESTIMATE_THREADS)
        self._phone_key = token_bytes(32)
        self._eligibility: OrderedDict[bytes, tuple[float, bool]] = OrderedDict()
        self._quotes: OrderedDict[
            tuple[bytes, int, frozenset[DeliveryQuoteLine]], tuple[float, date | None]
        ] = OrderedDict()
        self._cache_lock = Lock()
        self._key_locks = tuple(Lock() for _ in range(16))

    def _cached[Key: Hashable, Value](
        self,
        cache: OrderedDict[Key, tuple[float, Value]],
        key: Key,
        ttl: int,
        fetch: Callable[[], Value],
    ) -> Value:
        # Coalesce simultaneous identical lookups without holding the cache lock over HTTP.
        with self._key_locks[hash(key) % len(self._key_locks)]:
            with self._cache_lock:
                cached = cache.get(key)
                if cached is not None and cached[0] > monotonic():
                    cache.move_to_end(key)
                    return cached[1]
            value = fetch()
            with self._cache_lock:
                cache[key] = (monotonic() + ttl, value)
                cache.move_to_end(key)
                if len(cache) > MAX_CACHE_ENTRIES:
                    cache.popitem(last=False)
            return value

    def _eligible(self, phone: str, fingerprint: bytes) -> bool:
        return self._cached(
            self._eligibility,
            fingerprint,
            ELIGIBILITY_TTL,
            lambda: self._ozon.read_delivery_possible(phone),
        )

    def _estimate(
        self,
        phone: str,
        fingerprint: bytes,
        point_id: int,
        lines: tuple[DeliveryQuoteLine, ...],
    ) -> date | None:
        return self._cached(
            self._quotes,
            (fingerprint, point_id, frozenset(lines)),
            ESTIMATE_TTL,
            lambda: _complete_order_date(
                self._ozon.read_pickup_estimate(phone, point_id, lines), lines
            ),
        )

    async def get_estimates(
        self,
        mode: Literal["individual", "order"],
        phone: str,
        point_id: int,
        lines: tuple[DeliveryQuoteLine, ...],
    ) -> PickupEstimates:
        fingerprint = digest(self._phone_key, phone.encode("ascii"), "sha256")
        if not await to_thread.run_sync(
            self._eligible, phone, fingerprint, limiter=self._threads
        ):
            return _empty_estimates("unavailable")

        async def quote(selected: tuple[DeliveryQuoteLine, ...]) -> date | None:
            return await to_thread.run_sync(
                self._estimate,
                phone,
                fingerprint,
                point_id,
                selected,
                limiter=self._threads,
            )

        if mode == "order":
            day = await quote(lines)
            return PickupEstimates(
                status="ok" if day else "unavailable", delivery_date=day, items=[]
            )
        results = await gather(
            *(quote((line,)) for line in lines), return_exceptions=True
        )
        items = []
        failures = []
        for line, delivery_date in zip(lines, results, strict=True):
            if isinstance(delivery_date, (OzonUnavailable, OzonNotConfigured)):
                failures.append(delivery_date)
                delivery_date = None
            elif isinstance(delivery_date, BaseException):
                raise delivery_date
            items.append(
                ItemEstimate(offer_id=line.offer_id, delivery_date=delivery_date)
            )
        if len(failures) == len(lines):
            raise failures[0]
        return PickupEstimates(
            status="ok" if any(item.delivery_date for item in items) else "unavailable",
            delivery_date=None,
            items=items,
        )


@router.post(
    ESTIMATES_PATH,
    openapi_extra={"parameters": [CUSTOMER_ORIGIN_PARAMETER]},
    responses={
        200: {
            "headers": {
                "Cache-Control": {"schema": {"type": "string", "const": "no-store"}}
            }
        },
        401: {"description": "Требуется сессия покупателя"},
        403: {"description": "Запрос с другого источника"},
        503: {"description": "Расчёт срока доставки временно недоступен"},
    },
)
async def checkout_pickup_estimates(
    data: EstimateRequest, request: Request
) -> PickupEstimates:
    secure = _check_origin(request, request.app.state.settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    context = await run_in_threadpool(_read_context, request, token, data)
    if isinstance(context, PickupEstimates):
        return context
    try:
        return await request.app.state.pickup_estimates.get_estimates(
            data.mode, *context
        )
    except (OzonUnavailable, OzonNotConfigured):
        raise HTTPException(503, "Расчёт срока доставки временно недоступен") from None
