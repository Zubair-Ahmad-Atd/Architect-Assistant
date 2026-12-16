"""Small fixed-window rate limiter on Redis.

Works with Redis 5 for Windows (no EXPIRE NX). If Redis is down, requests are let through
and a warning is logged, so a stopped Redis never locks you out on your laptop.
"""
import hashlib
import logging

import redis
from anyio import to_thread
from fastapi import HTTPException, Request

from app.accounts.settings import get_settings

log = logging.getLogger("naqsha.ratelimit")
_client: redis.Redis | None = None


def _redis() -> redis.Redis:
    global _client
    if _client is None:
        _client = redis.Redis.from_url(get_settings().redis_url, socket_timeout=1, socket_connect_timeout=1)
    return _client


def client_ip(request: Request) -> str:
    # Direct connection only. When a proxy is added (Phase 16), read its trusted header here.
    return request.client.host if request.client else "unknown"


def key(*parts: str) -> str:
    """rl:<kind>:<hash>, so emails and IPs are not stored in clear in Redis."""
    kind, rest = parts[0], "|".join(parts[1:]).lower()
    return f"rl:{kind}:" + hashlib.sha256(rest.encode()).hexdigest()[:24]


def _counts(keys: list[str]) -> list[int]:
    return [int(v or 0) for v in _redis().mget(keys)]


def _hit(keys: list[str], window_s: int) -> None:
    r = _redis()
    for k in keys:
        if r.incr(k) == 1 or r.ttl(k) < 0:
            r.expire(k, window_s)


def _ttl(k: str) -> int:
    return max(int(_redis().ttl(k)), 1)


async def check(limits: list[tuple[str, int]]) -> None:
    """Raise 429 if any key has reached its limit."""
    try:
        counts = await to_thread.run_sync(_counts, [k for k, _ in limits])
        for (k, limit), n in zip(limits, counts):
            if n >= limit:
                retry = await to_thread.run_sync(_ttl, k)
                raise HTTPException(429, detail="Too many attempts. Try again in a minute.",
                                    headers={"Retry-After": str(retry)})
    except redis.RedisError as e:
        log.warning("rate limit skipped, Redis error: %s", e)


async def hit(keys: list[str], window_s: int) -> None:
    try:
        await to_thread.run_sync(_hit, keys, window_s)
    except redis.RedisError as e:
        log.warning("rate limit not counted, Redis error: %s", e)


async def register_limit(request: Request) -> None:
    """Dependency for the sign-up route: N sign-ups per IP per hour."""
    s = get_settings()
    k = key("register", client_ip(request))
    await check([(k, s.register_limit_ip)])
    await hit([k], 3600)
