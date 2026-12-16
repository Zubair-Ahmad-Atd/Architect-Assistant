"""Auth routes.

POST /api/auth/register   {email, password}           -> 201 user
POST /api/auth/login      form: username, password    -> 204 + httpOnly cookie
                                                         (6th wrong try in a minute -> 429)
POST /api/auth/logout                                 -> 204, cookie cleared, token deleted
GET  /api/users/me                                    -> 200 user, or 401
"""
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.security import OAuth2PasswordRequestForm
from fastapi_users.authentication import Strategy

from app.accounts.settings import get_settings
from app.accounts.users import (
    UserCreate,
    UserManager,
    UserRead,
    auth_backend,
    current_active_user,
    fastapi_users,
    get_user_manager,
)
from app.security import ratelimit

router = APIRouter()

router.include_router(
    fastapi_users.get_register_router(UserRead, UserCreate),
    prefix="/api/auth",
    tags=["auth"],
    dependencies=[Depends(ratelimit.register_limit)],
)


@router.post("/api/auth/login", status_code=204, tags=["auth"])
async def login(
    request: Request,
    credentials: OAuth2PasswordRequestForm = Depends(),
    user_manager: UserManager = Depends(get_user_manager),
    strategy: Strategy = Depends(auth_backend.get_strategy),
) -> Response:
    s = get_settings()
    ip = ratelimit.client_ip(request)
    per_email = ratelimit.key("login", ip, credentials.username.strip())
    per_ip = ratelimit.key("login-ip", ip)
    # 5 wrong tries for one email (or 20 from one IP) in a minute: the next try gets 429,
    # even with the right password, until the minute is over.
    await ratelimit.check([(per_email, s.login_fail_limit), (per_ip, s.login_fail_limit_ip)])

    user = await user_manager.authenticate(credentials)
    if user is None or not user.is_active:
        await ratelimit.hit([per_email, per_ip], s.login_window_s)
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="LOGIN_BAD_CREDENTIALS")
    response = await auth_backend.login(strategy, user)
    await user_manager.on_after_login(user, request, response)
    return response


@router.post("/api/auth/logout", status_code=204, tags=["auth"])
async def logout(
    user_token=Depends(fastapi_users.authenticator.current_user_token(active=True)),
    strategy: Strategy = Depends(auth_backend.get_strategy),
) -> Response:
    user, token = user_token
    return await auth_backend.logout(strategy, user, token)


@router.get("/api/users/me", response_model=UserRead, tags=["users"])
async def me(user=Depends(current_active_user)):
    return user
