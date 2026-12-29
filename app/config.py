"""Environment configuration read at call time.

Tests and deploy targets change ``os.environ`` between calls, so every helper
reads the environment fresh instead of caching values at import time.
"""

from __future__ import annotations

import os


def _clean(value: str | None) -> str:
    return value.strip() if isinstance(value, str) else ""


def _int_env(name: str, default: int, *, minimum: int = 0) -> int:
    raw = _clean(os.environ.get(name))
    try:
        value = int(raw) if raw else default
    except ValueError:
        return default
    return max(minimum, value)


def _float_env(name: str, default: float, *, minimum: float = 0.0) -> float:
    raw = _clean(os.environ.get(name))
    try:
        value = float(raw) if raw else default
    except ValueError:
        return default
    return max(minimum, value)


def allowed_origins() -> list[str]:
    """Comma-separated ``ALLOWED_ORIGINS``; default ``["*"]``."""
    raw = _clean(os.environ.get("ALLOWED_ORIGINS"))
    if not raw:
        return ["*"]
    origins = [part.strip() for part in raw.split(",") if part.strip()]
    return origins or ["*"]


def eval_lookahead_min() -> int:
    """``EVAL_LOOKAHEAD_MIN`` (minutes before departure to start evaluating), default 180."""
    raw = _clean(os.environ.get("EVAL_LOOKAHEAD_MIN"))
    try:
        value = int(float(raw)) if raw else 180
    except ValueError:
        return 180
    return min(720, max(15, value))


def railradar_key() -> str:
    return _clean(os.environ.get("RAILRADAR_KEY"))


def railradar_monthly_budget() -> int:
    return _int_env("RAILRADAR_MONTHLY_BUDGET", 450)


def railradar_per_minute_budget() -> int:
    return _int_env("RAILRADAR_PER_MINUTE_BUDGET", 25)


def railradar_cache_ttl_sec() -> float:
    return _float_env("RAILRADAR_CACHE_TTL_SEC", 240.0)


def railradar_schedule_ttl_sec() -> float:
    return _float_env("RAILRADAR_SCHEDULE_TTL_SEC", 86400.0)


def assess_ttl_sec() -> int:
    return _int_env("ASSESS_TTL_SEC", 180)


__all__ = [
    "allowed_origins",
    "assess_ttl_sec",
    "eval_lookahead_min",
    "railradar_cache_ttl_sec",
    "railradar_key",
    "railradar_monthly_budget",
    "railradar_per_minute_budget",
    "railradar_schedule_ttl_sec",
]
