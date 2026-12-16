"""Security headers on every response, and a same-origin guard for write requests."""
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

DOCS = ("/docs", "/redoc", "/openapi.json")
UNSAFE = {"POST", "PUT", "PATCH", "DELETE"}

BASE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-site",
}
# The API only returns JSON, so it may load nothing. /docs needs its scripts, so it is skipped.
API_CSP = "default-src 'none'; frame-ancestors 'none'"


def add_security_headers(app: FastAPI, allowed_origins: list[str]) -> None:
    allowed = set(allowed_origins)

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        origin = request.headers.get("origin")
        if request.method in UNSAFE and origin and origin.rstrip("/") not in allowed:
            # A browser on another website tried to change data. Requests without Origin
            # (curl, tests, server-to-server) are allowed; the cookie still has to be valid.
            response = JSONResponse({"detail": "Origin not allowed"}, status_code=403)
        else:
            response = await call_next(request)

        for k, v in BASE_HEADERS.items():
            response.headers.setdefault(k, v)
        if not request.url.path.startswith(DOCS):
            response.headers.setdefault("Content-Security-Policy", API_CSP)
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        if request.url.scheme == "https":
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
        return response
