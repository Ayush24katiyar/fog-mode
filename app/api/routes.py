"""HTTP API routes (all under ``/api``)."""

from __future__ import annotations

import time
from typing import Annotated, Any

from fastapi import APIRouter, Body

from app import assess as assess_mod
from app import config
from app.adapters import railradar
from app.api.errors import ApiError
from app.engine import ENGINE_VERSION

router = APIRouter(prefix="/api")


@router.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "engineVersion": ENGINE_VERSION,
        "liveConfigured": bool(config.railradar_key()),
    }


@router.get("/meta")
def meta() -> dict[str, Any]:
    used, monthly_budget = railradar.monthly_usage()
    return {
        "ok": True,
        "engineVersion": ENGINE_VERSION,
        "liveConfigured": bool(config.railradar_key()),
        "monthlyBudget": monthly_budget,
        "used": used,
    }


OptionalBody = Annotated[Any, Body()]


@router.post("/assess")
def assess(payload: OptionalBody = None) -> dict[str, Any]:
    if payload is None:
        raise ApiError(
            422, "VALIDATION_ERROR", "Send a JSON object with a legs array.", field="body"
        )
    return assess_mod.assess(payload, time.time())


__all__ = ["router"]
