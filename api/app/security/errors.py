"""422 answers that are always safe to send (Phase 3).

FastAPI's default 422 echoes the user's input back. If that input holds NaN or Infinity
(allowed by Python's JSON reader), the answer itself cannot be written as JSON and the
user gets a 500 instead of a clear message. This handler sends only where the problem is
(loc), what it is (msg) and its type. It also stops echoing user data back.
"""
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


def add_validation_handler(app: FastAPI) -> None:
    @app.exception_handler(RequestValidationError)
    async def clean_422(request: Request, exc: RequestValidationError):
        detail = [
            {"loc": [str(p) for p in e.get("loc", ())], "msg": str(e.get("msg", "Invalid value")),
             "type": str(e.get("type", "value_error"))}
            for e in exc.errors()
        ]
        return JSONResponse({"detail": detail}, status_code=422)
