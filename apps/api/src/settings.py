from pathlib import Path

from pydantic import AliasChoices, Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import URL

PROJECT_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
        validate_by_name=True,
    )

    database_url: str | None = None
    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5432
    postgres_db: str = "elton_decor"
    postgres_user: str = "postgres"
    postgres_password: SecretStr = SecretStr("")

    admin_origin: str = "https://admin.elton-decor.ru"
    admin_alert_sender: str = ""
    admin_alert_relay: str = "skvmrelay.netangels.ru"
    admin_alert_port: int = Field(default=25, ge=1, le=65535)
    customer_origin: str = "https://elton-decor.ru"
    customer_auth_secret: SecretStr = SecretStr("")
    customer_trust_proxy: bool = False
    customer_allow_insecure_localhost: bool = False
    customer_email_relay: str = "skvmrelay.netangels.ru"
    customer_email_port: int = Field(default=25, ge=1, le=65535)
    customer_email_starttls: bool = False
    customer_email_password: SecretStr = SecretStr("")
    customer_email_password_file: Path | None = None
    customer_yandex_client_id: str = ""
    customer_yandex_client_secret: SecretStr = SecretStr("")
    customer_vk_client_id: str = ""
    customer_smspilot_api_key: SecretStr = SecretStr("")
    customer_smspilot_sender: str = ""
    customer_sms_daily_limit: int = Field(default=20, ge=1, le=10000)
    ozon_client_id: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices("OZON_CLIENT_ID", "CLIENT_ID"),
    )
    ozon_api_key: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices("OZON_API_KEY", "SELLER_API_KEY"),
    )
    ozon_delivery_oauth_client_id: str = ""
    ozon_delivery_oauth_client_secret: SecretStr = SecretStr("")
    ozon_delivery_oauth_redirect_uri: str = ""
    ozon_delivery_oauth_encryption_key: SecretStr = SecretStr("")
    ozon_performance_client_id: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices(
            "OZON_PERFORMANCE_CLIENT_ID", "PERFORMANCE_API_CLIENT_ID"
        ),
    )
    ozon_performance_client_secret: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices(
            "OZON_PERFORMANCE_CLIENT_SECRET",
            "PERFORMANCE_API_CLIENT_SECRET",
            "PERFOMANCE_API_CLIENT_SECRET",
        ),
    )

    media_dir: Path = PROJECT_ROOT / "data" / "local" / "media"
    stock_refresh_seconds: int = Field(default=900, ge=0)
    stock_max_age_seconds: int = Field(default=3600, gt=0)

    @property
    def sqlalchemy_url(self) -> str | URL:
        if self.database_url:
            return self.database_url
        return URL.create(
            "postgresql+psycopg",
            username=self.postgres_user,
            password=self.postgres_password.get_secret_value(),
            host=self.postgres_host,
            port=self.postgres_port,
            database=self.postgres_db,
        )
