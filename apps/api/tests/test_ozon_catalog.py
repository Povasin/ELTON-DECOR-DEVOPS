import httpx2

from src.ozon import OzonClient, ProductReference
from src.settings import Settings


def test_seller_adapter_uses_only_read_methods_and_excludes_reserved_and_fbs(
    monkeypatch,
):
    origin = "https://api-seller.ozon.ru"
    offer_id = "vase-qa-103"
    sku = "731234501"
    photo = "https://cdn.example.test/vase.png"
    canned = iter(
        [
            (
                "/v3/product/info/list",
                {"sku": [sku]},
                {
                    "items": [
                        {
                            "offer_id": "unrelated",
                            "name": "Другой товар",
                            "sources": [{"sku": 99}],
                        },
                        {
                            "offer_id": offer_id,
                            "name": "Ваза",
                            "sources": [{"sku": int(sku)}],
                            "primary_image": [photo],
                            "images": [photo],
                        },
                    ]
                },
            ),
            (
                "/v1/product/info/description",
                {"offer_id": offer_id},
                {"result": {"offer_id": offer_id, "description": "Керамика"}},
            ),
            (
                "/v4/product/info/stocks",
                {
                    "filter": {"offer_id": [offer_id], "visibility": "ALL"},
                    "limit": 100,
                    "cursor": "",
                },
                {
                    "items": [
                        {
                            "offer_id": offer_id,
                            "stocks": [
                                {"type": "fbo", "present": 9, "reserved": 4},
                                {"type": "fbs", "present": 80, "reserved": 0},
                            ],
                        }
                    ],
                },
            ),
        ]
    )
    requested = []
    transports = []

    def fixture_post(transport, url, *, json, headers, timeout):
        path, expected_request, answer = next(canned)
        assert url == origin + path
        assert json == expected_request
        assert headers == {"Client-Id": "test-client", "Api-Key": "test-key"}
        assert timeout > 0
        assert transport.follow_redirects is False
        assert transport.trust_env is False
        transports.append(transport)
        requested.append(path)
        return httpx2.Response(200, json=answer, request=httpx2.Request("POST", url))

    monkeypatch.setattr("src.ozon.httpx2.Client.post", fixture_post)
    client = OzonClient(
        Settings(_env_file=None, ozon_client_id="test-client", ozon_api_key="test-key")
    )
    try:
        item = client.load_product_by_sku(sku)
    finally:
        client.close()
    assert item.offer_id == offer_id
    assert item.title == "Ваза"
    assert item.description == "Керамика"
    assert item.images == [photo]
    assert item.stock_fbo == 5
    assert len(requested) == 3
    assert all(transport is transports[0] for transport in transports)
    assert transports[0].is_closed


def test_seller_catalog_resolves_bulk_skus_and_safe_photo_fallback(monkeypatch):
    skus = ["101", "102", "103", "104"]
    primary = "https://cdn.example.test/primary.png"
    fallback = "https://cdn.example.test/secondary.png"
    unsafe = "http://cdn.example.test/insecure.png"

    def fixture_post(transport, url, *, json, headers, timeout):
        assert url == "https://api-seller.ozon.ru/v3/product/info/list"
        assert json == {"sku": skus}
        assert timeout == 5
        return httpx2.Response(
            200,
            request=httpx2.Request("POST", url),
            json={
                "items": [
                    {
                        "offer_id": "vase",
                        "sources": [{"sku": 101}],
                        "primary_image": [unsafe, primary],
                        "images": [fallback],
                    },
                    {
                        "offer_id": "painting",
                        "sku": 102,
                        "primary_image": [unsafe],
                        "images": [fallback],
                    },
                    {
                        "offer_id": "frame",
                        "sku": 103,
                        "images": [unsafe],
                    },
                ]
            },
        )

    monkeypatch.setattr("src.ozon.httpx2.Client.post", fixture_post)
    client = OzonClient(
        Settings(_env_file=None, ozon_client_id="test-client", ozon_api_key="test-key")
    )
    try:
        catalog = client.read_product_catalog(skus, timeout=5)
    finally:
        client.close()

    assert catalog == {
        "101": ProductReference(offer_id="vase", image_url=primary),
        "102": ProductReference(offer_id="painting", image_url=fallback),
        "103": ProductReference(offer_id="frame", image_url=None),
    }
