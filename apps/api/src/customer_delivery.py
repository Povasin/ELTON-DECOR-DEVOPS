import logging
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid

import httpx2

from .settings import Settings

EMAIL_SENDER = "login@elton-decor.ru"
NETANGELS_RELAY = "skvmrelay.netangels.ru"
NETANGELS_SMTP = "mail.netangels.ru"
SMSPILOT_URL = "https://smspilot.ru/api2.php"
CODE_LIFETIME_MINUTES = 5
logger = logging.getLogger(__name__)


class CodeDeliveryUnavailable(Exception):
    pass


def send_email_code(settings: Settings, email: str, code: str) -> None:
    message = EmailMessage()
    message["From"] = formataddr(("ELTON & DECOR", EMAIL_SENDER))
    message["To"] = email
    message["Subject"] = "Код подтверждения ELTON & DECOR"
    message["Date"] = formatdate(usegmt=True)
    message["Message-ID"] = make_msgid(domain=EMAIL_SENDER.partition("@")[2])
    message.set_content(
        f"Ваш код: {code}\n\n"
        f"Код действует {CODE_LIFETIME_MINUTES} минут. Если вы его не запрашивали, пропустите это письмо."
    )
    _send_email(settings, message)


def _send_email(settings: Settings, message: EmailMessage) -> None:
    relay = settings.customer_email_relay
    password = settings.customer_email_password.get_secret_value()
    password_file = settings.customer_email_password_file
    authenticate = relay == NETANGELS_SMTP
    if not relay or (not settings.customer_email_starttls and relay != NETANGELS_RELAY):
        raise CodeDeliveryUnavailable
    if not authenticate and (password or password_file):
        raise CodeDeliveryUnavailable
    phase = "configuration"
    try:
        if password_file:
            password = password_file.read_text(encoding="utf-8").rstrip("\r\n")
        if authenticate and not password:
            raise CodeDeliveryUnavailable
        phase = "connection"
        timeout = 15 if authenticate else 6
        with smtplib.SMTP(relay, settings.customer_email_port, timeout=timeout) as client:
            if settings.customer_email_starttls:
                phase = "starttls"
                client.starttls(context=ssl.create_default_context())
            if authenticate:
                phase = "authentication"
                client.login(EMAIL_SENDER, password)
            phase = "submission"
            client.send_message(message)
            phase = "disconnect"
    except (OSError, smtplib.SMTPException, ValueError) as error:
        if phase == "disconnect" and isinstance(error, smtplib.SMTPServerDisconnected):
            return  # The server already acknowledged the message after DATA.
        logger.warning("Customer SMTP failed during %s (%s)", phase, type(error).__name__)
        raise CodeDeliveryUnavailable from None


def send_phone_code(settings: Settings, phone: str, code: str) -> None:
    api_key = settings.customer_smspilot_api_key.get_secret_value()
    if not api_key:
        raise CodeDeliveryUnavailable
    recipient = phone.removeprefix("+")
    payload = {
        "apikey": api_key,
        "ttl": CODE_LIFETIME_MINUTES,
        "send": [{"to": recipient, "text": f"Код подтверждения: {code}"}],
    }
    if settings.customer_smspilot_sender:
        payload["from"] = settings.customer_smspilot_sender
    try:
        with httpx2.Client(
            timeout=6, follow_redirects=False, trust_env=False
        ) as client:
            response = client.post(SMSPILOT_URL, json=payload)
            response.raise_for_status()
            result = response.json()
    except (httpx2.HTTPError, ValueError):
        raise CodeDeliveryUnavailable from None
    deliveries = (
        result.get("send")
        if isinstance(result, dict) and not result.get("error")
        else None
    )
    if not isinstance(deliveries, list) or len(deliveries) != 1:
        raise CodeDeliveryUnavailable
    delivery = deliveries[0]
    if not isinstance(delivery, dict):
        raise CodeDeliveryUnavailable
    message_id = str(delivery.get("server_id", ""))
    if (
        str(delivery.get("to")) != recipient
        or str(delivery.get("status")) not in {"0", "1", "2"}
        or str(delivery.get("error", 0)) != "0"
        or not message_id.isascii()
        or not message_id.isdecimal()
        or not message_id.strip("0")
    ):
        raise CodeDeliveryUnavailable
