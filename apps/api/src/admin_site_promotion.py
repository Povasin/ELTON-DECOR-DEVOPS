from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated
from unicodedata import category
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_serializer,
    field_validator,
)
from sqlalchemy import func, select, text
from sqlalchemy.dialects.postgresql import insert

from .admin_auth import require_admin
from .admin_overview import ADMIN_REPORT_ERRORS, MOSCOW, _report_dates
from .models import Product, PromotionExpense
from .ozon_economics import split_evenly

router = APIRouter()
HISTORY_PAGE_SIZE = 50
MAX_BIGINT = 2**63 - 1
ExpenseAmount = Annotated[int, Field(ge=1, le=9_999_999_999)]


class SitePromotionExpenseInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: Annotated[
        str,
        StringConstraints(
            strict=True, strip_whitespace=True, min_length=1, max_length=250
        ),
    ]
    amount_kopecks: Annotated[ExpenseAmount, Field(strict=True)]
    idempotency_key: UUID

    @field_validator("description")
    @classmethod
    def safe_description(cls, value: str) -> str:
        if any(
            category(char) in {"Cc", "Cf", "Cs"} and char not in {"\u200c", "\u200d"}
            for char in value
        ):
            raise ValueError("Описание содержит недопустимые символы")
        return value


class SitePromotionExpense(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int = Field(ge=1)
    description: str
    amount_kopecks: ExpenseAmount
    created_at: datetime

    @field_serializer("created_at")
    def utc_timestamp(self, value: datetime) -> datetime:
        return value.astimezone(UTC)


class SitePromotionProduct(BaseModel):
    offer_id: str
    title: str
    images: list[str]
    promotion_kopecks: int = Field(ge=0)


class SitePromotionReport(BaseModel):
    total_kopecks: int = Field(ge=0)
    products: list[SitePromotionProduct]
    history: list[SitePromotionExpense] = Field(max_length=HISTORY_PAGE_SIZE)
    next_before_id: int | None = Field(ge=1)


@router.get(
    "/api/admin/site/promotion-expenses",
    dependencies=[Depends(require_admin)],
    responses=ADMIN_REPORT_ERRORS,
)
def admin_site_promotion_expenses(
    request: Request,
    response: Response,
    period: Annotated[tuple[date, date], Depends(_report_dates)],
    before_id: Annotated[int | None, Query(ge=1, le=MAX_BIGINT)] = None,
) -> SitePromotionReport:
    response.headers["Cache-Control"] = "no-store"
    start, end = period
    since = datetime.combine(start, time.min, MOSCOW)
    until = datetime.combine(end + timedelta(days=1), time.min, MOSCOW)
    with request.app.state.sessions.begin() as session:
        session.execute(
            text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
        )
        total = int(
            session.scalar(
                select(
                    func.coalesce(func.sum(PromotionExpense.amount_kopecks), 0)
                ).where(
                    PromotionExpense.created_at >= since,
                    PromotionExpense.created_at < until,
                )
            )
        )
        products = session.execute(
            select(Product.offer_id, Product.title, Product.images)
        ).all()
        shares = split_evenly(total, {row.offer_id for row in products})
        history_query = select(PromotionExpense)
        if before_id is not None:
            history_query = history_query.where(PromotionExpense.id < before_id)
        records = session.scalars(
            history_query.order_by(PromotionExpense.id.desc()).limit(
                HISTORY_PAGE_SIZE + 1
            )
        ).all()
        history = [
            SitePromotionExpense.model_validate(record)
            for record in records[:HISTORY_PAGE_SIZE]
        ]
        return SitePromotionReport(
            total_kopecks=total,
            products=[
                SitePromotionProduct(
                    offer_id=row.offer_id,
                    title=row.title,
                    images=row.images,
                    promotion_kopecks=shares[row.offer_id],
                )
                for row in sorted(products, key=lambda row: row.offer_id)
            ],
            history=history,
            next_before_id=history[-1].id if len(records) > HISTORY_PAGE_SIZE else None,
        )


@router.post(
    "/api/admin/site/promotion-expenses",
    status_code=201,
    dependencies=[Depends(require_admin)],
    responses=ADMIN_REPORT_ERRORS
    | {
        403: {"description": "Запрос отклонён"},
        409: {"description": "С этим ключом уже сохранён расход с другими данными"},
    },
)
def create_site_promotion_expense(
    request: Request, response: Response, data: SitePromotionExpenseInput
) -> SitePromotionExpense:
    response.headers["Cache-Control"] = "no-store"
    with request.app.state.sessions.begin() as session:
        record = session.scalar(
            insert(PromotionExpense)
            .values(
                description=data.description,
                amount_kopecks=data.amount_kopecks,
                idempotency_key=data.idempotency_key,
                created_at=datetime.now(UTC),
            )
            .on_conflict_do_nothing(index_elements=[PromotionExpense.idempotency_key])
            .returning(PromotionExpense)
        )
        if record is None:
            record = session.scalars(
                select(PromotionExpense).where(
                    PromotionExpense.idempotency_key == data.idempotency_key
                )
            ).one()
            if (record.description, record.amount_kopecks) != (
                data.description,
                data.amount_kopecks,
            ):
                raise HTTPException(
                    409, "С этим ключом уже сохранён расход с другими данными"
                )
        return SitePromotionExpense.model_validate(record)
