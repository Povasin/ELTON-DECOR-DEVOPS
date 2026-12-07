from io import BytesIO
from threading import BoundedSemaphore
from typing import Self
from unicodedata import category
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.security import APIKeyCookie
from PIL import Image, ImageOps
from pydantic import ConfigDict, Field, field_validator, model_validator
from pydantic.json_schema import SkipJsonSchema
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from starlette.concurrency import run_in_threadpool

from .customer_auth import (
    CUSTOMER_ORIGIN_PARAMETER,
    PROFILE_PHOTO_PATH,
    SESSION_COOKIE,
    AuthInput,
    AuthRoute,
    CustomerPhoneInput,
    CustomerView,
    _check_origin,
    _cookie_token,
    _origin,
    customer_view,
    invalidate_checkout_phone_challenges,
    limit_contact_phone_change,
    normalize_customer_name,
    require_customer_session,
)
from .models import CustomerAccount, CustomerProfilePhoto
from .ozon import OzonNotConfigured, OzonUnavailable
from .schemas import PickupPoint, PickupPointId

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
PROFILE_DETAILS_PATH = "/api/customer/profile/details"
MAX_IMAGE_SIDE = 4096
MAX_IMAGE_PIXELS = 12_000_000
OUTPUT_SIDE = 256
IMAGE_FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}
UPLOAD_REQUEST = {
    "parameters": [CUSTOMER_ORIGIN_PARAMETER],
    "requestBody": {
        "required": True,
        "content": {
            mime: {"schema": {"type": "string", "format": "binary"}}
            for mime in IMAGE_FORMATS
        },
    },
}
JPEG_RESPONSE = {"image/jpeg": {"schema": {"type": "string", "format": "binary"}}}
decoder_slots = BoundedSemaphore(2)
profile_session = APIKeyCookie(
    name="__Host-" + SESSION_COOKIE, scheme_name="CustomerSession", auto_error=False
)
router = APIRouter(route_class=AuthRoute, dependencies=[Depends(profile_session)])


class ProfileDetails(AuthInput):
    model_config = ConfigDict(
        json_schema_extra={"not": {"required": ["delivery_address", "pickup_point_id"]}}
    )

    name: str = Field(min_length=1, max_length=100)
    contact_phone: CustomerPhoneInput | None = None
    delivery_address: str | None = Field(default=None, max_length=300)
    pickup_point_id: PickupPointId | SkipJsonSchema[None] = Field(
        default_factory=lambda: None
    )

    @field_validator("name")
    @classmethod
    def valid_name(cls, value: str) -> str:
        return normalize_customer_name(value)

    @field_validator("delivery_address")
    @classmethod
    def valid_address(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.replace("\r", " ").replace("\n", " ").replace("\t", " ")
        if any(category(character).startswith("C") for character in value):
            raise ValueError("Укажите адрес без служебных символов")
        return " ".join(value.split()) or None

    @field_validator("pickup_point_id")
    @classmethod
    def valid_pickup_point_id(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Укажите пункт выдачи")
        return value

    @model_validator(mode="after")
    def one_delivery_field(self) -> Self:
        if {"delivery_address", "pickup_point_id"} <= self.model_fields_set:
            raise ValueError("Укажите либо пункт выдачи, либо адрес")
        return self


@router.put(
    PROFILE_DETAILS_PATH,
    openapi_extra={"parameters": [CUSTOMER_ORIGIN_PARAMETER]},
    responses={
        401: {"description": "Требуется сессия покупателя"},
        403: {"description": "Запрос с другого источника"},
        404: {"description": "Пункт выдачи не найден или недоступен"},
        429: {
            "description": "Частая смена контактного номера",
            "headers": {"Retry-After": {"schema": {"type": "integer", "minimum": 1}}},
        },
        503: {"description": "Сервис временно недоступен"},
    },
)
async def update_profile_details(
    data: ProfileDetails, request: Request
) -> CustomerView:
    secure = _check_origin(request, request.app.state.settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    if not token:
        raise HTTPException(401, "Войдите в личный кабинет")
    point = None
    if data.pickup_point_id is not None:
        await run_in_threadpool(_check_session, request, token)
        try:
            point = await request.app.state.pickup_points.resolve(data.pickup_point_id)
        except (OzonUnavailable, OzonNotConfigured):
            raise HTTPException(503, "Пункты выдачи временно недоступны") from None
        if point is None:
            raise HTTPException(404, "Пункт выдачи не найден или недоступен")
    return await run_in_threadpool(_save_profile_details, request, token, data, point)


def _save_profile_details(
    request: Request, token: str, data: ProfileDetails, point: PickupPoint | None
) -> CustomerView:
    with request.app.state.sessions.begin() as session:
        auth = require_customer_session(session, token, lock=True)
        account = session.get_one(
            CustomerAccount, auth.account_id, with_for_update=True
        )
        account.name = data.name
        if "contact_phone" in data.model_fields_set:
            phone_changed = account.effective_contact_phone != data.contact_phone
            if phone_changed and data.contact_phone is not None:
                limit_contact_phone_change(
                    session, request.app.state.settings, account.id
                )
            account.contact_phone = data.contact_phone
            if account.phone != data.contact_phone:
                account.phone = None
            if phone_changed or data.contact_phone is None:
                invalidate_checkout_phone_challenges(session, account.id)
        if point is not None:
            account.pickup_point = point.model_dump(mode="json")
        elif "delivery_address" in data.model_fields_set:
            account.delivery_address = data.delivery_address
            account.pickup_point = None
        version = session.scalar(
            select(CustomerProfilePhoto.version).where(
                CustomerProfilePhoto.account_id == account.id
            )
        )
        return customer_view(account, version)


def _check_session(request: Request, token: str) -> None:
    with request.app.state.sessions() as session:
        require_customer_session(session, token)


def _image_format(request: Request) -> str:
    mime = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    content_encoding = request.headers.get("content-encoding", "identity").lower()
    if mime not in IMAGE_FORMATS or content_encoding != "identity":
        raise HTTPException(415, "Выберите изображение JPEG, PNG или WebP")
    return IMAGE_FORMATS[mime]


async def _read_image(request: Request) -> bytearray:
    declared_size = request.headers.get("content-length")
    if declared_size is not None:
        try:
            size = int(declared_size)
        except ValueError:
            raise HTTPException(422, "Некорректный размер файла") from None
        if size > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "Размер фото превышает 5 МиБ")
        if size <= 0:
            raise HTTPException(422, "Добавьте изображение")

    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_UPLOAD_BYTES:
            raise HTTPException(413, "Размер фото превышает 5 МиБ")
        body.extend(chunk)
    if not body:
        raise HTTPException(422, "Добавьте изображение")
    return body


def _render_jpeg(body: bytearray, expected_format: str) -> bytes:
    try:
        with Image.open(BytesIO(body), formats=(expected_format,)) as image:
            width, height = image.size
            if (
                not 0 < width <= MAX_IMAGE_SIDE
                or not 0 < height <= MAX_IMAGE_SIDE
                or width * height > MAX_IMAGE_PIXELS
            ):
                raise HTTPException(422, "Изображение слишком большое")
            if getattr(image, "n_frames", 1) != 1 or getattr(
                image, "is_animated", False
            ):
                raise HTTPException(422, "Анимированные изображения не поддерживаются")
            image.load()
            with (
                ImageOps.exif_transpose(image) as oriented,
                oriented.convert("RGBA") as pixels,
            ):
                side = min(OUTPUT_SIDE, *oriented.size)
                with (
                    ImageOps.fit(
                        pixels, (side, side), method=Image.Resampling.LANCZOS
                    ) as square,
                    Image.new("RGB", square.size, "white") as output,
                ):
                    output.paste(square, mask=square.getchannel("A"))
                    stream = BytesIO()
                    output.save(stream, format="JPEG", quality=85, optimize=True)
                    return stream.getvalue()
    except (
        OSError,
        ValueError,
        SyntaxError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ):
        raise HTTPException(422, "Не удалось прочитать изображение") from None


def _store_photo(request: Request, token: str, jpeg: bytes) -> CustomerView:
    version = uuid4()
    with request.app.state.sessions.begin() as session:
        # Check again under the same row lock that serializes logout and session expiry.
        auth = require_customer_session(session, token, lock=True)
        session.execute(
            insert(CustomerProfilePhoto)
            .values(account_id=auth.account_id, version=version, jpeg=jpeg)
            .on_conflict_do_update(
                index_elements=[CustomerProfilePhoto.account_id],
                set_={"version": version, "jpeg": jpeg},
            )
        )
        return customer_view(session.get_one(CustomerAccount, auth.account_id), version)


@router.put(
    PROFILE_PHOTO_PATH,
    openapi_extra=UPLOAD_REQUEST,
    responses={
        401: {"description": "Требуется сессия покупателя"},
        403: {"description": "Запрос с другого источника"},
        413: {"description": "Файл превышает 5 МиБ"},
        415: {"description": "Неподдерживаемый тип файла"},
        422: {
            "description": "Некорректное изображение, анимация или недопустимые размеры"
        },
        503: {"description": "Сервис временно недоступен"},
    },
)
async def upload_photo(request: Request) -> CustomerView:
    secure = _check_origin(request, request.app.state.settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    if not token:
        raise HTTPException(401, "Войдите в личный кабинет")
    await run_in_threadpool(_check_session, request, token)
    expected_format = _image_format(request)
    body = await _read_image(request)
    if not decoder_slots.acquire(blocking=False):
        raise HTTPException(503, "Сервис загрузки занят. Попробуйте позже")
    try:
        jpeg = await run_in_threadpool(_render_jpeg, body, expected_format)
    finally:
        decoder_slots.release()
    del body
    return await run_in_threadpool(_store_photo, request, token, jpeg)


@router.get(
    PROFILE_PHOTO_PATH + "/{version}",
    response_class=Response,
    responses={
        200: {
            "content": JPEG_RESPONSE,
            "headers": {
                "Cache-Control": {"schema": {"type": "string", "const": "no-store"}}
            },
        },
        401: {"description": "Требуется сессия покупателя"},
        404: {"description": "Фотография или её версия недоступна"},
        503: {"description": "Сервис временно недоступен"},
    },
)
def read_photo(version: UUID, request: Request) -> Response:
    _, secure = _origin(request.app.state.settings)
    token = _cookie_token(request, SESSION_COOKIE, secure)
    with request.app.state.sessions() as session:
        auth = require_customer_session(session, token)
        jpeg = session.scalar(
            select(CustomerProfilePhoto.jpeg).where(
                CustomerProfilePhoto.account_id == auth.account_id,
                CustomerProfilePhoto.version == version,
            )
        )
    if jpeg is None:
        raise HTTPException(404, "Фотография не найдена")
    return Response(
        jpeg,
        media_type="image/jpeg",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
        },
    )
