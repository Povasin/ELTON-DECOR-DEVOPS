from time import perf_counter

from fastapi import FastAPI, Response
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    CollectorRegistry,
    Counter,
    Histogram,
    ProcessCollector,
    generate_latest,
)
from starlette.types import ASGIApp, Message, Receive, Scope, Send

METRICS_PATH = "/metrics"
HTTP_METHODS = frozenset(
    {"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "CONNECT", "TRACE"}
)
HTTP_LABELS = ("method", "route", "status_code")


class HttpMetricsMiddleware:
    def __init__(self, app: ASGIApp, requests: Counter, duration: Histogram) -> None:
        self.app = app
        self.requests = requests
        self.duration = duration

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope["path"].removesuffix("/")
        if path in (METRICS_PATH, scope.get("root_path", "") + METRICS_PATH):
            await self.app(scope, receive, send)
            return

        started_at = perf_counter()
        finished_at: float | None = None
        status_code: int | None = None

        async def send_with_metrics(message: Message) -> None:
            nonlocal status_code, finished_at
            await send(message)
            if message["type"] == "http.response.start":
                status_code = message["status"]
            if message["type"] == "http.response.pathsend" or (
                message["type"] == "http.response.body"
                and not message.get("more_body", False)
            ):
                finished_at = perf_counter()

        try:
            await self.app(scope, receive, send_with_metrics)
        except Exception:
            if status_code is None:
                status_code = 500
            raise
        finally:
            if status_code is not None:
                route = getattr(scope.get("route"), "path_format", None) or "unmatched"
                method = scope["method"]
                labels = (
                    method if method in HTTP_METHODS else "OTHER",
                    route,
                    str(status_code) if 100 <= status_code <= 599 else "unknown",
                )
                self.requests.labels(*labels).inc()
                self.duration.labels(*labels).observe(
                    (finished_at or perf_counter()) - started_at
                )


def install_http_metrics(app: FastAPI) -> None:
    registry = CollectorRegistry()
    ProcessCollector(registry=registry)
    requests = Counter(
        "elton_http_requests_total",
        "HTTP requests handled by the store API.",
        HTTP_LABELS,
        registry=registry,
    )
    duration = Histogram(
        "elton_http_request_duration_seconds",
        "Time to send the API response in seconds.",
        HTTP_LABELS,
        registry=registry,
    )
    app.add_middleware(HttpMetricsMiddleware, requests=requests, duration=duration)

    @app.get(METRICS_PATH, include_in_schema=False)
    def metrics() -> Response:
        return Response(
            content=generate_latest(registry),
            headers={"Content-Type": CONTENT_TYPE_LATEST, "Cache-Control": "no-store"},
        )
