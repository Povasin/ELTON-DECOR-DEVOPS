import asyncio
import json
import logging
from base64 import b64encode
from collections import defaultdict
from collections.abc import Iterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from itertools import batched
from typing import Annotated

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    FastAPI,
    HTTPException,
    Query,
    Request,
)
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from sqlalchemy import create_engine, or_, select, text, update
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from .admin_auth import cleanup_expired, require_admin
from .admin_auth import router as admin_auth_router
from .admin_overview import OverviewService
from .admin_overview import router as admin_overview_router
from .admin_ozon_catalog import router as admin_ozon_catalog_router
from .admin_ozon_returns import router as admin_ozon_returns_router
from .admin_site_promotion import router as admin_site_promotion_router
from .catalog_reviews import (
    combine_review_snapshots,
    group_reviews,
    with_review_snapshots,
)
from .customer_address import (
    ADDRESS_SUGGESTIONS_PATH,
    AddressSuggestionService,
    address_query_log_filter,
)
from .customer_address import router as customer_address_router
from .customer_auth import (
    CHECKOUT_PHONE_PREFIX,
    PROFILE_PHOTO_PATH,
    checkout_phone_router,
    cleanup_customer_auth,
)
from .customer_auth import PREFIX as CUSTOMER_AUTH_PREFIX
from .customer_auth import router as customer_auth_router
from .customer_estimates import ESTIMATES_PATH, PickupEstimateService
from .customer_estimates import router as customer_estimate_router
from .customer_oauth import oauth_log_filter
from .customer_oauth import router as customer_oauth_router
from .customer_pickup import (
    PICKUP_POINTS_PATH,
    PickupPointService,
    pickup_query_log_filter,
)
from .customer_pickup import router as customer_pickup_router
from .customer_profile import PROFILE_DETAILS_PATH
from .customer_profile import router as customer_profile_router
from .http_metrics import install_http_metrics
from .media import MEDIA_TYPES, save_media
from .models import OwnerAudit, Product
from .ozon import OzonClient, OzonNotConfigured, OzonNotFound, OzonUnavailable
from .ozon_delivery_oauth import OzonDeliveryOAuth, callback_query_log_filter
from .ozon_delivery_oauth import router as ozon_delivery_oauth_router
from .ozon_performance import OzonPerformanceClient
from .ozon_reviews import REVIEW_REFRESH_SECONDS, OzonReviewSync
from .product_relationships import bundle_fields, lock_variant_edits, reconcile_variants
from .schemas import (
    MEDIA_FILENAME,
    CatalogProduct,
    OzonProduct,
    ProductInput,
    ProductReviews,
    ProductUpdate,
    UploadedMedia,
    upload_filename,
)
from .search_publication import (
    clean_text,
    description_text,
    product_category,
    product_path,
    product_picture,
    product_stock,
    sitemap,
    yandex_feed,
)
from .settings import Settings
from .site_analytics import router as site_analytics_router

logger = logging.getLogger(__name__)
router = APIRouter()
CATALOG_UNAVAILABLE = {503: {"description": "База недоступна"}}
XML_CATALOG_RESPONSE = {
    200: {"content": {"application/xml": {"schema": {"type": "string"}}}},
    **CATALOG_UNAVAILABLE,
}
UPLOAD_REQUEST = {
    "requestBody": {
        "required": True,
        "content": {
            "multipart/form-data": {
                "schema": {
                    "type": "object",
                    "required": ["file"],
                    "properties": {"file": {"type": "string", "format": "binary"}},
                }
            }
        },
    }
}


def get_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_ozon_client(request: Request) -> OzonClient:
    return request.app.state.ozon


def get_session(request: Request) -> Iterator[Session]:
    with request.app.state.sessions() as session:
        yield session


Database = Annotated[Session, Depends(get_session)]
SettingsDependency = Annotated[Settings, Depends(get_settings)]
Ozon = Annotated[OzonClient, Depends(get_ozon_client)]


def _catalog_view(
    product: Product,
    stale_before: datetime,
    reviews: ProductReviews,
) -> CatalogProduct:
    stock = product_stock(product, stale_before)
    data = ProductInput.model_validate(product, from_attributes=True)
    return CatalogProduct(
        **data.model_dump(),
        variant_root_offer_id=product.variant_root_offer_id,
        stock_fbo=stock,
        stock_checked_at=product.stock_checked_at,
        in_stock=stock is not None and stock > 0,
        rating=reviews.rating or 0,
        review_count=reviews.review_count,
    )


@router.get("/health", responses={503: {"description": "База недоступна"}})
def health(session: Database) -> dict[str, str]:
    session.execute(text("SELECT 1"))
    return {"status": "ok"}


@router.get(
    "/api/admin/ozon/product",
    dependencies=[Depends(require_admin)],
    responses={
        401: {"description": "Требуется доступ администратора"},
        404: {"description": "Артикул не найден"},
        502: {"description": "Ошибка при чтении данных Ozon"},
        503: {"description": "Доступ к Seller API не настроен"},
    },
)
def preview_ozon_product(
    ozon: Ozon,
    offer_id: Annotated[str | None, Query(min_length=1, max_length=255)] = None,
    sku: Annotated[str | None, Query(pattern=r"^[0-9]{1,20}$")] = None,
) -> OzonProduct:
    if sku is not None and offer_id is None:
        return ozon.load_product_by_sku(sku)
    if offer_id is not None and offer_id.strip() and sku is None:
        return ozon.load_product(offer_id.strip())
    raise HTTPException(
        422, "Укажите только один идентификатор: артикул продавца или SKU Ozon"
    )


def _validate_uploaded_media(data: ProductInput, settings: Settings) -> None:
    image_urls = data.images + (data.bundle.images if data.bundle else [])
    if data.cover_image:
        image_urls.append(data.cover_image)
    for block in data.content_blocks:
        image_urls.extend(block.images)
    for kind, urls in (("image", image_urls), ("video", data.videos)):
        for url in urls:
            filename = upload_filename(url, kind)
            if filename and not (settings.media_dir / filename).is_file():
                raise HTTPException(422, "Один из загруженных файлов не найден")


@router.post(
    "/api/admin/products",
    status_code=201,
    dependencies=[Depends(require_admin)],
    responses={
        401: {"description": "Требуется доступ администратора"},
        404: {"description": "Артикул не найден в Ozon"},
        409: {"description": "Артикул уже опубликован"},
        502: {"description": "Ошибка при чтении данных Ozon"},
        503: {"description": "Доступ к Seller API или базе данных не настроен"},
    },
)
def publish_product(
    data: ProductInput,
    session: Database,
    ozon: Ozon,
    settings: SettingsDependency,
    request: Request,
    background_tasks: BackgroundTasks,
) -> CatalogProduct:
    if (
        session.scalar(select(Product.id).where(Product.offer_id == data.offer_id))
        is not None
    ):
        raise HTTPException(409, "Товар с этим артикулом уже опубликован")
    session.rollback()

    _validate_uploaded_media(data, settings)

    imported = ozon.load_product(data.offer_id)
    if imported.offer_id != data.offer_id:
        raise OzonUnavailable
    checked_at = datetime.now(UTC)
    product_fields = data.model_dump(exclude={"bundle"})
    product_fields["sku"] = imported.sku or data.sku
    product = Product(
        **product_fields,
        **bundle_fields(session, data.offer_id, data.bundle),
        stock_fbo=imported.stock_fbo,
        stock_checked_at=checked_at,
    )
    session.add(product)
    session.add(
        OwnerAudit(
            event="product_created",
            subject=product.offer_id,
            occurred_at=datetime.now(UTC),
        )
    )
    try:
        reviews = group_reviews(session, product.offer_id)
        session.commit()
    except IntegrityError as error:
        session.rollback()
        if (
            getattr(error.orig, "sqlstate", None) == "23505"
            and getattr(getattr(error.orig, "diag", None), "constraint_name", None)
            == "products_offer_id_key"
        ):
            raise HTTPException(409, "Товар с этим артикулом уже опубликован") from None
        raise
    if product.sku:
        background_tasks.add_task(request.app.state.ozon_reviews.refresh, [product.sku])
    return _catalog_view(
        product,
        checked_at - timedelta(seconds=settings.stock_max_age_seconds),
        reviews,
    )


@router.patch(
    "/api/admin/products",
    dependencies=[Depends(require_admin)],
    responses={
        401: {"description": "Требуется доступ администратора"},
        404: {"description": "Товар не найден"},
        422: {"description": "Некорректная карточка или изменённый артикул"},
        503: {"description": "База недоступна"},
    },
)
def update_product(
    offer_id: Annotated[str, Query(min_length=1, max_length=255)],
    data: ProductUpdate,
    session: Database,
    settings: SettingsDependency,
    request: Request,
    background_tasks: BackgroundTasks,
) -> CatalogProduct:
    if data.offer_id != offer_id:
        raise HTTPException(422, "Артикул опубликованного товара нельзя изменить")
    _validate_uploaded_media(data, settings)
    lock_variant_edits(session)
    product = session.scalar(select(Product).where(Product.offer_id == offer_id))
    if product is None:
        raise HTTPException(404, "Товар не найден")
    old_sku = product.sku

    optional_fields = {
        "sku",
        "old_price_kopecks",
        "volume_ml",
        "specifications",
        "content_blocks",
        "cover_image",
    }
    omitted_fields = optional_fields - data.model_fields_set
    relation_fields = {
        "offer_id",
        "bundle",
        "link_variant_offer_id",
        "unlink_variant_offer_id",
    }
    changes = data.model_dump(exclude=relation_fields | omitted_fields)
    if "bundle" in data.model_fields_set:
        changes.update(bundle_fields(session, data.offer_id, data.bundle))

    reconcile_variants(session, product, data)
    for field, value in changes.items():
        setattr(product, field, value)
    session.add(
        OwnerAudit(
            event="product_updated",
            subject=product.offer_id,
            occurred_at=datetime.now(UTC),
        )
    )
    try:
        reviews = group_reviews(
            session, product.variant_root_offer_id or product.offer_id
        )
        session.commit()
    except IntegrityError as error:
        session.rollback()
        if (
            getattr(error.orig, "sqlstate", None) == "23514"
            and getattr(getattr(error.orig, "diag", None), "constraint_name", None)
            == "products_old_price_kopecks_check"
        ):
            raise HTTPException(
                422, "Цена до скидки должна быть не ниже цены сайта"
            ) from None
        raise
    stale_before = datetime.now(UTC) - timedelta(seconds=settings.stock_max_age_seconds)
    if product.sku and product.sku != old_sku:
        background_tasks.add_task(request.app.state.ozon_reviews.refresh, [product.sku])
    return _catalog_view(product, stale_before, reviews)


@router.post(
    "/api/admin/media",
    status_code=201,
    dependencies=[Depends(require_admin)],
    openapi_extra=UPLOAD_REQUEST,
    responses={
        401: {"description": "Требуется доступ администратора"},
        411: {"description": "Для загрузки файла требуется Content-Length"},
        413: {"description": "Файл слишком большой"},
        415: {"description": "Формат файла не поддерживается"},
        422: {"description": "Файл отсутствует"},
    },
)
async def upload_media(request: Request, settings: SettingsDependency) -> UploadedMedia:
    return await save_media(request, settings.media_dir)


@router.api_route("/media/{filename}", methods=["GET", "HEAD"], include_in_schema=False)
def serve_media(filename: str, settings: SettingsDependency) -> FileResponse:
    match = MEDIA_FILENAME.fullmatch(filename)
    path = settings.media_dir / filename
    if match is None or not path.is_file():
        raise HTTPException(404, "Файл не найден")
    return FileResponse(
        path,
        media_type=MEDIA_TYPES[match[1]],
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "public, max-age=31536000, immutable",
        },
    )


def _xml_catalog_response(request: Request, body: bytes) -> Response:
    return Response(
        content=b"" if request.method == "HEAD" else body,
        media_type="application/xml; charset=utf-8",
        headers={"Content-Length": str(len(body)), "Cache-Control": "no-cache"},
    )


@router.head(
    "/yandex-products.yml", response_class=Response, responses=CATALOG_UNAVAILABLE
)
@router.get(
    "/yandex-products.yml", response_class=Response, responses=XML_CATALOG_RESPONSE
)
@router.head(
    "/yandex-business.yml", response_class=Response, responses=CATALOG_UNAVAILABLE
)
@router.get(
    "/yandex-business.yml", response_class=Response, responses=XML_CATALOG_RESPONSE
)
def product_feed(
    request: Request, session: Database, settings: SettingsDependency
) -> Response:
    products = session.scalars(select(Product).order_by(Product.id))
    now = datetime.now(UTC)
    stale_before = now - timedelta(seconds=settings.stock_max_age_seconds)
    body = yandex_feed(
        products,
        settings,
        now,
        stale_before,
        business=request.url.path == "/yandex-business.yml",
    )
    return _xml_catalog_response(request, body)


@router.head("/sitemap.xml", response_class=Response, responses=CATALOG_UNAVAILABLE)
@router.get("/sitemap.xml", response_class=Response, responses=XML_CATALOG_RESPONSE)
def storefront_sitemap(
    request: Request, session: Database, settings: SettingsDependency
) -> Response:
    offer_ids = session.scalars(select(Product.offer_id).order_by(Product.id))
    return _xml_catalog_response(request, sitemap(offer_ids, settings))


def _search_product_response(payload: dict[str, int | str | bool]) -> PlainTextResponse:
    # Caddy parses the internal include before decoding the public catalog values.
    data = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
    return PlainTextResponse(
        b64encode(data),
        headers={"Cache-Control": "no-store", "X-Robots-Tag": "noindex"},
    )


@router.get("/api/search-product", response_class=PlainTextResponse)
def search_product(
    offer_id: Annotated[str, Query(min_length=1, max_length=255)],
    session: Database,
    settings: SettingsDependency,
) -> PlainTextResponse:
    try:
        product = session.scalar(select(Product).where(Product.offer_id == offer_id))
        if product is None:
            return _search_product_response({"status": 404})

        duplicate = session.scalar(
            select(Product.id)
            .where(Product.title == product.title, Product.id != product.id)
            .limit(1)
        )
    except SQLAlchemyError:
        logger.warning("Не удалось получить данные товара для поисковой разметки")
        return _search_product_response({"status": 503})

    stale_before = datetime.now(UTC) - timedelta(seconds=settings.stock_max_age_seconds)
    return _search_product_response(
        {
            "status": 200,
            "product_path": product_path(product.offer_id),
            "title": clean_text(product.title),
            "distinguish": duplicate is not None,
            "offer_id": product.offer_id,
            "description": description_text(product.description),
            "category": product_category(product),
            "image_url": product_picture(product, settings),
            "price_kopecks": product.price_kopecks,
            "in_stock": (product_stock(product, stale_before) or 0) > 0,
        }
    )


@router.get("/api/products", responses=CATALOG_UNAVAILABLE)
def catalog(session: Database, settings: SettingsDependency) -> list[CatalogProduct]:
    stale_before = datetime.now(UTC) - timedelta(seconds=settings.stock_max_age_seconds)
    products = session.execute(
        with_review_snapshots(select(Product)).order_by(Product.id.desc())
    ).all()
    snapshots = defaultdict(dict)
    for product, ozon, wildberries in products:
        if ozon is not None or wildberries:
            snapshots[product.variant_root_offer_id or product.offer_id][
                product.sku
            ] = (ozon, wildberries)
    summaries = {
        group: combine_review_snapshots(items[sku] for sku in sorted(items))
        for group, items in snapshots.items()
    }
    empty = combine_review_snapshots([])
    return [
        _catalog_view(
            product,
            stale_before,
            summaries.get(product.variant_root_offer_id or product.offer_id, empty),
        )
        for product, _, _ in products
    ]


@router.get(
    "/api/products/{offer_id:path}/reviews",
    responses={
        404: {"description": "Товар не найден"},
        503: {"description": "База недоступна"},
    },
)
def product_reviews(offer_id: str, session: Database) -> ProductReviews:
    product = session.scalar(select(Product).where(Product.offer_id == offer_id))
    if product is None:
        raise HTTPException(404, "Товар не найден")
    return group_reviews(session, product.variant_root_offer_id or product.offer_id)


def refresh_fbo_stocks(sessions: sessionmaker[Session], ozon: OzonClient) -> None:
    with sessions() as session:
        offer_ids = session.scalars(select(Product.offer_id).order_by(Product.id)).all()
    for batch in batched(offer_ids, 100):
        checked_at = datetime.now(UTC)
        stocks = ozon.read_stocks(list(batch))
        with sessions.begin() as session:
            for offer_id, stock in stocks.items():
                session.execute(
                    update(Product)
                    .where(
                        Product.offer_id == offer_id,
                        or_(
                            Product.stock_checked_at.is_(None),
                            Product.stock_checked_at < checked_at,
                        ),
                    )
                    .values(stock_fbo=stock, stock_checked_at=checked_at)
                )


async def _refresh_until_stopped(
    stop: asyncio.Event,
    interval: int,
    sessions: sessionmaker[Session],
    ozon: OzonClient,
) -> None:
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), timeout=interval)
        except TimeoutError:
            try:
                await asyncio.to_thread(refresh_fbo_stocks, sessions, ozon)
            except (OzonUnavailable, OzonNotConfigured, SQLAlchemyError):
                logger.warning(
                    "Не удалось обновить остатки FBO, следующая попытка по расписанию"
                )


async def _cleanup_auth_until_stopped(
    stop: asyncio.Event, sessions: sessionmaker[Session]
) -> None:
    while not stop.is_set():
        try:
            await asyncio.wait_for(stop.wait(), timeout=300)
        except TimeoutError:
            try:
                await asyncio.to_thread(cleanup_expired, sessions)
                await asyncio.to_thread(cleanup_customer_auth, sessions)
            except SQLAlchemyError:
                logger.warning("Authentication cleanup failed")


async def _refresh_reviews_until_stopped(
    stop: asyncio.Event, review_sync: OzonReviewSync
) -> None:
    while not stop.is_set():
        await asyncio.to_thread(review_sync.refresh)
        try:
            await asyncio.wait_for(stop.wait(), timeout=REVIEW_REFRESH_SECONDS)
        except TimeoutError:
            continue


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    engine = create_engine(
        settings.sqlalchemy_url, pool_pre_ping=True, hide_parameters=True
    )
    sessions = sessionmaker(engine, expire_on_commit=False)
    delivery_oauth = OzonDeliveryOAuth(settings, sessions)
    ozon = OzonClient(
        settings, delivery_oauth=delivery_oauth if delivery_oauth.configured else None
    )
    review_sync = OzonReviewSync(sessions, ozon)
    performance = OzonPerformanceClient(settings)
    address_suggestions = AddressSuggestionService()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        stop = asyncio.Event()
        task = None
        review_task = None
        cleanup_task = asyncio.create_task(_cleanup_auth_until_stopped(stop, sessions))
        if settings.stock_refresh_seconds > 0 and ozon.configured:
            task = asyncio.create_task(
                _refresh_until_stopped(
                    stop, settings.stock_refresh_seconds, sessions, ozon
                )
            )
        if ozon.configured:
            review_task = asyncio.create_task(
                _refresh_reviews_until_stopped(stop, review_sync)
            )
        try:
            yield
        finally:
            stop.set()
            try:
                if task is not None:
                    await task
                if review_task is not None:
                    await review_task
                await cleanup_task
            finally:
                ozon.close()
                delivery_oauth.close()
                performance.close()
                address_suggestions.close()
                engine.dispose()

    app = FastAPI(title="ELTON & DECOR", version="0.1.0", lifespan=lifespan)
    install_http_metrics(app)
    app.state.settings = settings
    app.state.engine = engine
    app.state.sessions = sessions
    app.state.ozon = ozon
    app.state.ozon_reviews = review_sync
    app.state.ozon_delivery_oauth = delivery_oauth
    app.state.address_suggestions = address_suggestions
    app.state.pickup_estimates = PickupEstimateService(ozon)
    app.state.pickup_points = PickupPointService(ozon)
    app.state.overview = OverviewService(ozon, performance)
    app.include_router(router)
    app.include_router(admin_auth_router)
    app.include_router(customer_auth_router)
    app.include_router(customer_profile_router)
    app.include_router(customer_oauth_router)
    app.include_router(checkout_phone_router)
    app.include_router(customer_address_router)
    app.include_router(customer_pickup_router)
    app.include_router(customer_estimate_router)
    app.include_router(ozon_delivery_oauth_router)
    logging.getLogger("uvicorn.access").addFilter(pickup_query_log_filter)
    for logger_name in ("uvicorn.access", "httpx2"):
        logging.getLogger(logger_name).addFilter(callback_query_log_filter)
        logging.getLogger(logger_name).addFilter(oauth_log_filter)
        logging.getLogger(logger_name).addFilter(address_query_log_filter)
    app.include_router(admin_ozon_catalog_router)
    app.include_router(admin_overview_router)
    app.include_router(admin_ozon_returns_router)
    app.include_router(admin_site_promotion_router)
    app.include_router(site_analytics_router)

    @app.exception_handler(OzonNotConfigured)
    async def ozon_configuration_error(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse(
            {"detail": "Доступ к Ozon Seller API не настроен"}, status_code=503
        )

    @app.exception_handler(OzonNotFound)
    async def ozon_product_not_found(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse(
            {"detail": "Товар с таким идентификатором не найден в Ozon"},
            status_code=404,
        )

    @app.exception_handler(OzonUnavailable)
    async def ozon_api_error(_: Request, __: Exception) -> JSONResponse:
        return JSONResponse(
            {"detail": "Не удалось получить данные из Ozon Seller API"}, status_code=502
        )

    @app.exception_handler(SQLAlchemyError)
    async def database_error(request: Request, _: Exception) -> JSONResponse:
        logger.error("Ошибка операции с PostgreSQL")
        return JSONResponse(
            {"detail": "База данных недоступна или требует миграции"},
            status_code=503,
            headers={"Cache-Control": "no-store"}
            if request.url.path
            in (
                PROFILE_PHOTO_PATH,
                PROFILE_DETAILS_PATH,
                PICKUP_POINTS_PATH,
                ESTIMATES_PATH,
                ADDRESS_SUGGESTIONS_PATH,
            )
            or request.url.path.startswith(
                (
                    CUSTOMER_AUTH_PREFIX + "/",
                    CHECKOUT_PHONE_PREFIX + "/",
                    PROFILE_PHOTO_PATH + "/",
                )
            )
            else None,
        )

    return app


app = create_app()
