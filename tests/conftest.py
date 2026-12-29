"""Shared pytest helpers: snapshot factory and engine assertions."""

from __future__ import annotations

import math
from dataclasses import fields, is_dataclass
from typing import Any

from pydantic import BaseModel

from app.engine import (
    EngineOptions,
    LegSnapshot,
    PlatformObservation,
    Snapshot,
    StationParams,
    is_finite_num,
    ist_to_epoch,
)
from app.fixtures import fixtures_dir, load_platform_fixture
from app.fixtures import station_params as _station_params

FIXTURES_DIR = fixtures_dir()

#: 2026-12-20 10:00:00 IST
T0 = ist_to_epoch(2026, 12, 20, 10, 0, 0)

_UNSET = object()


def platform_fixture_data() -> dict[str, Any]:
    return load_platform_fixture()


def fixture_stations() -> list[StationParams]:
    from app.fixtures import platform_fixture_stations

    return platform_fixture_stations()


def station_by_code(code: str) -> StationParams | None:
    return _station_params(code)


def make_snapshot(
    *,
    now: float | None = None,
    sched_arr: float | None = None,
    delay_min: Any = _UNSET,
    arr_est: Any = _UNSET,
    sched_dep: float | None = None,
    dep_delay_min: float | None = None,
    dep_est: Any = _UNSET,
    observed_age_sec: Any = _UNSET,
    sigma_arr_sec: float | None = None,
    sigma_dep_sec: float | None = None,
    leg1_platform: Any = _UNSET,
    leg2_platform: Any = _UNSET,
    station: Any = _UNSET,
    station_code: str | None = "NDLS",
    fog: Any = None,
    next_services: Any = None,
    leg1_type: Any = _UNSET,
    leg2_type: Any = _UNSET,
    evidence_seq: float | None = 1,
    label: str = "SIMULATED",
    stale_after_sec: float | None = 600,
    leg1_status: str | None = None,
    leg2_status: str | None = None,
    leg2_train_no: str = "10002",
) -> Snapshot:
    """Snapshot factory for unit tests.

    Defaults: 10:00 IST, leg1 arrives now, leg2 departs in 30 min, NDLS,
    PF 1 -> PF 3, observation 30 s old, evidence seq 1.
    """
    now_value = T0 if now is None else now
    sched_arr_value = now_value if sched_arr is None else sched_arr
    delay_value = 0 if delay_min is _UNSET else delay_min
    sched_dep_value = now_value + 1800 if sched_dep is None else sched_dep
    if station is not _UNSET:
        station_value = station
    elif station_code is None:
        station_value = None
    else:
        station_value = station_by_code(station_code)
    age_sec = 30 if observed_age_sec is _UNSET else observed_age_sec

    leg1 = LegSnapshot(
        train_no="10001",
        sched_arr=sched_arr_value,
        delay_min=delay_value,
        platform=PlatformObservation(platform=1)
        if leg1_platform is _UNSET
        else leg1_platform,
        observed_at=None if age_sec is None else now_value - age_sec,
        sigma_arr_sec=sigma_arr_sec,
        status=leg1_status,
        source="test-leg1",
    )
    if arr_est is not _UNSET:
        leg1.exp_arr = arr_est
    if leg1_type is not _UNSET:
        leg1.type = leg1_type

    leg2 = LegSnapshot(
        train_no=leg2_train_no,
        sched_dep=sched_dep_value,
        dep_delay_min=dep_delay_min,
        platform=PlatformObservation(platform=3)
        if leg2_platform is _UNSET
        else leg2_platform,
        sigma_dep_sec=sigma_dep_sec,
        status=leg2_status,
        source="test-leg2",
    )
    if dep_est is not _UNSET:
        leg2.exp_dep = dep_est
    if leg2_type is not _UNSET:
        leg2.type = leg2_type

    return Snapshot(
        v=1,
        label=label,  # type: ignore[arg-type]
        evidence_seq=evidence_seq,
        observed_at=leg1.observed_at if is_finite_num(leg1.observed_at) else None,
        leg1=leg1,
        leg2=leg2,
        station=station_value,
        fog=fog,
        next_services=next_services if next_services is not None else [],
        options=EngineOptions(
            stale_after_sec=600 if stale_after_sec is None else stale_after_sec
        ),
    )


def observed_leg2_platform(
    platform: PlatformObservation | dict[str, Any] | None,
) -> int | float | None:
    """Observed (non-tentative) leg-2 platform for explain number checks."""
    if platform is None:
        return None
    if isinstance(platform, dict):
        if platform.get("tentative") is True:
            return None
        value = platform.get("platform")
    else:
        if platform.tentative is True:
            return None
        value = platform.platform
    return value if is_finite_num(value) and value > 0 else None


def non_finite_paths(value: Any, path: str = "$") -> list[str]:
    """Recursively find any non-finite number in a Pydantic model / dataclass / JSON-like value."""
    if isinstance(value, BaseModel):
        return non_finite_paths(value.model_dump(by_alias=True), path)
    if is_dataclass(value) and not isinstance(value, type):
        return non_finite_paths(
            {field.name: getattr(value, field.name) for field in fields(value)}, path
        )
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return []
    if isinstance(value, (int, float)):
        return [] if math.isfinite(value) else [path]
    if isinstance(value, (list, tuple)):
        out: list[str] = []
        for index, item in enumerate(value):
            out.extend(non_finite_paths(item, f"{path}[{index}]"))
        return out
    if isinstance(value, dict):
        out = []
        for key, item in value.items():
            out.extend(non_finite_paths(item, f"{path}.{key}"))
        return out
    return []


__all__ = [
    "FIXTURES_DIR",
    "T0",
    "fixture_stations",
    "make_snapshot",
    "non_finite_paths",
    "observed_leg2_platform",
    "platform_fixture_data",
    "station_by_code",
]
