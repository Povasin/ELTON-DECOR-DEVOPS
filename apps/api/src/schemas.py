import re
from datetime import datetime
from typing import Annotated, Literal, Self
from urllib.parse import parse_qs, urlsplit

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_serializer,
    field_validator,
    model_validator,
)

MEDIA_EXTENSIONS = {"image": ("jpg", "png", "webp"), "video": ("mp4", "webm")}
MEDIA_FILENAME = re.compile(r"[0-9a-f]{32}\.(jpg|png|webp|mp4|webm)")
MediaKind = Literal["image", "video"]
MediaUrl = Annotated[str, StringConstraints(max_length=2048)]
MediaUrls = list[MediaUrl]
OfferId = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)
]
OzonSku = Annotated[
    str, StringConstraints(strip_whitespace=True, pattern=r"^[0-9]{1,20}$")
]
PICKUP_ADDRESS_MAX_LENGTH = 512
PickupPointId = Annotated[str, StringConstraints(pattern=r"^[1-9][0-9]{0,19}$")]


class PickupPoint(BaseModel):
    id: PickupPointId
    address: str = Field(min_length=1, max_length=PICKUP_ADDRESS_MAX_LENGTH)
    latitude: float = Field(ge=-90, le=90, allow_inf_nan=False)
    longitude: float = Field(ge=-180, le=180, allow_inf_nan=False)


def is_https_media_url(value: str) -> bool:
    if any(char.isspace() or ord(char) < 32 or ord(char) == 127 for char in value):
        return False
    if "\\" in value:
        return False
    try:
        url = urlsplit(value)
        _ = url.port
        return url.scheme == "https" and bool(url.hostname) and url.username is None
    except ValueError:
        return False


def upload_filename(url: str, kind: MediaKind) -> str | None:
    if not url.startswith("/media/"):
        return None
    filename = url.removeprefix("/media/")
    match = MEDIA_FILENAME.fullmatch(filename)
    if match is None or match[1] not in MEDIA_EXTENSIONS[kind]:
        return None
    return filename


class OzonProduct(BaseModel):
    offer_id: str
    sku: str | None = None
    title: str
    description: str
    images: MediaUrls = Field(max_length=20)
    videos: MediaUrls = Field(max_length=20)
    stock_fbo: int | None = Field(ge=0)


class ProductSpecifications(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    country: str | None = Field(default=None, max_length=120)
    weight: int | None = Field(default=None, strict=True, ge=1, le=2_147_483_647)
    units: int | None = Field(default=None, strict=True, ge=1, le=2_147_483_647)
    warranty: str | None = Field(default=None, max_length=120)
    production: str | None = Field(default=None, max_length=120)
    placement: str | None = Field(default=None, max_length=120)
    flower: str | None = Field(default=None, max_length=120)
    plant_type: str | None = Field(default=None, alias="plantType", max_length=120)


def _validate_media_urls(urls: list[str], kind: MediaKind) -> list[str]:
    for url in urls:
        if not (upload_filename(url, kind) or is_https_media_url(url)):
            raise ValueError("Разрешены HTTPS-ссылки и загруженные файлы своего типа")
    return urls


class ProductBundle(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    offer_id: OfferId
    images: MediaUrls = Field(default_factory=list, max_length=6)

    @field_validator("images")
    @classmethod
    def check_images(cls, urls: list[str]) -> list[str]:
        return _validate_media_urls(urls, "image")


class ProductContentBlock(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["materials", "instructions", "bundle", "gallery"] = "materials"
    title: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)
    ]
    description: str = Field(default="", max_length=5000)
    images: MediaUrls = Field(default_factory=list, max_length=8)

    @field_validator("images")
    @classmethod
    def check_images(cls, urls: list[str]) -> list[str]:
        return _validate_media_urls(urls, "image")


class ProductInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    offer_id: OfferId
    sku: OzonSku | None = None
    title: str = Field(min_length=1, max_length=255)
    price_kopecks: int = Field(strict=True, ge=1, le=9_999_999_999)
    old_price_kopecks: int | None = Field(
        default=None, strict=True, ge=1, le=9_999_999_999
    )
    volume_ml: int | None = Field(
        default=None, strict=True, ge=10, le=100_000, multiple_of=10
    )
    specifications: ProductSpecifications = Field(default_factory=ProductSpecifications)
    description: str = Field(default="", max_length=20_000)
    category: str = Field(default="", max_length=120)
    color: str = Field(default="", max_length=120)
    size: str = Field(default="", max_length=120)
    material: str = Field(default="", max_length=120)
    cover_image: MediaUrl | None = None
    images: MediaUrls = Field(default_factory=list, max_length=20)
    videos: MediaUrls = Field(default_factory=list, max_length=20)
    bundle: ProductBundle | None = None
    content_blocks: list[ProductContentBlock] = Field(
        default_factory=list,
        max_length=9,
        description="До восьми обычных блоков и одного блока комплекта",
    )

    @model_validator(mode="after")
    def check_discount_prices(self) -> Self:
        if (
            self.old_price_kopecks is not None
            and self.old_price_kopecks < self.price_kopecks
        ):
            raise ValueError("Цена до скидки должна быть не ниже цены сайта")
        return self

    @field_serializer("specifications")
    def serialize_specifications(self, specifications: ProductSpecifications):
        return specifications.model_dump(by_alias=True, exclude_unset=True)

    @field_validator("cover_image")
    @classmethod
    def check_cover_image(cls, url: str | None) -> str | None:
        if url is not None:
            _validate_media_urls([url], "image")
        return url

    @field_validator("images", "videos")
    @classmethod
    def check_media_urls(cls, urls: list[str], info) -> list[str]:
        kind = "image" if info.field_name == "images" else "video"
        return _validate_media_urls(urls, kind)

    @field_validator("content_blocks")
    @classmethod
    def check_content_block_counts(
        cls, blocks: list[ProductContentBlock]
    ) -> list[ProductContentBlock]:
        bundle_count = sum(block.kind == "bundle" for block in blocks)
        if bundle_count > 1:
            raise ValueError("Можно добавить только один блок комплекта")
        if len(blocks) - bundle_count > 8:
            raise ValueError("Можно добавить до восьми обычных блоков")
        return blocks


class ProductUpdate(ProductInput):
    link_variant_offer_id: OfferId | None = None
    unlink_variant_offer_id: OfferId | None = None

    @model_validator(mode="after")
    def check_variant_operation(self) -> Self:
        if (
            self.link_variant_offer_id is not None
            and self.unlink_variant_offer_id is not None
        ):
            raise ValueError("Выполните одно изменение группы за раз")
        return self


class CatalogProduct(ProductInput):
    variant_root_offer_id: OfferId | None = None
    stock_fbo: int | None = Field(ge=0)
    stock_checked_at: datetime | None
    in_stock: bool
    rating: float = Field(default=0, ge=0, le=5, allow_inf_nan=False)
    review_count: int = Field(default=0, ge=0)


ReviewCount = Annotated[int, Field(strict=True, ge=0)]
ReviewDistribution = Annotated[list[ReviewCount], Field(min_length=5, max_length=5)]
AverageRating = Annotated[float, Field(strict=True, ge=1, le=5, allow_inf_nan=False)]
ReviewRating = Annotated[int, Field(strict=True, ge=1, le=5)]
OZON_REVIEW_PATH = re.compile(r"/product/(?:[A-Za-z0-9_-]+-)?[1-9][0-9]{0,19}/reviews/")
OZON_REVIEW_MEDIA_UUID = re.compile(
    r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.IGNORECASE
)
OZON_REVIEW_VIDEO_QUERY = frozenset(
    {"reviewUuid", "reviewVuuid", "itemId", "reviewsVariantMode", "rg_type"}
)
OZON_REVIEW_PREVIEW_PATH = re.compile(
    r"/s3/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\.(?:jpe?g|png|webp)"
)


def _ozon_review_video_query(url: str) -> dict[str, list[str]]:
    return parse_qs(
        urlsplit(url).query,
        keep_blank_values=True,
        strict_parsing=True,
        max_num_fields=16,
    )


class ProductReviewVideo(BaseModel):
    model_config = ConfigDict(extra="forbid")

    thumbnail_url: MediaUrl
    source_url: MediaUrl

    @field_validator("thumbnail_url")
    @classmethod
    def check_thumbnail_url(cls, value: str) -> str:
        if not is_https_media_url(value):
            raise ValueError("Некорректная ссылка на превью видео Ozon")
        parsed = urlsplit(value)
        if (
            parsed.netloc != "ir.ozone.ru"
            or parsed.fragment
            or not OZON_REVIEW_PREVIEW_PATH.fullmatch(parsed.path)
            or any(part in {".", ".."} for part in parsed.path.split("/"))
        ):
            raise ValueError("Некорректная ссылка на превью видео Ozon")
        return value

    @field_validator("source_url")
    @classmethod
    def check_source_url(cls, value: str) -> str:
        if not is_https_media_url(value):
            raise ValueError("Некорректная ссылка на видео отзыва Ozon")
        parsed = urlsplit(value)
        if (
            parsed.netloc != "www.ozon.ru"
            or parsed.fragment
            or not OZON_REVIEW_PATH.fullmatch(parsed.path)
        ):
            raise ValueError("Некорректная ссылка на видео отзыва Ozon")
        query = _ozon_review_video_query(value)
        if query.keys() - OZON_REVIEW_VIDEO_QUERY or any(
            len(values) != 1 or not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", values[0])
            for values in query.values()
        ):
            raise ValueError("Некорректные параметры видео отзыва Ozon")
        for key in ("reviewUuid", "reviewVuuid"):
            if key not in query or not OZON_REVIEW_MEDIA_UUID.fullmatch(query[key][0]):
                raise ValueError("В ссылке нужны идентификаторы отзыва и видео Ozon")
        return value

    @property
    def review_uuid(self) -> str:
        return _ozon_review_video_query(self.source_url)["reviewUuid"][0]

    @property
    def video_uuid(self) -> str:
        return _ozon_review_video_query(self.source_url)["reviewVuuid"][0].lower()


class ProductReview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1)
    author_name: (
        Annotated[
            str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)
        ]
        | None
    ) = None
    rating: ReviewRating | None
    published_at: AwareDatetime | None
    text: str
    photos: MediaUrls
    videos: list[ProductReviewVideo] = Field(default_factory=list, max_length=20)

    @field_validator("photos")
    @classmethod
    def check_photos(cls, urls: list[str]) -> list[str]:
        if not all(is_https_media_url(url) for url in urls):
            raise ValueError("Разрешены только HTTPS-ссылки на фото отзывов")
        return urls

    @model_validator(mode="after")
    def check_review_videos(self) -> Self:
        videos = {}
        for video in self.videos:
            if video.review_uuid != self.id:
                raise ValueError("Ссылка на видео должна вести к этому отзыву Ozon")
            videos.setdefault(video.video_uuid, video)
        self.videos = list(videos.values())
        return self


WB_MEDIA_UUID = r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}"
WB_MEDIA_SHARD = r"(?:0[1-9]|[1-9][0-9])"
WB_PHOTO_URL = re.compile(
    rf"https://feedback-{WB_MEDIA_SHARD}\.wbbasket\.ru/{WB_MEDIA_UUID}/fs\.webp"
)
WB_VIDEO_HOST = re.compile(rf"videofeedback{WB_MEDIA_SHARD}\.wbbasket\.ru")


class WildberriesReviewVideo(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_url: MediaUrl
    thumbnail_url: MediaUrl | None = None

    @model_validator(mode="after")
    def check_media_urls(self) -> Self:
        if not is_https_media_url(self.source_url):
            raise ValueError("Некорректная ссылка на видео отзыва Wildberries")
        source = urlsplit(self.source_url)
        if (
            not WB_VIDEO_HOST.fullmatch(source.netloc)
            or source.query
            or source.fragment
            or not re.fullmatch(rf"/{WB_MEDIA_UUID}/index\.m3u8", source.path)
        ):
            raise ValueError("Некорректная ссылка на видео отзыва Wildberries")
        if self.thumbnail_url is not None and self.thumbnail_url != (
            self.source_url.removesuffix("index.m3u8") + "preview.webp"
        ):
            raise ValueError("Некорректная ссылка на превью видео Wildberries")
        return self


class WildberriesReview(BaseModel):
    model_config = ConfigDict(extra="forbid")

    review: ProductReview
    product_url: Annotated[
        str,
        StringConstraints(
            pattern=r"^https://www\.wildberries\.ru/catalog/[1-9][0-9]{0,19}/detail\.aspx$"
        ),
    ]
    video: WildberriesReviewVideo | None = None

    @field_validator("review")
    @classmethod
    def require_rating(cls, review: ProductReview) -> ProductReview:
        if review.rating is None:
            raise ValueError("У отзыва Wildberries должна быть оценка")
        if review.videos:
            raise ValueError("Отзыв Wildberries не может содержать видео Ozon")
        if not all(WB_PHOTO_URL.fullmatch(url) for url in review.photos):
            raise ValueError("Некорректная ссылка на фото отзыва Wildberries")
        return review


class ProductReviews(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: AverageRating | None
    review_count: ReviewCount
    distribution: ReviewDistribution | None
    reviews: list[ProductReview]
    wildberries_reviews: list[WildberriesReview] = Field(default_factory=list)


class UploadedMedia(BaseModel):
    url: str
    kind: MediaKind
