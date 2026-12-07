import re
from typing import Literal

from fastapi import Response

from .settings import Settings

OAuthProvider = Literal["yandex", "vk"]
OAUTH_COOKIE = "elton-customer-oauth"


def enabled_providers(settings: Settings) -> list[OAuthProvider]:
    if len(settings.customer_auth_secret.get_secret_value().encode()) < 32:
        return []
    providers: list[OAuthProvider] = []
    if (
        settings.customer_yandex_client_id
        and settings.customer_yandex_client_secret.get_secret_value()
    ):
        providers.append("yandex")
    if re.fullmatch(r"[0-9]+", settings.customer_vk_client_id):
        providers.append("vk")
    return providers


def oauth_cookie_name(secure: bool) -> str:
    return "__Host-" + OAUTH_COOKIE if secure else OAUTH_COOKIE


def clear_oauth_cookie(response: Response, secure: bool) -> None:
    response.delete_cookie(
        oauth_cookie_name(secure),
        secure=secure,
        httponly=True,
        samesite="lax",
        path="/",
    )
