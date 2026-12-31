from typing import Annotated

from fastapi import APIRouter, Depends, Header, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.rate_limit import RateWindow, enforce_rate_limits
from app.core.usernames import normalize_username
from app.db.session import get_session
from app.schemas.auth import (
    LoginRequest,
    RefreshRequest,
    RegisterRequest,
    RegisterResponse,
    TokenResponse,
)
from app.services.auth import (
    authenticate_user,
    register_user,
    revoke_refresh_token,
    rotate_refresh_token,
)

router = APIRouter(prefix="/auth", tags=["auth"])
_session_dep = Depends(get_session)
_settings_dep = Depends(get_settings)


def _client(value: str | None) -> str:
    client = (value or "web").lower()
    if client not in {"web", "mobile"}:
        raise AppError(422, "validation_error", "Invalid X-Client header")
    return client


async def _enforce_auth_limits(
    request: Request, endpoint: str, login: str, settings: Settings
) -> None:
    ip = request.client.host if request.client else "unknown"
    await enforce_rate_limits(
        [
            RateWindow(f"{endpoint}:ip", ip, settings.auth_rate_limit_per_ip_per_minute),
            RateWindow(
                f"{endpoint}:pair",
                f"{ip}|{normalize_username(login)}",
                settings.auth_rate_limit_per_minute,
            ),
        ],
        settings,
    )


def _set_refresh_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        "__Host-refresh",
        token,
        httponly=True,
        secure=True,
        samesite="strict",
        path="/",
    )


def _clear_refresh_cookie(response: Response) -> None:
    response.delete_cookie(
        "__Host-refresh",
        httponly=True,
        secure=True,
        samesite="strict",
        path="/",
    )
    response.headers["Set-Cookie"] = (
        "__Host-refresh=; "
        "Max-Age=0; "
        "expires=Thu, 01 Jan 1970 00:00:00 GMT; "
        "HttpOnly; Secure; SameSite=Strict; Path=/"
    )


@router.post("/register", status_code=201, response_model=RegisterResponse)
async def register(
    request: Request,
    payload: RegisterRequest,
    session: AsyncSession = _session_dep,
    settings: Settings = _settings_dep,
) -> RegisterResponse:
    await _enforce_auth_limits(request, "register", payload.username, settings)
    user = await register_user(session, payload.username, payload.password)
    return RegisterResponse(id=user.id, username=user.username)


@router.post("/login", response_model=TokenResponse, response_model_exclude_none=True)
async def login(
    request: Request,
    payload: LoginRequest,
    response: Response,
    x_client: Annotated[str | None, Header(alias="X-Client")] = None,
    session: AsyncSession = _session_dep,
    settings: Settings = _settings_dep,
) -> TokenResponse:
    client = _client(x_client)
    await _enforce_auth_limits(request, "login", payload.username, settings)
    user, access_token, expires_in, refresh_token, _ = await authenticate_user(
        session,
        payload.username,
        payload.password,
        settings,
    )
    del user
    if client == "web":
        _set_refresh_cookie(response, refresh_token or "")
        return TokenResponse(access_token=access_token, expires_in=expires_in)
    return TokenResponse(
        access_token=access_token,
        expires_in=expires_in,
        refresh_token=refresh_token,
    )


@router.post("/refresh", response_model=TokenResponse, response_model_exclude_none=True)
async def refresh(
    request: Request,
    response: Response,
    payload: RefreshRequest | None = None,
    x_client: Annotated[str | None, Header(alias="X-Client")] = None,
    session: AsyncSession = _session_dep,
    settings: Settings = _settings_dep,
) -> TokenResponse:
    if x_client is None:
        raise AppError(403, "forbidden", "A trusted web client header is required")
    client = _client(x_client)
    origin = request.headers.get("Origin")
    if client == "web" and origin is not None:
        if origin not in settings.cors_origins:
            raise AppError(403, "forbidden", "Untrusted origin")

    if client == "web":
        raw_token = request.cookies.get("__Host-refresh")
        if not raw_token:
            raise AppError(401, "unauthorized", "Refresh token is missing")
    else:
        raw_token = payload.refresh_token if payload is not None else None
        if not raw_token:
            raise AppError(401, "unauthorized", "Refresh token is missing")

    _, access_token, expires_in, new_refresh_token = await rotate_refresh_token(
        session,
        raw_token,
        settings,
    )
    if client == "web":
        _set_refresh_cookie(response, new_refresh_token)
        return TokenResponse(
            access_token=access_token,
            expires_in=expires_in,
        )
    return TokenResponse(
        access_token=access_token,
        expires_in=expires_in,
        refresh_token=new_refresh_token,
    )


@router.post("/logout", status_code=204)
async def logout(
    request: Request,
    payload: RefreshRequest | None = None,
    x_client: Annotated[str | None, Header(alias="X-Client")] = None,
    session: AsyncSession = _session_dep,
) -> Response:
    client = _client(x_client or "web")
    if client == "web":
        raw_token = request.cookies.get("__Host-refresh")
    else:
        raw_token = payload.refresh_token if payload is not None else None
    if raw_token:
        await revoke_refresh_token(session, raw_token)
    response = Response(status_code=204)
    _clear_refresh_cookie(response)
    return response
