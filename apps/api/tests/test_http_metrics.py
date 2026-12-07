from fastapi import FastAPI
from fastapi.testclient import TestClient
from prometheus_client.parser import text_string_to_metric_families

from src.http_metrics import install_http_metrics
from src.main import create_app
from src.settings import Settings


def make_client() -> TestClient:
    app = FastAPI()

    @app.get("/products/{offer_id}")
    async def product(offer_id: str):
        return {"offer_id": offer_id}

    @app.get("/broken")
    async def broken():
        raise RuntimeError("Synthetic server error")

    install_http_metrics(app)
    return TestClient(app, raise_server_exceptions=False)


def metrics(client: TestClient) -> tuple[str, dict]:
    response = client.get("/metrics")
    assert response.status_code == 200
    samples = {
        (sample.name, frozenset(sample.labels.items())): sample.value
        for family in text_string_to_metric_families(response.text)
        for sample in family.samples
    }
    return response.text, samples


def series(name: str, *, method: str, route: str, status: int) -> tuple:
    return name, frozenset(
        {"method": method, "route": route, "status_code": str(status)}.items()
    )


def test_http_metrics_use_bounded_labels_and_exclude_scrapes():
    client = make_client()
    assert (
        client.get("/products/private-offer-one?tracking=private-value").status_code
        == 200
    )
    assert client.get("/products/private-offer-two").status_code == 200
    assert client.get("/unknown-private-path").status_code == 404
    assert client.request("CUSTOM-METHOD", "/another-private-path").status_code == 404

    metrics(client)
    exposition, samples = metrics(client)

    counter = "elton_http_requests_total"
    count = "elton_http_request_duration_seconds_count"
    duration_sum = "elton_http_request_duration_seconds_sum"
    product = {"method": "GET", "route": "/products/{offer_id}", "status": 200}
    unmatched = {"method": "GET", "route": "unmatched", "status": 404}
    unknown_method = {"method": "OTHER", "route": "unmatched", "status": 404}
    assert samples[series(counter, **product)] == samples[series(count, **product)] == 2
    assert samples[series(duration_sum, **product)] >= 0
    assert samples[series(counter, **unmatched)] == 1
    assert samples[series(counter, **unknown_method)] == 1
    assert {name_labels for name_labels in samples if name_labels[0] == counter} == {
        series(counter, **labels) for labels in (product, unmatched, unknown_method)
    }
    for private_value in (
        "private-offer-one",
        "private-offer-two",
        "private-value",
        "unknown-private-path",
        "another-private-path",
        "CUSTOM-METHOD",
    ):
        assert private_value not in exposition


def test_http_metrics_count_server_errors_once_and_isolate_app_instances():
    client = make_client()
    isolated_client = make_client()
    assert client.get("/broken").status_code == 500
    _, samples = metrics(client)
    _, isolated_samples = metrics(isolated_client)

    failed = {"method": "GET", "route": "/broken", "status": 500}
    counter = series("elton_http_requests_total", **failed)
    duration_count = series("elton_http_request_duration_seconds_count", **failed)
    assert samples[counter] == samples[duration_count] == 1
    assert counter not in isolated_samples
    assert duration_count not in isolated_samples


def test_api_serves_metrics_outside_the_openapi_contract():
    client = TestClient(create_app(Settings(_env_file=None)))
    assert "/metrics" not in client.get("/openapi.json").json()["paths"]
    response = client.get("/metrics")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    assert "# TYPE elton_http_requests_total counter" in response.text
