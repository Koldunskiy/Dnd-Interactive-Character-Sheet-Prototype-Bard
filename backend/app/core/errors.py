import re
from typing import Any

from fastapi import Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException


class AppError(Exception):
    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or {}
        self.headers = headers


def valid_request_id(value: str | None) -> str:
    if value and re.fullmatch(r"[A-Za-z0-9._:-]{1,64}", value):
        return value
    return ""


def error_response(
    request: Request,
    status_code: int,
    code: str,
    message: str,
    details: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
) -> JSONResponse:
    request_id = getattr(request.state, "request_id", "") or ""
    payload = {
        "error": {
            "code": code,
            "message": message,
            "request_id": request_id,
            "details": details or {},
        }
    }
    response_headers = dict(headers or {})
    if request_id:
        response_headers["X-Request-ID"] = request_id
    return JSONResponse(status_code=status_code, content=payload, headers=response_headers)


async def app_error_handler(request: Request, exc: Exception) -> JSONResponse:
    error = (
        exc
        if isinstance(exc, AppError)
        else AppError(500, "internal_error", "Internal server error")
    )
    return error_response(
        request,
        error.status_code,
        error.code,
        error.message,
        error.details,
        error.headers,
    )


async def validation_handler(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, RequestValidationError):
        return error_response(request, 422, "validation_error", "Request validation failed")
    errors: list[dict[str, Any]] = []
    for item in exc.errors():
        location = item.get("loc", ())
        if location and location[0] == "body":
            location = location[1:]
        errors.append(
            {
                "location": list(location),
                "message": item.get("msg", "Invalid value"),
                "type": item.get("type", "validation"),
            }
        )
    return error_response(
        request,
        422,
        "validation_error",
        "Request validation failed",
        {"errors": errors},
    )


async def http_error_handler(request: Request, exc: Exception) -> JSONResponse:
    if not isinstance(exc, StarletteHTTPException):
        return error_response(request, 500, "internal_error", "Internal server error")
    if exc.status_code == 404:
        code, message = "not_found", "Resource not found"
    elif exc.status_code == 405:
        code, message = "method_not_allowed", "Method not allowed"
    elif exc.status_code == 403:
        code, message = "forbidden", "Forbidden"
    else:
        code, message = "http_error", str(exc.detail)
    return error_response(request, exc.status_code, code, message)
