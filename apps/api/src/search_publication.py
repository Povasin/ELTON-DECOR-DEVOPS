import re
from collections.abc import Iterable
from datetime import datetime
from hashlib import sha256
from html.parser import HTMLParser
from itertools import chain
from urllib.parse import quote, urlsplit
from xml.etree import ElementTree as ET

from .models import Product
from .schemas import is_https_media_url, upload_filename
from .settings import Settings

BRAND = "ELTON & DECOR"
COMPANY = "Общество с ограниченной ответственностью «ЭЛЬТОН»"
SITEMAP_NAMESPACE = "http://www.sitemaps.org/schemas/sitemap/0.9"
CATEGORY_LABELS = {
    "vases": "Вазы",
    "flowers": "Цветы",
    "arrangements": "Композиции",
    "art": "Картины",
}
PUBLIC_PAGE_PATHS = (
    "/",
    "/catalog",
    *(f"/catalog?category={code}" for code in CATEGORY_LABELS),
    "/about",
    "/buyers",
    "/buyers/delivery",
    "/buyers/payment",
    "/buyers/returns",
    "/buyers/faq",
    "/buyers/contacts",
    "/offer",
    "/privacy",
    "/agreement",
)
INVALID_XML = re.compile(
    r"[^\x09\x0A\x0D\x20-\uD7FF\uE000-\uFFFD\U00010000-\U0010FFFF]"
)
PROMOTIONAL_DESCRIPTION = re.compile(
    r"\b(?:скидк\w*|распродаж\w*|деш[её]в\w*|подар\w*|бесплат\w*|акци\w*|"
    r"специальн\w* цен\w*|новинк\w*|new|аналог\w*|заказ\w*|хит\w*)\b|"
    r"https?://|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|"
    r"(?<!\w)(?:\+7|8)[ -]?\(?\d{3}\)?[ -]?\d{3}[ -]?\d{2}[ -]?\d{2}\b",
    re.IGNORECASE,
)


class DescriptionText(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.hidden = False

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in {"script", "style"}:
            self.hidden = True
        elif tag in {"p", "br", "div", "li", "ul", "ol", "h1", "h2", "h3"}:
            self.parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        if tag in {"script", "style"}:
            self.hidden = False
        elif tag in {"p", "div", "li", "ul", "ol", "h1", "h2", "h3"}:
            self.parts.append(" ")

    def handle_data(self, data: str) -> None:
        if not self.hidden:
            self.parts.append(data)


def clean_text(value: str) -> str:
    return " ".join(INVALID_XML.sub("", value).split())


def description_text(value: str) -> str:
    parser = DescriptionText()
    parser.feed(value)
    parser.close()
    return clean_text("".join(parser.parts))


def product_stock(product: Product, stale_before: datetime) -> int | None:
    checked_at = product.stock_checked_at
    return product.stock_fbo if checked_at and checked_at >= stale_before else None


def product_path(offer_id: str) -> str:
    # Match encodeURIComponent and the storefront's query fallback for dot segments.
    segment = quote(offer_id, safe="-_.!~*'()")
    if offer_id in {".", ".."}:
        return f"/product?offer_id={segment}"
    return f"/product/{segment}"


def product_category(product: Product) -> str:
    category = clean_text(product.category).casefold()
    for code, label in CATEGORY_LABELS.items():
        if category in {code, label.casefold()}:
            return code
    if category:
        return ""

    # Older published cards can have an empty category but a clear product type.
    title = clean_text(product.title).casefold()
    if title.startswith("ваза "):
        return "vases"
    if title.startswith(("картина ", "модульная картина ")):
        return "art"
    if title.startswith("композиция "):
        return "arrangements"
    if title.startswith("искусственные цветы"):
        introduction = description_text(product.description)[:240].casefold()
        if (
            "горшке" in title
            or "композиция" in title
            or ("композици" in introduction and "горшк" in introduction)
        ):
            return "arrangements"
        return "flowers"
    if title.startswith("искусственные розы"):
        return "flowers"
    return ""


def product_picture(product: Product, settings: Settings) -> str:
    for image in (product.cover_image, *product.images):
        if not image:
            continue
        filename = upload_filename(image, "image")
        if filename and (settings.media_dir / filename).is_file():
            return settings.customer_origin.rstrip("/") + image
        if is_https_media_url(image) and urlsplit(image).port in {None, 80, 443, 8080}:
            return image
    return ""


def _limited(value: str, limit: int) -> str:
    if len(value) <= limit:
        return value
    return value[:limit].rsplit(" ", 1)[0].rstrip(",. ")


def _price(kopecks: int) -> str:
    rubles, remainder = divmod(kopecks, 100)
    return f"{rubles}.{remainder:02}" if remainder else str(rubles)


def yandex_feed(
    products: Iterable[Product],
    settings: Settings,
    now: datetime,
    stale_before: datetime,
    *,
    business: bool,
) -> bytes:
    origin = settings.customer_origin.rstrip("/")
    root = ET.Element("yml_catalog", date=now.isoformat(timespec="seconds"))
    shop = ET.SubElement(root, "shop")
    ET.SubElement(shop, "name").text = BRAND
    ET.SubElement(shop, "company").text = COMPANY
    ET.SubElement(shop, "url").text = f"{origin}/"
    currencies = ET.SubElement(shop, "currencies")
    ET.SubElement(currencies, "currency", id="RUB", rate="1")
    categories = ET.SubElement(shop, "categories")
    offers = ET.SubElement(shop, "offers")
    category_ids: dict[str, str] = {}

    for product in products:
        title = _limited(clean_text(product.title), 250 if business else 150)
        url = origin + product_path(product.offer_id)
        picture = product_picture(product, settings)
        if not title or not picture or len(url) > 512:
            continue

        category = (
            CATEGORY_LABELS.get(product_category(product))
            or clean_text(product.category)
            or "Декор"
        )
        category_id = category_ids.get(category)
        if category_id is None:
            # Keep identifiers stable as catalog categories appear or disappear.
            digest = sha256(category.encode()).hexdigest()
            category_id = str(int(digest[:14], 16) + 1)
            category_ids[category] = category_id
            ET.SubElement(categories, "category", id=category_id).text = category

        available = (
            "true"
            if (product_stock(product, stale_before) or 0) > 0
            else ("unknown" if business else "false")
        )
        offer = ET.SubElement(
            offers,
            "offer",
            id=sha256(product.offer_id.encode()).hexdigest(),
            available=available,
        )
        ET.SubElement(offer, "url").text = url
        price = product.price_kopecks
        ET.SubElement(offer, "price").text = _price(price)
        old_price = product.old_price_kopecks
        if not business and old_price and old_price % 100 == 0:
            discount = (old_price - price) * 100
            if old_price * 5 <= discount <= old_price * 75:
                ET.SubElement(offer, "oldprice").text = _price(old_price)
        ET.SubElement(offer, "currencyId").text = "RUB"
        ET.SubElement(offer, "categoryId").text = category_id
        ET.SubElement(offer, "picture").text = picture
        ET.SubElement(offer, "name").text = title
        ET.SubElement(offer, "vendor").text = BRAND

        description = description_text(product.description)
        sentences = re.split(r"(?<=[.!?])\s+", description)
        description = _limited(
            " ".join(
                sentence
                for sentence in sentences
                if not PROMOTIONAL_DESCRIPTION.search(sentence)
            ),
            3000,
        )
        if description:
            ET.SubElement(offer, "description").text = description

    return ET.tostring(root, encoding="UTF-8", xml_declaration=True)


def sitemap(offer_ids: Iterable[str], settings: Settings) -> bytes:
    origin = settings.customer_origin.rstrip("/")
    root = ET.Element("urlset", xmlns=SITEMAP_NAMESPACE)
    for path in chain(PUBLIC_PAGE_PATHS, map(product_path, offer_ids)):
        url = origin + path
        if len(url) < 2048:
            ET.SubElement(ET.SubElement(root, "url"), "loc").text = url
    return ET.tostring(root, encoding="UTF-8", xml_declaration=True)
