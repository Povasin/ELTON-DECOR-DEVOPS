from alembic import context
from sqlalchemy import create_engine, pool

from src.models import Base
from src.settings import Settings

config = context.config


def run_migrations() -> None:
    external_connection = config.attributes.get("connection")
    if context.is_offline_mode():
        context.configure(
            url=Settings().sqlalchemy_url,
            target_metadata=Base.metadata,
            literal_binds=True,
        )
        with context.begin_transaction():
            context.run_migrations()
        return

    if external_connection is not None:
        context.configure(connection=external_connection, target_metadata=Base.metadata)
        with context.begin_transaction():
            context.run_migrations()
        return

    engine = create_engine(
        Settings().sqlalchemy_url, poolclass=pool.NullPool, hide_parameters=True
    )
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=Base.metadata)
        with context.begin_transaction():
            context.run_migrations()


run_migrations()
