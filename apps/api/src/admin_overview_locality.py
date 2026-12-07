from typing import Any

UNKNOWN_CLUSTERS = {"", "-", "—", "не определен", "не указан", "неизвестно"}


def _cluster_name(value: object) -> str:
    return " ".join(value.split()) if isinstance(value, str) else ""


def cluster_key(value: object) -> str:
    return _cluster_name(value).casefold().replace("ё", "е")


def classify_posting_locality(record: dict[str, Any]) -> tuple[str, bool, int] | None:
    """Return the destination cluster, route locality and delivered units for FBO."""
    if record.get("status") != "delivered" or not isinstance(
        finance := record.get("financial_data"), dict
    ):
        return None
    origin = cluster_key(finance.get("cluster_from"))
    destination = _cluster_name(finance.get("cluster_to"))
    destination_key = cluster_key(destination)
    if origin in UNKNOWN_CLUSTERS or destination_key in UNKNOWN_CLUSTERS:
        return None

    products = record.get("products")
    if not isinstance(products, list) or not products:
        return None
    units = 0
    for product in products:
        quantity = product.get("quantity") if isinstance(product, dict) else None
        if type(quantity) is not int or quantity < 1:
            return None
        units += quantity
    return destination, origin == destination_key, units
