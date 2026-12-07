"""Serve the real API with isolated PostgreSQL data and canned Seller API responses."""

import os
import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

import uvicorn
from alembic import command
from alembic.config import Config
from sqlalchemy import create_engine, delete, text
from sqlalchemy.engine import make_url

APP_PATH = Path(__file__).resolve().parents[2] / "apps" / "api"
PRODUCTS = {
    "e2e-vase-101": ("731234501", "Ваза из Ozon", "Описание из Ozon"),
    "e2e-variant-short": ("731234502", "Низкая розовая ваза", "Описание низкой вазы"),
    "e2e-variant-tall": ("731234503", "Высокая розовая ваза", "Описание высокой вазы"),
    "e2e-bundle-flower": ("731234504", "Цветок для комплекта", "Описание цветка"),
    "e2e-bundle-empty": (
        "731234505",
        "Товар без остатка",
        "Описание товара без остатка",
    ),
}
PICKUP_POINTS = {
    817001: ("Ярославль, улица Кирова, дом 10", 57.6261, 39.8845),
    817002: ("Ярославль, улица Свободы, дом 15", 57.6250, 39.8759),
}
ETA_PRODUCTS = {
    "eta-vase": ("731234511", "Ваза для проверки доставки", 1),
    "eta-flowers": ("731234512", "Цветы для проверки доставки", 3),
}
ETA_EMAIL = "eta-customer@example.test"
ETA_PHONE = "+79000000106"
ETA_CONTACT_PHONE = "+79000000107"
ETA_PHONES = {phone.removeprefix("+") for phone in (ETA_PHONE, ETA_CONTACT_PHONE)}


def serve(database_url: str) -> None:
    sys.path.insert(0, str(APP_PATH))
    from fastapi import HTTPException
    from src import customer_auth
    from src.main import create_app, get_ozon_client
    from src.ozon import (
        DELIVERY_CHECK,
        DELIVERY_CHECKOUT,
        DELIVERY_POINT_INFO,
        DELIVERY_POINT_LIST,
        PRODUCT_DESCRIPTION,
        PRODUCT_INFO,
        PRODUCT_STOCKS,
        OzonClient,
    )
    from src.settings import Settings

    fixture_day = datetime.now(UTC).replace(hour=22, minute=0, second=0, microsecond=0) + timedelta(days=7)

    class FixtureOzon(OzonClient):
        def _read_json(self, path, payload, *, timeout=8):
            if path == DELIVERY_CHECK:
                return {"is_possible": set(payload) == {"client_phone"} and payload["client_phone"] in ETA_PHONES}
            if path == DELIVERY_CHECKOUT:
                assert payload["buyer_phone"] in ETA_PHONES
                assert payload["delivery_schema"] == "FBO"
                point_id = payload["delivery_type"]["pick_up"]["map_point_id"]
                assert point_id in PICKUP_POINTS
                splits = []
                for item in payload["items"]:
                    product = ETA_PRODUCTS.get(item["offer_id"])
                    if product is None:
                        return {"splits": []}
                    sku, _, offset = product
                    assert set(item) == {"offer_id", "quantity"}
                    start = fixture_day + timedelta(
                        days=offset + (item["quantity"] - 1) * 4 + (point_id - 817001) * 2
                    )
                    splits.append({
                        "delivery_schema": "FBO",
                        "items": [{**item, "sku": int(sku)}],
                        "delivery_method": {
                            "delivery_type": "PVZ",
                            "delivery_time_zone_offset": 180,
                            "timeslots": [
                                {"client_date_range": None, "logistic_date_range": {
                                    "from": start.isoformat(),
                                    "to": (start + timedelta(hours=4)).isoformat(),
                                }}
                            ],
                        },
                    })
                return {"splits": splits}
            if path == DELIVERY_POINT_LIST:
                assert payload == {}
                return {
                    "points": [
                        {"map_point_id": point_id, "coordinate": {"lat": lat, "long": lon}}
                        for point_id, (_, lat, lon) in PICKUP_POINTS.items()
                    ]
                }
            if path == DELIVERY_POINT_INFO:
                return {
                    "points": [
                        {
                            "enabled": True,
                            "delivery_method": {
                                "map_point_id": int(point_id),
                                "address": address,
                                "coordinates": {"lat": lat, "long": lon},
                                "delivery_type": {"id": 1002, "name": "Самовывоз"},
                            },
                        }
                        for point_id in payload["map_point_ids"]
                        for address, lat, lon in (PICKUP_POINTS[int(point_id)],)
                    ]
                }
            if path == PRODUCT_INFO:
                return {
                    "items": [
                        {"offer_id": offer_id, "name": title, "sku": sku}
                        for offer_id, (sku, title, _) in PRODUCTS.items()
                        if payload in ({"sku": [sku]}, {"offer_id": [offer_id]})
                    ]
                }
            if path == PRODUCT_DESCRIPTION:
                offer_id = payload["offer_id"]
                return {
                    "result": {
                        "offer_id": offer_id,
                        "description": PRODUCTS[offer_id][2],
                    }
                }
            if path == PRODUCT_STOCKS:
                return {
                    "items": [
                        {
                            "offer_id": offer_id,
                            "stocks": [
                                {
                                    "type": "fbo",
                                    "present": 4
                                    if offer_id == "e2e-bundle-empty"
                                    else 9,
                                    "reserved": 4,
                                },
                                {"type": "fbs", "present": 80, "reserved": 0},
                            ],
                        }
                        for offer_id in payload["filter"]["offer_id"]
                        if offer_id in PRODUCTS
                    ]
                }
            raise AssertionError(f"Unexpected Seller API fixture request to {path}")

    base_url = make_url(database_url)
    schema = f"catalog_e2e_{uuid4().hex}"
    scoped_url = base_url.update_query_dict({"options": f"-csearch_path={schema}"})
    engine = create_engine(base_url, hide_parameters=True)
    scoped_engine = create_engine(scoped_url, hide_parameters=True)
    try:
        with engine.begin() as conn:
            conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        config = Config(str(APP_PATH / "alembic.ini"))
        with scoped_engine.begin() as conn:
            assert conn.scalar(text("SELECT current_schema()")) == schema
            config.attributes["connection"] = conn
            command.upgrade(config, "head")
        with TemporaryDirectory(prefix="elton-e2e-media-") as media_dir:
            settings = Settings(
                _env_file=None,
                database_url=scoped_url.render_as_string(hide_password=False),
                media_dir=Path(media_dir),
                admin_origin="https://localhost:8443",
                customer_origin="https://localhost:8443",
                customer_auth_secret="fixture-only-secret-for-local-playwright",
                ozon_client_id="",
                ozon_api_key="",
                stock_refresh_seconds=0,
            )
            app = create_app(settings)
            fixture_ozon = FixtureOzon(settings)
            app.dependency_overrides[get_ozon_client] = lambda: fixture_ozon
            app.state.ozon._read_json = fixture_ozon._read_json

            def fixture_address_search(query: str) -> dict:
                if query == "Ярославль, Тестовый переулок, 12":
                    return {"features": None}
                if query != "Ярославль, Ушинского":
                    return {"features": []}
                return {
                    "features": [
                        {
                            "type": "Feature",
                            "geometry": {"type": "Point", "coordinates": [39.886, 57.626]},
                            "properties": {
                                "osm_key": "place",
                                "osm_value": "house",
                                "countrycode": "RU",
                                "city": "Ярославль",
                                "street": "улица Ушинского",
                                "housenumber": number,
                            },
                        }
                        for number in ("6", "8")
                    ]
                }

            app.state.address_suggestions._fetch = fixture_address_search

            messages: dict[tuple[str, str], str] = {}
            test_emails = {
                "customer@example.test",
                "existing-customer@example.test",
                "photo-customer@example.test",
                ETA_EMAIL,
            }

            def capture_email(_settings: Settings, recipient: str, code: str) -> None:
                if recipient not in test_emails:
                    raise customer_auth.CodeDeliveryUnavailable
                messages["email", recipient] = code

            def capture_sms(_settings: Settings, recipient: str, code: str) -> None:
                if recipient not in {"+79000000101", "+79000000103"}:
                    raise customer_auth.CodeDeliveryUnavailable
                messages["sms", recipient] = code

            customer_auth.send_email_code = capture_email
            customer_auth.send_phone_code = capture_sms

            @app.get("/__test/customer-code/{channel}", include_in_schema=False)
            def captured_code(channel: str, recipient: str):
                code = messages.pop((channel, recipient), None)
                if code is None:
                    raise HTTPException(404)
                return {"code": code}

            from fastapi.staticfiles import StaticFiles
            from sqlalchemy.orm import Session
            from src.admin_auth import digest, passwords
            from src.models import (
                CustomerAccount,
                OwnerAccount,
                OwnerChallenge,
                Product,
            )

            @app.post("/__test/pickup-estimate-catalog", status_code=204, include_in_schema=False)
            def seed_estimate_catalog():
                with Session(scoped_engine) as session, session.begin():
                    for offer_id, (sku, title, _) in ETA_PRODUCTS.items():
                        session.add(Product(
                            offer_id=offer_id, sku=sku, title=title, description="Тестовый товар",
                            category="Вазы", color="", size="", material="", price_kopecks=100_000,
                            images=[f"{settings.customer_origin}/assets/product-1.webp"], videos=[],
                            stock_fbo=5, stock_checked_at=datetime.now(UTC),
                        ))

            @app.delete("/__test/pickup-estimate-catalog", status_code=204, include_in_schema=False)
            def clear_estimate_catalog():
                with Session(scoped_engine) as session, session.begin():
                    session.execute(delete(Product).where(Product.offer_id.in_(ETA_PRODUCTS)))

            with Session(scoped_engine) as session:
                first_pickup = min(PICKUP_POINTS)
                address, latitude, longitude = PICKUP_POINTS[first_pickup]
                session.add(CustomerAccount(
                    id=uuid4(), name="Анна", email=ETA_EMAIL, phone=ETA_PHONE,
                    pickup_point={"id": str(first_pickup), "address": address, "latitude": latitude, "longitude": longitude},
                    password_hash=customer_auth.passwords.hash("local browser test password"),
                    created_at=datetime.now(UTC),
                ))
                session.add(
                    CustomerAccount(
                        id=uuid4(),
                        name="Анна",
                        email="existing-customer@example.test",
                        phone="+79000000102",
                        password_hash=customer_auth.passwords.hash(
                            "local browser test password"
                        ),
                        created_at=datetime.now(UTC),
                    )
                )
                session.add(
                    CustomerAccount(
                        id=uuid4(),
                        name="Анна",
                        email="photo-customer@example.test",
                        phone="+79000000105",
                        password_hash=customer_auth.passwords.hash(
                            "local browser test password"
                        ),
                        created_at=datetime.now(UTC),
                    )
                )
                session.add(
                    OwnerAccount(
                        id=1,
                        email="owner@example.test",
                        password_hash=passwords.hash("only-for-testing-password"),
                    )
                )
                for suffix in (
                    "auth",
                    "backup",
                    "catalog1",
                    "catalog2",
                    "overview",
                    "ozon-analytics",
                ):
                    session.add(
                        OwnerChallenge(
                            token_hash=digest(
                                f"test-registration-token-0123456789-{suffix}"
                            ),
                            kind="bootstrap",
                            challenge="",
                            expires_at=datetime.now(UTC) + timedelta(minutes=10),
                        )
                    )
                session.add(
                    OwnerChallenge(
                        token_hash=digest("test-registration-token-0123456789-expired"),
                        kind="bootstrap",
                        challenge="",
                        expires_at=datetime.now(UTC) - timedelta(minutes=1),
                    )
                )
                session.commit()
            from fastapi.responses import FileResponse

            @app.get("/admin", include_in_schema=False)
            @app.get("/admin/{path:path}", include_in_schema=False)
            @app.get("/catalog", include_in_schema=False)
            @app.get("/cart", include_in_schema=False)
            @app.get("/checkout", include_in_schema=False)
            @app.get("/login", include_in_schema=False)
            @app.get("/register", include_in_schema=False)
            @app.get("/account", include_in_schema=False)
            @app.get("/product", include_in_schema=False)
            @app.get("/product/{path:path}", include_in_schema=False)
            @app.get("/about", include_in_schema=False)
            @app.get("/buyers", include_in_schema=False)
            @app.get("/buyers/{path:path}", include_in_schema=False)
            @app.get("/privacy", include_in_schema=False)
            @app.get("/privacy/{path:path}", include_in_schema=False)
            @app.get("/agreement", include_in_schema=False)
            @app.get("/agreement/{path:path}", include_in_schema=False)
            @app.get("/offer", include_in_schema=False)
            @app.get("/info/{path}.html", include_in_schema=False)
            def application_page(path: str = ""):
                return FileResponse(APP_PATH.parent / "web" / "dist" / "index.html")

            app.mount(
                "/",
                StaticFiles(directory=str(APP_PATH.parent / "web" / "dist"), html=True),
                name="web",
            )
            import ipaddress

            from cryptography import x509
            from cryptography.hazmat.primitives import hashes, serialization
            from cryptography.hazmat.primitives.asymmetric import rsa
            from cryptography.x509.oid import NameOID

            key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
            name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
            cert = (
                x509.CertificateBuilder()
                .subject_name(name)
                .issuer_name(name)
                .public_key(key.public_key())
                .serial_number(x509.random_serial_number())
                .not_valid_before(datetime.now(UTC) - timedelta(minutes=1))
                .not_valid_after(datetime.now(UTC) + timedelta(days=1))
                .add_extension(
                    x509.SubjectAlternativeName(
                        [
                            x509.DNSName("localhost"),
                            x509.IPAddress(ipaddress.ip_address("127.0.0.1")),
                        ]
                    ),
                    critical=False,
                )
                .sign(key, hashes.SHA256())
            )
            cert_path = Path(media_dir) / "cert.pem"
            key_path = Path(media_dir) / "key.pem"
            cert_path.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
            key_path.write_bytes(
                key.private_bytes(
                    serialization.Encoding.PEM,
                    serialization.PrivateFormat.PKCS8,
                    serialization.NoEncryption(),
                )
            )
            uvicorn.run(
                app,
                host=os.environ.get("TEST_API_HOST", "127.0.0.1"),
                port=int(os.environ.get("TEST_API_PORT", "8443")),
                ssl_certfile=str(cert_path),
                ssl_keyfile=str(key_path),
                log_level="warning",
            )
    finally:
        scoped_engine.dispose()
        try:
            with engine.begin() as conn:
                conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            engine.dispose()


if __name__ == "__main__":
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        raise SystemExit("Set TEST_DATABASE_URL to a disposable PostgreSQL database.")
    # The import of src.main also constructs its default application.
    os.environ.update(DATABASE_URL=url, OZON_CLIENT_ID="", OZON_API_KEY="")
    serve(url)
