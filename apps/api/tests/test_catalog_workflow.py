import json
import os
import sys
from base64 import b64decode
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
from xml.etree import ElementTree as ET

import pytest
from alembic import command
from alembic.config import Config
from fastapi import Header, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text, update
from sqlalchemy.engine import make_url

from src import import_product_reviews
from src.import_product_reviews import ReviewSnapshotInput, store_snapshot
from src.main import create_app, get_ozon_client, refresh_fbo_stocks, require_admin
from src.models import Product, WildberriesReviewSnapshot
from src.ozon import OzonNotFound
from src.ozon_reviews import OzonReviewSync
from src.schemas import OzonProduct
from src.settings import Settings

ADMIN_TOKEN = "qa-administrator-fixture"
ADMIN_HEADERS = {"Authorization": f"Bearer {ADMIN_TOKEN}"}
OFFER_ID = "vase-qa-103"
SKU = "731234501"
PHOTO = b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8"
    "/x8AAwMCAO+a0BoAAAAASUVORK5CYII="
)
APP_PATH = Path(__file__).resolve().parents[1]


class FakeOzon:
    def __init__(self):
        self.stock = 6
        self.requested_offers = []
        self.offers = {OFFER_ID}

    def load_product(self, offer_id):
        self.requested_offers.append(offer_id)
        if offer_id not in self.offers:
            raise OzonNotFound()
        return OzonProduct(
            offer_id=offer_id,
            title="Ваза из Ozon",
            description="Описание из Ozon",
            images=["https://cdn.example.test/vase.png"],
            videos=["https://cdn.example.test/vase.mp4"],
            stock_fbo=self.stock,
        )

    def load_product_by_sku(self, sku):
        if sku != SKU:
            raise OzonNotFound()
        return self.load_product(OFFER_ID)

    def read_stocks(self, offer_ids):
        return {offer_id: self.stock for offer_id in offer_ids}


@pytest.fixture
def ozon():
    return FakeOzon()


def app_for_test(
    tmp_path, ozon, database_url="postgresql+psycopg://test@localhost/test"
):
    settings = Settings(
        _env_file=None,
        admin_token=ADMIN_TOKEN,
        database_url=database_url,
        media_dir=tmp_path,
        stock_refresh_seconds=0,
        ozon_client_id="",
        ozon_api_key="",
    )
    app = create_app(settings)
    app.dependency_overrides[get_ozon_client] = lambda: ozon

    def catalog_test_owner(authorization: str | None = Header(default=None)):
        if authorization != f"Bearer {ADMIN_TOKEN}":
            raise HTTPException(401, "Unauthorized")

    app.dependency_overrides[require_admin] = catalog_test_owner
    return app


@pytest.fixture
def database_url():
    test_url = os.environ.get("TEST_DATABASE_URL")
    if not test_url:
        pytest.skip("Set TEST_DATABASE_URL to run PostgreSQL integration tests")

    # Every test gets its own PostgreSQL schema, so it can migrate and write independently.
    base_url = make_url(test_url)
    schema = f"catalog_qa_{uuid4().hex}"
    engine = create_engine(base_url)
    scoped_url = base_url.update_query_dict({"options": f"-csearch_path={schema}"})
    scoped_engine = create_engine(scoped_url)
    try:
        with engine.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        config = Config(str(APP_PATH / "alembic.ini"))
        config.set_main_option("script_location", str(APP_PATH / "migration"))
        with scoped_engine.begin() as conn:
            assert conn.scalar(text("SELECT current_schema()")) == schema
            config.attributes["connection"] = conn
            command.upgrade(config, "head")
        yield scoped_url.render_as_string(hide_password=False)
    finally:
        scoped_engine.dispose()
        try:
            with engine.begin() as conn:
                conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            engine.dispose()


@pytest.fixture
def client(tmp_path, ozon):
    with TestClient(app_for_test(tmp_path, ozon)) as client:
        yield client


@pytest.fixture
def db_client(tmp_path, ozon, database_url):
    with TestClient(app_for_test(tmp_path, ozon, database_url)) as client:
        yield client


def test_admin_routes_require_a_bearer_token(client, ozon):
    routes = [
        client.get("/api/admin/ozon/product", params={"offer_id": OFFER_ID}),
        client.get(
            "/api/admin/ozon/product",
            params={"offer_id": OFFER_ID},
            headers={"Authorization": "Bearer invalid"},
        ),
        client.post(
            "/api/admin/products",
            json={"offer_id": OFFER_ID, "title": "Ваза", "price_kopecks": 150_000},
        ),
        client.patch(
            "/api/admin/products",
            params={"offer_id": OFFER_ID},
            json={"offer_id": OFFER_ID, "title": "Ваза", "price_kopecks": 150_000},
        ),
        client.post(
            "/api/admin/media", files={"file": ("photo.png", PHOTO, "image/png")}
        ),
    ]
    assert [response.status_code for response in routes] == [401, 401, 401, 401, 401]
    assert ozon.requested_offers == []


def test_preview_loads_the_exact_seller_offer_and_maps_a_missing_offer(client, ozon):
    imported = client.get(
        "/api/admin/ozon/product",
        params={"offer_id": OFFER_ID},
        headers=ADMIN_HEADERS,
    )
    assert imported.status_code == 200
    assert imported.json() == {
        "offer_id": OFFER_ID,
        "sku": None,
        "title": "Ваза из Ozon",
        "description": "Описание из Ozon",
        "images": ["https://cdn.example.test/vase.png"],
        "videos": ["https://cdn.example.test/vase.mp4"],
        "stock_fbo": 6,
    }
    missing = client.get(
        "/api/admin/ozon/product",
        params={"offer_id": "missing"},
        headers=ADMIN_HEADERS,
    )
    assert missing.status_code == 404
    assert ozon.requested_offers == [OFFER_ID, "missing"]


def test_preview_accepts_marketplace_sku_and_keeps_canonical_seller_offer(client):
    imported = client.get(
        "/api/admin/ozon/product", params={"sku": SKU}, headers=ADMIN_HEADERS
    )
    assert imported.status_code == 200
    assert imported.json()["offer_id"] == OFFER_ID

    ambiguous = client.get(
        "/api/admin/ozon/product",
        params={"offer_id": OFFER_ID, "sku": SKU},
        headers=ADMIN_HEADERS,
    )
    assert ambiguous.status_code == 422


def test_upload_stores_supported_media_and_returns_a_public_url(client):
    unsupported = client.post(
        "/api/admin/media",
        headers=ADMIN_HEADERS,
        files={"file": ("notes.txt", b"sample document", "text/plain")},
    )
    assert unsupported.status_code == 415

    uploaded = client.post(
        "/api/admin/media",
        headers=ADMIN_HEADERS,
        files={"file": ("vase-picture.png", PHOTO, "image/png")},
    )
    assert uploaded.status_code == 201
    saved = uploaded.json()
    assert saved["kind"] == "image"
    assert saved["url"].startswith("/media/")
    assert saved["url"].endswith(".png")
    assert "vase-picture" not in saved["url"]

    served = client.get(saved["url"])
    assert served.status_code == 200
    assert served.headers["content-type"] == "image/png"
    from io import BytesIO

    from PIL import Image

    with Image.open(BytesIO(served.content)) as image:
        assert image.size == (1, 1)


def test_upload_enforces_the_photo_size_limit(client):
    oversize = PHOTO + bytes(8 * 1024 * 1024 - len(PHOTO) + 1)
    response = client.post(
        "/api/admin/media",
        headers=ADMIN_HEADERS,
        files={"file": ("big-photo.png", oversize, "image/png")},
    )
    assert response.status_code == 413


def test_publish_persists_manual_fields_and_refreshes_stock_from_ozon(db_client, ozon):
    assert db_client.get("/health").status_code == 200
    assert db_client.get("/api/products").json() == []

    preview = db_client.get(
        "/api/admin/ozon/product", params={"offer_id": OFFER_ID}, headers=ADMIN_HEADERS
    )
    assert preview.json()["stock_fbo"] == 6
    assert db_client.get("/api/products").json() == []

    ozon.stock = 2
    edited = {
        "offer_id": OFFER_ID,
        "title": "Элегантная ваза",
        "description": "Текст для собственного магазина",
        "price_kopecks": 149_950,
        "category": "Вазы",
        "color": "Белый",
        "size": "30 см",
        "material": "Керамика",
        "cover_image": "https://cdn.example.test/catalog-cover.png",
        "images": ["https://cdn.example.test/vase.png"],
        "videos": ["https://cdn.example.test/vase.mp4"],
    }
    published = db_client.post(
        "/api/admin/products", headers=ADMIN_HEADERS, json=edited
    )
    assert published.status_code == 201
    product = published.json()
    assert {field: product[field] for field in edited} == edited
    assert product["stock_fbo"] == 2
    assert product["in_stock"] is True
    assert product["stock_checked_at"]

    duplicate = db_client.post(
        "/api/admin/products", headers=ADMIN_HEADERS, json=edited
    )
    assert duplicate.status_code == 409
    assert db_client.get("/api/products").json() == [product]


def test_yandex_feed_reads_the_current_published_offer(db_client, ozon):
    db_client.get(
        "/api/admin/ozon/product", params={"offer_id": OFFER_ID}, headers=ADMIN_HEADERS
    )
    unpublished = ET.fromstring(db_client.get("/yandex-products.yml").content)
    assert unpublished.findall("./shop/offers/offer") == []

    product = {
        "offer_id": OFFER_ID,
        "title": "Ваза керамическая",
        "price_kopecks": 150050,
        "images": ["https://cdn.example.test/vase.png"],
    }
    created = db_client.post("/api/admin/products", headers=ADMIN_HEADERS, json=product)
    assert created.status_code == 201
    initial = ET.fromstring(db_client.get("/yandex-products.yml").content)
    (first,) = initial.findall("./shop/offers/offer")
    assert first.attrib["available"] == "true"
    assert first.findtext("price") == "1500.50"

    ozon.stock = 0
    refresh_fbo_stocks(db_client.app.state.sessions, ozon)
    after = ET.fromstring(db_client.get("/yandex-business.yml").content)
    (latest,) = after.findall("./shop/offers/offer")
    assert latest.attrib == {"id": first.attrib["id"], "available": "unknown"}


@pytest.mark.parametrize("stock", [0, None])
def test_unavailable_or_unconfirmed_stock_keeps_product_visible(db_client, ozon, stock):
    ozon.stock = stock
    published = db_client.post(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        json={"offer_id": OFFER_ID, "title": "Ваза", "price_kopecks": 199_000},
    )
    assert published.status_code == 201
    (product,) = db_client.get("/api/products").json()
    assert product["stock_fbo"] == stock
    assert product["in_stock"] is False


def test_catalog_marks_stale_stock_unavailable_and_uses_the_new_snapshot(
    db_client, ozon
):
    published = db_client.post(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        json={"offer_id": OFFER_ID, "title": "Ваза", "price_kopecks": 199_000},
    )
    assert published.status_code == 201
    assert published.json()["in_stock"] is True

    db = db_client.app.state.sessions
    with db.begin() as session:
        session.execute(
            text(
                "UPDATE products SET stock_checked_at = :old WHERE offer_id = :offer_id"
            ),
            {"old": datetime.now(UTC) - timedelta(days=1), "offer_id": OFFER_ID},
        )
    (stale,) = db_client.get("/api/products").json()
    assert stale["stock_fbo"] is None
    assert stale["in_stock"] is False

    ozon.stock = 11
    refresh_fbo_stocks(db, ozon)
    (current,) = db_client.get("/api/products").json()
    assert current["stock_fbo"] == 11
    assert current["in_stock"] is True
    assert current["stock_checked_at"] != stale["stock_checked_at"]


def test_edit_product_persists_site_fields_and_preserves_ozon_stock(db_client, ozon):
    cover = "https://cdn.example.test/catalog-cover.png"
    published = db_client.post(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        json={
            "offer_id": OFFER_ID,
            "title": "Первая версия",
            "price_kopecks": 199_000,
            "cover_image": cover,
        },
    )
    assert published.status_code == 201
    original = published.json()
    ozon.stock = 0

    edited_fields = {
        "offer_id": OFFER_ID,
        "title": "Обновлённая карточка",
        "description": "Уточнённое описание",
        "price_kopecks": 215_000,
        "category": "Вазы",
        "color": "Синий",
        "size": "30 см",
        "material": "Керамика",
        "images": ["https://cdn.example.test/replacement.jpg"],
        "videos": ["https://cdn.example.test/vase.mp4"],
    }
    edited = db_client.patch(
        "/api/admin/products",
        params={"offer_id": OFFER_ID},
        headers=ADMIN_HEADERS,
        json=edited_fields,
    )
    assert edited.status_code == 200
    updated = edited.json()
    assert {field: updated[field] for field in edited_fields} == edited_fields
    assert updated["stock_fbo"] == original["stock_fbo"]
    assert updated["stock_checked_at"] == original["stock_checked_at"]
    assert updated["in_stock"] is True
    assert updated["cover_image"] == cover
    assert db_client.get("/api/products").json() == [updated]

    cleared = db_client.patch(
        "/api/admin/products",
        params={"offer_id": OFFER_ID},
        headers=ADMIN_HEADERS,
        json=edited_fields | {"cover_image": None},
    )
    assert cleared.status_code == 200
    assert cleared.json()["cover_image"] is None
    assert cleared.json()["images"] == edited_fields["images"]
    assert db_client.get("/api/products").json() == [cleared.json()]
    assert ozon.requested_offers == [OFFER_ID]


def test_edit_keeps_identity_and_requires_existing_card(db_client, ozon):
    response = db_client.patch(
        "/api/admin/products",
        params={"offer_id": OFFER_ID},
        headers=ADMIN_HEADERS,
        json={"offer_id": "changed", "title": "Ваза", "price_kopecks": 199_000},
    )
    assert response.status_code == 422

    response = db_client.patch(
        "/api/admin/products",
        params={"offer_id": OFFER_ID},
        headers=ADMIN_HEADERS,
        json={"offer_id": OFFER_ID, "title": "Ваза", "price_kopecks": 199_000},
    )
    assert response.status_code == 404
    assert db_client.get("/api/products").json() == []
    assert ozon.requested_offers == []


@pytest.mark.parametrize("field", ["images", "cover_image"])
def test_edit_rejects_references_to_missing_uploads(db_client, ozon, field):
    published = db_client.post(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        json={"offer_id": OFFER_ID, "title": "Ваза", "price_kopecks": 199_000},
    )
    assert published.status_code == 201

    missing_upload = f"/media/{uuid4().hex}.png"
    response = db_client.patch(
        "/api/admin/products",
        params={"offer_id": OFFER_ID},
        headers=ADMIN_HEADERS,
        json={
            "offer_id": OFFER_ID,
            "title": "Изменение не сохранится",
            "price_kopecks": 199_000,
            field: [missing_upload] if field == "images" else missing_upload,
        },
    )
    assert response.status_code == 422
    assert db_client.get("/api/products").json() == [published.json()]
    assert ozon.requested_offers == [OFFER_ID]


def test_product_pricing_and_specifications_roundtrip(db_client, ozon):
    listing = {"offer_id": OFFER_ID, "title": "Ваза", "price_kopecks": 199_000}
    new_fields = {
        "old_price_kopecks": 215_000,
        "volume_ml": 520,
        "specifications": {
            "country": "Россия",
            "weight": 840,
            "units": 2,
            "warranty": "1 год",
            "production": "Ручная работа",
            "placement": "Для интерьера",
            "flower": "Пион",
            "plantType": "Искусственное растение",
        },
    }
    published = db_client.post(
        "/api/admin/products", headers=ADMIN_HEADERS, json=listing | new_fields
    )
    assert published.status_code == 201
    assert {field: published.json()[field] for field in new_fields} == new_fields
    assert db_client.get("/api/products").json() == [published.json()]

    legacy_edit = db_client.patch(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        params={"offer_id": OFFER_ID},
        json=listing | {"title": "Уточнённое название", "price_kopecks": 213_000},
    )
    assert legacy_edit.status_code == 200
    assert {field: legacy_edit.json()[field] for field in new_fields} == new_fields

    incompatible_legacy_edit = db_client.patch(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        params={"offer_id": OFFER_ID},
        json=listing | {"price_kopecks": 216_000},
    )
    assert incompatible_legacy_edit.status_code == 422
    assert db_client.get("/api/products").json() == [legacy_edit.json()]

    cleared_fields = {
        "old_price_kopecks": None,
        "volume_ml": None,
        "specifications": {},
    }
    explicit_clear = db_client.patch(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        params={"offer_id": OFFER_ID},
        json=listing | cleared_fields,
    )
    assert explicit_clear.status_code == 200
    assert {
        field: explicit_clear.json()[field] for field in new_fields
    } == cleared_fields
    assert db_client.get("/api/products").json() == [explicit_clear.json()]
    assert (
        explicit_clear.json()["stock_checked_at"]
        == published.json()["stock_checked_at"]
    )
    assert ozon.requested_offers == [OFFER_ID]


@pytest.mark.parametrize(
    "extra_fields",
    [
        {"old_price_kopecks": 198_999},
        {"old_price_kopecks": 10_000_000_000},
        {"volume_ml": 15},
        {"volume_ml": 100_010},
        {"specifications": {"weight": 0}},
        {"specifications": {"units": 2_147_483_648}},
        {"specifications": {"country": "а" * 121}},
        {"specifications": {"unsupported": "sample"}},
        {"cover_image": "http://cdn.example.test/catalog-cover.png"},
        {"cover_image": "/media/0123456789abcdef0123456789abcdef.mp4"},
    ],
)
def test_product_rejects_invalid_optional_fields(client, ozon, extra_fields):
    response = client.post(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        json={"offer_id": OFFER_ID, "title": "Ваза", "price_kopecks": 199_000}
        | extra_fields,
    )
    assert response.status_code == 422
    assert ozon.requested_offers == []


def test_specs_migration_preserves_preexisting_products(database_url, tmp_path, ozon):
    engine = create_engine(database_url)
    try:
        config = Config(str(APP_PATH / "alembic.ini"))
        config.set_main_option("script_location", str(APP_PATH / "migration"))
        with engine.begin() as conn:
            config.attributes["connection"] = conn
            command.downgrade(config, "0001_products")
            conn.execute(
                text(
                    "INSERT INTO products "
                    "(offer_id, title, description, category, color, size, material, "
                    "price_kopecks, images, videos) "
                    "VALUES (:offer_id, :title, '', '', '', '', '', :price, '[]', '[]')"
                ),
                {
                    "offer_id": OFFER_ID,
                    "title": "Карточка до миграции",
                    "price": 199_000,
                },
            )
            command.upgrade(config, "head")

        with TestClient(app_for_test(tmp_path, ozon, database_url)) as client:
            response = client.get("/api/products")
            assert response.status_code == 200
            (product,) = response.json()
            assert product["offer_id"] == OFFER_ID
            assert product["title"] == "Карточка до миграции"
            assert product["price_kopecks"] == 199_000
            assert product["old_price_kopecks"] is None
            assert product["cover_image"] is None
            assert product["volume_ml"] is None
            assert product["specifications"] == {}
            assert product["variant_root_offer_id"] is None
            assert product["bundle"] is None
    finally:
        engine.dispose()


def publish_fixture(db_client, ozon, offer_id, **fields):
    ozon.offers.add(offer_id)
    product = {
        "offer_id": offer_id,
        "title": f"Карточка {offer_id}",
        "description": f"Описание {offer_id}",
        "category": "Вазы",
        "price_kopecks": 150_000,
    } | fields
    response = db_client.post(
        "/api/admin/products", headers=ADMIN_HEADERS, json=product
    )
    assert response.status_code == 201, response.text
    return product


def patch_fixture(db_client, product, **fields):
    return db_client.patch(
        "/api/admin/products",
        headers=ADMIN_HEADERS,
        params={"offer_id": product["offer_id"]},
        json=product | fields,
    )


def catalog_by_offer(db_client):
    response = db_client.get("/api/products")
    assert response.status_code == 200
    return {entry["offer_id"]: entry for entry in response.json()}


def test_publish_imports_reviews_for_the_saved_sku(db_client, ozon, monkeypatch):
    sessions = db_client.app.state.sessions
    requests = []

    def read_review_page(skus, cursor):
        requests.append((skus, cursor))
        with sessions() as session:
            stored_sku = session.scalar(
                text("SELECT sku FROM products WHERE offer_id = :offer"),
                {"offer": OFFER_ID},
            )
            assert skus == [stored_sku]
        first = {
            "sku": int(SKU),
            "id": "imported-review",
            "rating": 4,
            "published_at": "2026-01-02T10:00:00Z",
            "text": "Пример импортированного отзыва",
        }
        if not cursor:
            return {"has_next": True, "last_id": "next-page", "reviews": [first]}
        second = first | {"id": "another-review", "rating": 5}
        other_sku = first | {"sku": int(SKU) + 1, "id": "other-sku"}
        return {"has_next": False, "reviews": [first, second, other_sku]}

    client = SimpleNamespace(configured=True, read_review_page=read_review_page)
    sync = OzonReviewSync(sessions, client)
    monkeypatch.setattr(db_client.app.state, "ozon_reviews", sync)
    product = publish_fixture(db_client, ozon, OFFER_ID, sku=SKU)
    expected_requests = [([SKU], ""), ([SKU], "next-page")]
    assert requests == expected_requests
    card = catalog_by_offer(db_client)[OFFER_ID]
    assert (card["rating"], card["review_count"]) == (4.5, 2)
    reviews = db_client.get(f"/api/products/{OFFER_ID}/reviews")
    assert reviews.status_code == 200
    assert reviews.json()["wildberries_reviews"] == []
    assert {review["id"] for review in reviews.json()["reviews"]} == {
        "imported-review",
        "another-review",
    }

    ordinary_edit = patch_fixture(db_client, product, title="Уточнённая карточка")
    assert ordinary_edit.status_code == 200
    assert requests == expected_requests


def test_public_review_import_is_repeatable_and_keeps_verified_rating(
    db_client, ozon, monkeypatch, tmp_path
):
    product = publish_fixture(db_client, ozon, "public-ozon-review", sku=SKU)
    known_id = "019a9a82-be2c-7c31-901e-b327bf8e1ae9"
    unrated_id = "019ae511-533d-7f53-bcd3-93cc6e82a761"
    other_id = "019ae524-0000-7000-9000-0123456789ab"
    known = {
        "id": known_id,
        "rating": 5,
        "author_name": "Мария",
        "published_at": "2026-01-03T10:00:00Z",
        "text": "Ранее загруженный отзыв",
        "photos": ["https://cdn.example.test/review.png"],
    }
    with db_client.app.state.sessions.begin() as session:
        store_snapshot(
            session,
            ReviewSnapshotInput(
                sku=SKU,
                rating=5,
                review_count=1,
                distribution=[1, 0, 0, 0, 0],
                reviews=[known],
            ),
        )

    unrated = {
        "sku": SKU,
        "id": unrated_id,
        "rating": None,
        "published_at": "2026-01-02T10:00:00Z",
        "text": "Публичный отзыв со скрытой оценкой",
        "photos": [],
    }
    extraction = [
        known | {"sku": SKU, "rating": None, "author_name": None, "photos": []},
        unrated,
        unrated,
        unrated | {"id": other_id, "sku": "999999999"},
    ]
    source = tmp_path / "ozon-public.json"
    source.write_text(json.dumps(extraction), encoding="utf-8")
    monkeypatch.setattr(
        import_product_reviews, "Settings", lambda: db_client.app.state.settings
    )
    monkeypatch.setattr(
        sys, "argv", ["import_product_reviews", "--merge-public", str(source)]
    )

    for _ in range(2):
        assert import_product_reviews.main() == 0

    review_response = db_client.get(f"/api/products/{product['offer_id']}/reviews")
    assert review_response.status_code == 200, review_response.text
    data = review_response.json()
    assert (data["rating"], data["review_count"]) == (5, 2)
    assert data["distribution"] == [1, 0, 0, 0, 0]
    by_id = {review["id"]: review for review in data["reviews"]}
    assert set(by_id) == {known_id, unrated_id}
    assert by_id[known_id]["rating"] == 5
    assert by_id[known_id]["author_name"] == known["author_name"]
    assert by_id[known_id]["photos"] == known["photos"]
    assert by_id[unrated_id]["rating"] is None
    assert by_id[unrated_id]["text"] == unrated["text"]


def test_catalog_shares_distinct_reviews_between_linked_variants(db_client, ozon):
    a_sku, b_sku = "731234501", "731234502"
    first = publish_fixture(db_client, ozon, "rated-beige", sku=a_sku)
    second = publish_fixture(db_client, ozon, "rated-blue", sku=b_sku)
    same_sku = publish_fixture(db_client, ozon, "rated-beige-copy", sku=a_sku)
    unrated = publish_fixture(db_client, ozon, "unrated", sku="731234503")
    without_sku = publish_fixture(db_client, ozon, "without-sku")
    shared = ("shared-review", 5)

    def wildberries_selection(review_id, item_id, published_at, *, rating=5):
        return {
            "review": {
                "id": review_id,
                "rating": rating,
                "published_at": published_at,
                "text": "Пример выбранного отзыва Wildberries",
                "photos": [],
            },
            "product_url": f"https://www.wildberries.ru/catalog/{item_id}/detail.aspx",
        }

    wb_first = wildberries_selection("wb-beige", 123, "2026-01-03T10:00:00Z")
    wb_second = wildberries_selection("wb-blue", 456, "2026-01-02T10:00:00Z", rating=3)
    wb_shared = wildberries_selection("shared-review", 123, "2026-01-01T10:00:00Z")
    with db_client.app.state.sessions.begin() as session:
        for sku, rating, distribution, reviews in [
            (
                a_sku,
                3.0,
                [0, 0, 1, 0, 0],
                [
                    ("beige-review", 3),
                    ("shared-review", None),
                    ("unrated-review", None),
                ],
            ),
            (b_sku, 4.5, [1, 1, 0, 0, 0], [("blue-review", 4), shared]),
            ("731234503", None, None, [("sole-unrated-review", None)]),
        ]:
            snapshot = ReviewSnapshotInput(
                sku=sku,
                rating=rating,
                review_count=len(reviews),
                distribution=distribution,
                reviews=[
                    {
                        "id": review_id,
                        "rating": stars,
                        "published_at": None,
                        "text": "Пример отзыва",
                        "photos": ["https://cdn.example.test/review.png"],
                    }
                    for review_id, stars in reviews
                ],
            )
            store_snapshot(session, snapshot)
        session.add_all(
            [
                WildberriesReviewSnapshot(sku=a_sku, payload=[wb_shared, wb_first]),
                WildberriesReviewSnapshot(sku=b_sku, payload=[wb_second, wb_shared]),
            ]
        )

    variants = [first, second, same_sku]
    for member in variants[1:]:
        linked = patch_fixture(
            db_client, first, link_variant_offer_id=member["offer_id"]
        )
        assert linked.status_code == 200, linked.text
        assert (linked.json()["rating"], linked.json()["review_count"]) == (4.17, 7)

    statements = []

    def capture_query(_connection, _cursor, statement, *_details):
        statements.append(statement)

    engine = db_client.app.state.engine
    event.listen(engine, "before_cursor_execute", capture_query)
    try:
        products = catalog_by_offer(db_client)
    finally:
        event.remove(engine, "before_cursor_execute", capture_query)

    assert len(statements) == 1
    assert products[second["offer_id"]]["variant_root_offer_id"] == first["offer_id"]
    for offer, expected in [(item, (4.17, 7)) for item in variants] + [
        (unrated, (0, 1)),
        (without_sku, (0, 0)),
    ]:
        product = products[offer["offer_id"]]
        assert (product["rating"], product["review_count"]) == expected
        assert {"reviews", "distribution", "photos", "wildberries_reviews"}.isdisjoint(
            product
        )

    def public_reviews(offer):
        response = db_client.get(f"/api/products/{offer['offer_id']}/reviews")
        assert response.status_code == 200, response.text
        return response.json()

    combined = public_reviews(first)
    assert combined["rating"] == 4.17
    assert combined["review_count"] == 7
    assert combined["distribution"] == [3, 1, 2, 0, 0]
    assert {review["id"]: review["rating"] for review in combined["reviews"]} == {
        "beige-review": 3,
        "blue-review": 4,
        "shared-review": 5,
        "unrated-review": None,
    }

    def selected_sources(entries):
        return [(entry["review"]["id"], entry["product_url"]) for entry in entries]

    assert selected_sources(combined["wildberries_reviews"]) == selected_sources(
        [wb_first, wb_second, wb_shared]
    )
    assert combined == public_reviews(second) == public_reviews(same_sku)
    assert public_reviews(unrated)["wildberries_reviews"] == []
    assert public_reviews(unrated)["rating"] is None
    assert public_reviews(unrated)["distribution"] is None
    assert public_reviews(without_sku)["wildberries_reviews"] == []

    detached = patch_fixture(
        db_client, first, unlink_variant_offer_id=second["offer_id"]
    )
    assert detached.status_code == 200, detached.text
    products = catalog_by_offer(db_client)
    for offer, expected in [(first, (4.33, 5)), (second, (4.25, 4)), (same_sku, (4.33, 5))]:
        review_data = public_reviews(offer)
        product = products[offer["offer_id"]]
        assert (product["rating"], product["review_count"]) == expected
        assert (review_data["rating"], review_data["review_count"]) == expected
    assert {review["id"] for review in public_reviews(second)["reviews"]} == {
        "blue-review",
        "shared-review",
    }
    for offer, selections in [
        (first, [wb_first, wb_shared]),
        (same_sku, [wb_first, wb_shared]),
        (second, [wb_second, wb_shared]),
    ]:
        assert selected_sources(public_reviews(offer)["wildberries_reviews"]) == (
            selected_sources(selections)
        )


def test_linking_groups_is_flat_and_preserves_independent_product_fields(
    db_client, ozon
):
    first = publish_fixture(db_client, ozon, "vase-white", color="Белый")
    left = publish_fixture(db_client, ozon, "vase-blue", color="Синий")
    second = publish_fixture(db_client, ozon, "vase-pink", color="Розовый")
    right = publish_fixture(
        db_client, ozon, "vase-green", price_kopecks=240_000, color="Зелёный"
    )
    for root, member in [(first, left), (second, right)]:
        response = patch_fixture(
            db_client, root, link_variant_offer_id=member["offer_id"]
        )
        assert response.status_code == 200, response.text

    merged = patch_fixture(db_client, left, link_variant_offer_id=right["offer_id"])
    assert merged.status_code == 200, merged.text
    assert merged.json()["variant_root_offer_id"] == first["offer_id"]
    products = catalog_by_offer(db_client)
    assert products[first["offer_id"]]["variant_root_offer_id"] is None
    for member in [left, second, right]:
        assert (
            products[member["offer_id"]]["variant_root_offer_id"] == first["offer_id"]
        )
    for fixture in [first, left, second, right]:
        entry = products[fixture["offer_id"]]
        assert {field: entry[field] for field in fixture} == fixture
        assert entry["stock_fbo"] == ozon.stock

    edits = {
        "title": "Название только зелёной вазы",
        "description": "Описание только зелёной вазы",
        "category": "Цветы",
    }
    edited = patch_fixture(db_client, right, **edits)
    assert edited.status_code == 200, edited.text
    updated = catalog_by_offer(db_client)
    right_entry = updated[right["offer_id"]]
    assert {field: right_entry[field] for field in edits} == edits
    assert right_entry["variant_root_offer_id"] == first["offer_id"]
    for entry in [first, left, second]:
        assert updated[entry["offer_id"]] == products[entry["offer_id"]]
    assert ozon.requested_offers == [
        product["offer_id"] for product in [first, left, second, right]
    ]


def test_rejects_invalid_group_operations_without_saving_changes(db_client, ozon):
    root = publish_fixture(db_client, ozon, "vase-root")
    child = publish_fixture(db_client, ozon, "vase-child")
    sibling = publish_fixture(db_client, ozon, "vase-sibling")
    flower = publish_fixture(db_client, ozon, "flower-outside", category="Цветы")
    for variant in [child, sibling]:
        response = patch_fixture(
            db_client, root, link_variant_offer_id=variant["offer_id"]
        )
        assert response.status_code == 200, response.text

    before = catalog_by_offer(db_client)
    for invalid in [
        {"link_variant_offer_id": root["offer_id"]},
        {"link_variant_offer_id": child["offer_id"]},
        {"link_variant_offer_id": "missing"},
        {"link_variant_offer_id": flower["offer_id"]},
        {"unlink_variant_offer_id": flower["offer_id"]},
        {
            "link_variant_offer_id": flower["offer_id"],
            "unlink_variant_offer_id": child["offer_id"],
        },
    ]:
        response = patch_fixture(
            db_client, root, title="Не должно сохраниться", **invalid
        )
        assert response.status_code == 422, response.text
        assert catalog_by_offer(db_client) == before


def test_detach_any_product_and_reanchor_when_original_anchor_leaves(db_client, ozon):
    anchor = publish_fixture(db_client, ozon, "vase-anchor")
    second = publish_fixture(db_client, ozon, "vase-second")
    third = publish_fixture(db_client, ozon, "vase-third")
    fourth = publish_fixture(db_client, ozon, "vase-fourth")
    for member in [second, third, fourth]:
        response = patch_fixture(
            db_client, anchor, link_variant_offer_id=member["offer_id"]
        )
        assert response.status_code == 200, response.text

    detached = patch_fixture(
        db_client, third, unlink_variant_offer_id=anchor["offer_id"]
    )
    assert detached.status_code == 200, detached.text
    products = catalog_by_offer(db_client)
    assert products[anchor["offer_id"]]["variant_root_offer_id"] is None
    assert products[second["offer_id"]]["variant_root_offer_id"] is None
    for member in [third, fourth]:
        assert (
            products[member["offer_id"]]["variant_root_offer_id"] == second["offer_id"]
        )

    detached = patch_fixture(
        db_client, third, unlink_variant_offer_id=fourth["offer_id"]
    )
    assert detached.status_code == 200, detached.text
    products = catalog_by_offer(db_client)
    assert products[fourth["offer_id"]]["variant_root_offer_id"] is None
    assert products[third["offer_id"]]["variant_root_offer_id"] == second["offer_id"]

    self_detached = patch_fixture(
        db_client,
        third,
        title="Название отдельной карточки",
        unlink_variant_offer_id=third["offer_id"],
    )
    assert self_detached.status_code == 200, self_detached.text
    assert self_detached.json()["variant_root_offer_id"] is None
    assert self_detached.json()["title"] == "Название отдельной карточки"
    products = catalog_by_offer(db_client)
    assert products[second["offer_id"]]["title"] == second["title"]
    assert all(
        product["variant_root_offer_id"] is None for product in products.values()
    )


def test_bundle_create_replace_legacy_preserve_and_clear(db_client, ozon):
    partner = publish_fixture(db_client, ozon, "bundle-partner", category="Цветы")
    bundle = {
        "offer_id": partner["offer_id"],
        "images": ["https://cdn.example.test/bundle.png"],
    }
    primary = publish_fixture(db_client, ozon, "bundle-primary", bundle=bundle)
    legacy_input = {key: value for key, value in primary.items() if key != "bundle"}

    assert catalog_by_offer(db_client)[primary["offer_id"]]["bundle"] == bundle
    initial = patch_fixture(db_client, legacy_input, title="Обновлённый комплект")
    assert initial.status_code == 200, initial.text
    assert initial.json()["bundle"] == bundle

    different = publish_fixture(db_client, ozon, "bundle-alternative")
    replacement = {"offer_id": different["offer_id"], "images": []}
    updated = patch_fixture(db_client, legacy_input, bundle=replacement)
    assert updated.status_code == 200, updated.text
    assert updated.json()["bundle"] == replacement
    assert catalog_by_offer(db_client)[primary["offer_id"]]["bundle"] == replacement

    cleared = patch_fixture(db_client, legacy_input, bundle=None)
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["bundle"] is None
    products = catalog_by_offer(db_client)
    assert products[primary["offer_id"]]["bundle"] is None
    assert products[different["offer_id"]]["bundle"] is None


def test_typed_content_blocks_keep_legacy_defaults_and_bundle_separate(db_client, ozon):
    partner = publish_fixture(db_client, ozon, "typed-partner")
    bundle = {
        "offer_id": partner["offer_id"],
        "images": ["https://cdn.example.test/bundle.png"],
    }
    primary = publish_fixture(db_client, ozon, "typed-primary", bundle=bundle)
    legacy = {"title": "Состав", "description": "Старая карточка", "images": []}
    with db_client.app.state.sessions.begin() as session:
        session.execute(
            update(Product)
            .where(Product.offer_id == primary["offer_id"])
            .values(content_blocks=[legacy])
        )

    before = catalog_by_offer(db_client)[primary["offer_id"]]
    assert before["content_blocks"] == [{**legacy, "kind": "materials"}]
    assert before["bundle"] == bundle

    blocks = [
        {"kind": "instructions", "title": "Инструкция"},
        {"kind": "bundle", "title": "Комплект", "description": "Подходит к вазе"},
        {"kind": "gallery", "title": "Фотографии"},
    ]
    changed = patch_fixture(db_client, primary, content_blocks=blocks)
    assert changed.status_code == 200, changed.text
    expected = [{"description": "", "images": [], **block} for block in blocks]
    assert changed.json()["content_blocks"] == expected
    assert changed.json()["bundle"] == bundle

    denied = patch_fixture(db_client, primary, content_blocks=[*blocks, blocks[1]])
    assert denied.status_code == 422, denied.text
    preserved = patch_fixture(db_client, primary, title="Новое название")
    assert preserved.status_code == 200, preserved.text
    assert preserved.json()["content_blocks"] == expected
    assert (
        catalog_by_offer(db_client)[primary["offer_id"]]["content_blocks"] == expected
    )

    ordinary = [legacy] * 8
    full = patch_fixture(db_client, primary, content_blocks=[*ordinary, blocks[1]])
    assert full.status_code == 200, full.text
    assert len(full.json()["content_blocks"]) == 9
    excess = patch_fixture(db_client, primary, content_blocks=[*ordinary, legacy])
    assert excess.status_code == 422, excess.text
    assert (
        catalog_by_offer(db_client)[primary["offer_id"]]["content_blocks"]
        == (full.json()["content_blocks"])
    )


def test_invalid_bundle_preserves_the_previously_saved_product(db_client, ozon):
    first = publish_fixture(db_client, ozon, "known-primary")
    partner = publish_fixture(db_client, ozon, "known-partner")
    before = catalog_by_offer(db_client)
    for invalid in [
        {"offer_id": first["offer_id"], "images": []},
        {"offer_id": "missing", "images": []},
        {"offer_id": partner["offer_id"], "images": [f"/media/{uuid4().hex}.png"]},
        {
            "offer_id": partner["offer_id"],
            "images": ["http://cdn.example.test/bundle.png"],
        },
    ]:
        response = patch_fixture(
            db_client, first, title="Не должно сохраниться", bundle=invalid
        )
        assert response.status_code == 422, response.text
        assert catalog_by_offer(db_client) == before
