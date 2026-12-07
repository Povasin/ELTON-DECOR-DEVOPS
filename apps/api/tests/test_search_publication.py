import json
from base64 import b64decode
from datetime import UTC, datetime, timedelta
from unittest.mock import Mock
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from src.main import create_app, get_session
from src.models import Product
from src.settings import Settings


@pytest.fixture
def search_client(tmp_path):
    settings = Settings(
        _env_file=None,
        customer_origin="https://shop.example.test/",
        media_dir=tmp_path,
    )
    app = create_app(settings)
    db = Mock(spec=Session)
    app.dependency_overrides[get_session] = lambda: db
    return TestClient(app), db


def make_product(**updates) -> Product:
    fields = {
        "id": 1,
        "offer_id": "белая ваза / 15%",
        "title": "Ваза белая & матовая",
        "description": "<p>Керамика &amp; глазурь.</p><p>Бесплатная доставка.</p>",
        "category": "",
        "price_kopecks": 127050,
        "old_price_kopecks": 150000,
        "stock_fbo": 3,
        "stock_checked_at": datetime.now(UTC),
        "images": ["https://images.example.test/vase.png?x=3&y=4"],
    }
    return Product(**(fields | updates))


@pytest.mark.parametrize(
    ("path", "unavailable"),
    [("/yandex-products.yml", "false"), ("/yandex-business.yml", "unknown")],
)
def test_yandex_feed_matches_storefront_data(
    search_client, tmp_path, path, unavailable
):
    client, db = search_client
    cover = "f" * 32 + ".webp"
    (tmp_path / cover).touch()
    available = make_product(cover_image=f"/media/{cover}")
    stale = make_product(
        id=2,
        offer_id="stale",
        title="Искусственные цветы для декора в горшке",
        stock_checked_at=datetime.now(UTC) - timedelta(days=1),
    )
    empty = make_product(id=3, offer_id="without-image", images=[])
    db.scalars.return_value = [available, stale, empty]

    response = client.get(path, headers={"host": "untrusted.example.test"})
    assert response.status_code == 200
    assert response.headers["content-type"] == "application/xml; charset=utf-8"
    root = ET.fromstring(response.content)
    assert root.tag == "yml_catalog"
    assert root.findtext("./shop/name") == "ELTON & DECOR"
    assert root.find("./shop/currencies/currency").attrib == {"id": "RUB", "rate": "1"}
    offers = root.findall("./shop/offers/offer")
    assert len(offers) == 2
    first, second = offers
    assert len({offer.attrib["id"] for offer in offers}) == 2
    assert first.attrib["available"] == "true"
    assert second.attrib["available"] == unavailable
    assert first.findtext("url") == (
        "https://shop.example.test/product/"
        "%D0%B1%D0%B5%D0%BB%D0%B0%D1%8F%20%D0%B2%D0%B0%D0%B7%D0%B0%20%2F%2015%25"
    )
    assert first.findtext("currencyId") == "RUB"
    assert first.findtext("name") == available.title
    assert first.findtext("price") == "1270.50"
    assert first.findtext("oldprice") == ("1500" if unavailable == "false" else None)
    assert first.findtext("picture") == f"https://shop.example.test/media/{cover}"
    assert second.findtext("picture") == stale.images[0]
    assert first.findtext("description") == "Керамика & глазурь."
    assert first.findtext("vendor") == "ELTON & DECOR"
    categories = {
        entry.attrib["id"]: entry.text
        for entry in root.findall("./shop/categories/category")
    }
    assert categories[first.findtext("categoryId")] == "Вазы"
    assert categories[second.findtext("categoryId")] == "Композиции"

    head = client.head(path)
    assert head.status_code == 200
    assert head.content == b""
    assert head.headers["content-type"] == response.headers["content-type"]
    assert head.headers["content-length"] == str(len(response.content))


def test_sitemap_includes_canonical_routes_and_all_product_ids(search_client):
    client, db = search_client
    db.scalars.return_value = ["..", "ваза / 01%2F"]
    response = client.get("/sitemap.xml")
    assert response.status_code == 200
    root = ET.fromstring(response.content)
    namespace = "http://www.sitemaps.org/schemas/sitemap/0.9"
    assert root.tag == f"{{{namespace}}}urlset"
    urls = {node.text for node in root.findall(f".//{{{namespace}}}loc")}
    assert {
        "https://shop.example.test/catalog?category=flowers",
        "https://shop.example.test/buyers/contacts",
        "https://shop.example.test/product?offer_id=..",
        "https://shop.example.test/product/%D0%B2%D0%B0%D0%B7%D0%B0%20%2F%2001%252F",
    } <= urls
    assert all(
        urlsplit(url).path not in {"/admin", "/account", "/cart"} for url in urls
    )
    assert client.head("/sitemap.xml").status_code == 200


def test_search_product_handles_duplicate_titles_and_template_characters(search_client):
    client, db = search_client
    product = make_product(title="Ваза {{ env `SECRET` }} & матовая")
    db.scalar.side_effect = [product, 2, None, SQLAlchemyError()]

    response = client.get("/api/search-product", params={"offer_id": product.offer_id})
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    assert response.headers["x-robots-tag"] == "noindex"
    assert "{{" not in response.text
    result = json.loads(b64decode(response.content))
    assert result == {
        "status": 200,
        "product_path": "/product/%D0%B1%D0%B5%D0%BB%D0%B0%D1%8F%20%D0%B2%D0%B0%D0%B7%D0%B0%20%2F%2015%25",
        "title": product.title,
        "distinguish": True,
        "offer_id": product.offer_id,
        "description": "Керамика & глазурь. Бесплатная доставка.",
        "category": "vases",
        "image_url": product.images[0],
        "price_kopecks": 127050,
        "in_stock": True,
    }
    for status in (404, 503):
        envelope = client.get("/api/search-product", params={"offer_id": "x"})
        assert envelope.status_code == 200
        assert json.loads(b64decode(envelope.content)) == {"status": status}
    assert client.get("/api/search-product").status_code == 422


def test_xml_service_surfaces_database_failure(search_client):
    client, db = search_client
    db.scalars.side_effect = SQLAlchemyError()
    for path in ("/sitemap.xml", "/yandex-products.yml", "/yandex-business.yml"):
        assert client.get(path).status_code == 503
        assert client.head(path).status_code == 503
