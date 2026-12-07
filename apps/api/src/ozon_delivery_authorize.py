import argparse
import json

from sqlalchemy import create_engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import sessionmaker

from .ozon_delivery_oauth import OzonDeliveryOAuth, OzonDeliveryOAuthNotConfigured
from .settings import Settings


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Manage the store's Ozon Delivery OAuth"
    )
    parser.add_argument("command", choices=("start", "status"))
    command = parser.parse_args().command

    settings = Settings()
    engine = create_engine(settings.sqlalchemy_url, hide_parameters=True)
    service = OzonDeliveryOAuth(settings, sessionmaker(engine))
    try:
        if command == "start":
            print(service.start())
        else:
            print(
                json.dumps(
                    {"configured": service.configured, "connected": service.connected()}
                )
            )
    except OzonDeliveryOAuthNotConfigured:
        parser.exit(1, "Ozon Delivery OAuth is not configured.\n")
    except SQLAlchemyError:
        parser.exit(
            1, "Ozon Delivery OAuth storage is unavailable. Check the migration.\n"
        )
    finally:
        service.close()
        engine.dispose()


if __name__ == "__main__":
    main()
