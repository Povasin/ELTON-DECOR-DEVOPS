from datetime import UTC, datetime

from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import insert
from src.models import Product
from src.settings import Settings


def main() -> None:
    settings = Settings()
    if settings.database_url or (settings.postgres_host, settings.postgres_db) != (
        "db",
        "elton_demo",
    ):
        raise SystemExit(
            "Demo catalog requires the elton_demo database in the demo Compose stack."
        )

    checked_at = datetime.now(UTC)
    products = [
        {
            "offer_id": "demo-vase",
            "title": "Демонстрационная керамическая ваза",
            "description": "Учебный товар для проверки каталога.",
            "category": "vases",
            "color": "Белый",
            "size": "15 см",
            "material": "Керамика",
            "price_kopecks": 79000,
            "images": [],
            "videos": [],
            "stock_fbo": 7,
            "stock_checked_at": checked_at,
        },
        {
            "offer_id": "demo-bouquet",
            "title": "Демонстрационный букет",
            "description": "Учебный товар без остатка для проверки каталога.",
            "category": "flowers",
            "color": "Розовый",
            "size": "36 см",
            "material": "Текстиль",
            "price_kopecks": 59000,
            "images": [],
            "videos": [],
            "stock_fbo": 0,
            "stock_checked_at": checked_at,
        },
    ]
    statement = insert(Product).values(products)
    engine = create_engine(settings.sqlalchemy_url, hide_parameters=True)
    try:
        with engine.begin() as connection:
            connection.execute(
                statement.on_conflict_do_update(
                    index_elements=[Product.offer_id],
                    set_={"stock_checked_at": statement.excluded.stock_checked_at},
                )
            )
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
