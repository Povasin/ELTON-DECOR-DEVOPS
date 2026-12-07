from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session, sessionmaker
from starlette.concurrency import run_in_threadpool

from .admin_auth import require_admin
from .admin_overview import ADMIN_REPORT_ERRORS, MOSCOW, _report_dates
from .models import Product, StorefrontAction, StorefrontVisit

router = APIRouter()
MAX_EVENT_BYTES = 4096


class StorefrontAnalyticsEvent(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    event_id: UUID
    visit_id: UUID
    kind: Literal["visit_started", "product_impression", "product_viewed", "cart_added"]
    offer_id: str | None = Field(
        default=None,
        min_length=1,
        max_length=255,
        description="Обязателен для показа, просмотра и добавления товара, отсутствует для визита",
    )

    @model_validator(mode="after")
    def check_offer(self) -> "StorefrontAnalyticsEvent":
        if (self.kind == "visit_started") != (self.offer_id is None) or (
            self.offer_id is not None and "\x00" in self.offer_id
        ):
            raise ValueError("Артикул должен соответствовать типу события")
        return self


class SiteFunnelProduct(BaseModel):
    offer_id: str
    title: str


class SiteFunnelStage(BaseModel):
    key: Literal[
        "visits", "impressions", "views", "cart", "checkout", "paid", "received"
    ]
    count: int | None = Field(ge=0)
    visit_share: float | None = Field(
        ge=0, le=100, description="Процент от всех визитов периода"
    )
    conversion: float | None = Field(
        ge=0,
        le=100,
        description="Доля от всех визитов, а для корзины выбранного товара — от визитов с просмотром его карточки",
    )


class SiteFunnelReport(BaseModel):
    products: list[SiteFunnelProduct]
    stages: list[SiteFunnelStage]


class SiteProductStats(BaseModel):
    offer_id: str
    impressions: int = Field(ge=0)
    views: int = Field(ge=0)
    cart: int = Field(ge=0)
    orders: int | None = Field(ge=0)


class SiteProductStatsReport(BaseModel):
    rows: list[SiteProductStats]


def _check_origin(request: Request) -> None:
    origins = request.headers.getlist("origin")
    hosts = request.headers.getlist("host")
    fetch_sites = request.headers.getlist("sec-fetch-site")
    forwarded_schemes = request.headers.getlist("x-forwarded-proto")
    # Caddy sets the storefront scheme before forwarding to the internal API.
    target_scheme = forwarded_schemes[0] if forwarded_schemes else request.url.scheme
    if len(origins) != 1 or len(hosts) != 1 or fetch_sites not in ([], ["same-origin"]):
        raise HTTPException(403, "Источник события отклонён")
    if len(forwarded_schemes) > 1 or target_scheme not in {"http", "https"}:
        raise HTTPException(403, "Источник события отклонён")
    if any(
        char.isspace() or ord(char) < 32 or ord(char) == 127
        for value in (origins[0], hosts[0])
        for char in value
    ):
        raise HTTPException(403, "Источник события отклонён")
    try:
        origin = urlsplit(origins[0])
        target = urlsplit("//" + hosts[0])
        if origin.scheme == target_scheme and origin.hostname and target.hostname:
            default_port = 443 if target_scheme == "https" else 80
            origin_port = origin.port if origin.port is not None else default_port
            target_port = target.port if target.port is not None else default_port
            same_host = (
                origin.hostname == target.hostname and 0 < origin_port == target_port
            )
            clean = all(
                parsed.username is None
                and not (parsed.path or parsed.query or parsed.fragment)
                for parsed in (origin, target)
            )
            if same_host and clean:
                return
    except ValueError:
        pass
    raise HTTPException(403, "Источник события отклонён")


async def _event_body(request: Request) -> StorefrontAnalyticsEvent:
    length = request.headers.get("content-length")
    if length is not None:
        try:
            if int(length) > MAX_EVENT_BYTES:
                raise HTTPException(413, "Событие превышает допустимый размер")
        except ValueError:
            raise HTTPException(422, "Некорректное событие") from None
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_EVENT_BYTES:
            raise HTTPException(413, "Событие превышает допустимый размер")
        body.extend(chunk)
    try:
        return StorefrontAnalyticsEvent.model_validate_json(body)
    except ValidationError:
        raise HTTPException(422, "Некорректное событие") from None


def _record_event(
    sessions: sessionmaker[Session], event: StorefrontAnalyticsEvent
) -> None:
    with sessions.begin() as session:
        if event.kind != "visit_started":
            if session.get(StorefrontAction, event.event_id) is not None:
                return
            if (
                session.scalar(
                    select(Product.offer_id).where(Product.offer_id == event.offer_id)
                )
                is None
            ):
                raise HTTPException(422, "Товар не найден")
        session.execute(
            insert(StorefrontVisit)
            .values(id=event.visit_id, started_at=datetime.now(UTC))
            .on_conflict_do_nothing(index_elements=[StorefrontVisit.id])
        )
        if event.kind == "visit_started":
            return
        stored = session.scalar(
            insert(StorefrontAction)
            .values(
                event_id=event.event_id,
                visit_id=event.visit_id,
                kind=event.kind,
                offer_id=event.offer_id,
                occurred_at=datetime.now(UTC),
            )
            .on_conflict_do_nothing()
            .returning(StorefrontAction.event_id)
        )
        if stored is None:
            # A concurrent duplicate must not leave an otherwise empty visit.
            session.rollback()


def _percentage(numerator: int, denominator: int) -> float | None:
    return 100 * numerator / denominator if denominator else None


def _visit_cohort(start: date, end: date):
    since = datetime.combine(start, time.min, MOSCOW)
    until = datetime.combine(end + timedelta(days=1), time.min, MOSCOW)
    cohort = (
        select(StorefrontVisit.id)
        .where(StorefrontVisit.started_at >= since, StorefrontVisit.started_at < until)
        .cte("visit_cohort")
    )
    return cohort, until


def _funnel_stages(
    session: Session, start: date, end: date, offer_id: str | None
) -> list[SiteFunnelStage]:
    cohort, until = _visit_cohort(start, end)
    activity = (
        select(
            StorefrontAction.visit_id,
            func.count()
            .filter(StorefrontAction.kind == "product_impression")
            .label("impressions"),
            func.count(StorefrontAction.offer_id.distinct())
            .filter(StorefrontAction.kind == "product_viewed")
            .label("views"),
            func.count().filter(StorefrontAction.kind == "cart_added").label("cart"),
        )
        .join(cohort, cohort.c.id == StorefrontAction.visit_id)
        .where(StorefrontAction.occurred_at < until)
        .group_by(StorefrontAction.visit_id)
    )
    if offer_id is not None:
        activity = activity.where(StorefrontAction.offer_id == offer_id)
    counts = activity.subquery()
    (
        visits,
        impressions,
        views,
        cart,
        impression_visits,
        view_visits,
        cart_visits,
        both_visits,
    ) = session.execute(
        select(
            select(func.count()).select_from(cohort).scalar_subquery(),
            func.coalesce(func.sum(counts.c.impressions), 0),
            func.coalesce(func.sum(counts.c.views), 0),
            func.coalesce(func.sum(counts.c.cart), 0),
            func.count().filter(counts.c.impressions > 0),
            func.count().filter(counts.c.views > 0),
            func.count().filter(counts.c.cart > 0),
            func.count().filter(counts.c.views > 0, counts.c.cart > 0),
        ).select_from(counts)
    ).one()
    visit_share = _percentage(visits, visits)
    impression_share = _percentage(impression_visits, visits)
    view_share = _percentage(view_visits, visits)
    cart_share = _percentage(cart_visits, visits)
    return [
        SiteFunnelStage(
            key="visits", count=visits, visit_share=visit_share, conversion=visit_share
        ),
        SiteFunnelStage(
            key="impressions",
            count=impressions,
            visit_share=impression_share,
            conversion=impression_share,
        ),
        SiteFunnelStage(
            key="views", count=views, visit_share=view_share, conversion=view_share
        ),
        SiteFunnelStage(
            key="cart",
            count=cart,
            visit_share=cart_share,
            conversion=_percentage(both_visits, view_visits)
            if offer_id is not None
            else cart_share,
        ),
        SiteFunnelStage(key="checkout", count=None, visit_share=None, conversion=None),
        SiteFunnelStage(key="paid", count=None, visit_share=None, conversion=None),
        SiteFunnelStage(key="received", count=None, visit_share=None, conversion=None),
    ]


@router.post(
    "/api/analytics/events",
    status_code=204,
    response_class=Response,
    responses={
        403: {"description": "Запрос с другого источника"},
        413: {"description": "Превышен допустимый размер запроса"},
        422: {"description": "Некорректное событие или артикул"},
    },
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "application/json": {
                    "schema": StorefrontAnalyticsEvent.model_json_schema()
                }
            },
        },
    },
)
async def storefront_analytics_events(request: Request) -> Response:
    _check_origin(request)
    event = await _event_body(request)
    await run_in_threadpool(_record_event, request.app.state.sessions, event)
    return Response(status_code=204)


@router.get(
    "/api/admin/site/funnel",
    dependencies=[Depends(require_admin)],
    responses=ADMIN_REPORT_ERRORS,
)
def admin_site_funnel(
    request: Request,
    response: Response,
    period: Annotated[tuple[date, date], Depends(_report_dates)],
    offer_id: Annotated[str | None, Query(min_length=1, max_length=255)] = None,
) -> SiteFunnelReport:
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.sessions() as session:
        products = [
            SiteFunnelProduct(offer_id=offer, title=title)
            for offer, title in session.execute(
                select(Product.offer_id, Product.title).order_by(
                    Product.title, Product.offer_id
                )
            )
        ]
        if offer_id is not None and not any(
            product.offer_id == offer_id for product in products
        ):
            raise HTTPException(422, "Товар не найден")
        return SiteFunnelReport(
            products=products, stages=_funnel_stages(session, *period, offer_id)
        )


@router.get(
    "/api/admin/site/product-stats",
    dependencies=[Depends(require_admin)],
    responses=ADMIN_REPORT_ERRORS,
)
def admin_site_product_stats(
    request: Request,
    response: Response,
    period: Annotated[tuple[date, date], Depends(_report_dates)],
) -> SiteProductStatsReport:
    response.headers["Cache-Control"] = "no-store"
    cohort, until = _visit_cohort(*period)
    activity = (
        select(
            StorefrontAction.offer_id,
            func.count().filter(StorefrontAction.kind == "product_impression"),
            func.count(StorefrontAction.visit_id.distinct()).filter(
                StorefrontAction.kind == "product_viewed"
            ),
            func.count().filter(StorefrontAction.kind == "cart_added"),
        )
        .join(cohort, cohort.c.id == StorefrontAction.visit_id)
        .where(StorefrontAction.occurred_at < until)
        .group_by(StorefrontAction.offer_id)
        .order_by(StorefrontAction.offer_id)
    )
    with request.app.state.sessions() as session:
        return SiteProductStatsReport(
            rows=[
                SiteProductStats(
                    offer_id=offer_id,
                    impressions=impressions,
                    views=views,
                    cart=cart,
                    orders=None,
                )
                for offer_id, impressions, views, cart in session.execute(activity)
            ]
        )
