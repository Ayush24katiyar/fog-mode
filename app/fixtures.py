"""Fixture loading for Fog Mode.

Paths resolve from this file's location (``<repo>/fixtures``), never from the
current working directory, so API processes and tests behave the same wherever
they are launched. Set ``FOG_MODE_FIXTURES_DIR`` to point at another fixtures
directory (e.g. a test temp dir).

This module only depends on the standard library at import time and is safe to
import without FastAPI. The typed station helpers import engine types lazily.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .engine.types import StationParams

ENV_FIXTURES_DIR = "FOG_MODE_FIXTURES_DIR"
REPO_ROOT = Path(__file__).resolve().parents[1]


def fixtures_dir() -> Path:
    """Resolve the fixtures directory (env override -> ``<repo>/fixtures``)."""
    override = os.environ.get(ENV_FIXTURES_DIR)
    if override:
        return Path(override).expanduser().resolve()
    return REPO_ROOT / "fixtures"


# Import-time convenience constant (the functions above honour runtime env changes).
FIXTURES_DIR = fixtures_dir()


def _read_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as handle:
        return json.load(handle)


def load_platform_fixture() -> dict[str, Any]:
    """Station platform-change fixture (15 stations + 6 alternates)."""
    return _read_json(fixtures_dir() / "platform-change.json")


def load_fog_prior() -> dict[str, Any]:
    """Fog prior fixture (airport x month x hour-band, constants)."""
    return _read_json(fixtures_dir() / "fog-prior.json")


def load_delay_prior() -> dict[str, Any]:
    """Winter delay prior fixture (category x season quantiles)."""
    return _read_json(fixtures_dir() / "winter-delay-prior.json")


def station_records() -> list[dict[str, Any]]:
    """Raw station records (measured stations first, then alternates)."""
    fixture = load_platform_fixture()
    return [*fixture.get("stations", []), *fixture.get("alternates", [])]


def station_by_code(code: str) -> dict[str, Any] | None:
    """Raw platform fixture record for a station code (case-insensitive)."""
    upper = code.upper()
    for record in station_records():
        if str(record.get("code", "")).upper() == upper:
            return record
    return None


def station_params(code: str) -> StationParams | None:
    """Typed ``StationParams`` for a station code, or None when not in the fixture."""
    from .engine.types import StationParams

    record = station_by_code(code)
    return StationParams.model_validate(record) if record is not None else None


def platform_fixture_stations() -> list[StationParams]:
    """All stations + alternates as typed ``StationParams`` models."""
    from .engine.types import StationParams

    return [StationParams.model_validate(record) for record in station_records()]


__all__ = [
    "ENV_FIXTURES_DIR",
    "FIXTURES_DIR",
    "REPO_ROOT",
    "fixtures_dir",
    "load_delay_prior",
    "load_fog_prior",
    "load_platform_fixture",
    "platform_fixture_stations",
    "station_by_code",
    "station_params",
    "station_records",
]
