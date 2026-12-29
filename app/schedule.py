"""RailRadar schedule resolution and IST time math for the assess API.

Converts a requested boarding date at a station into the train's source
departure date using the stop's ``departureDay`` and computes scheduled epochs
for any stop with ``ist_epoch(source_date + (day - 1) days + HH:MM)``.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import date as date_cls
from datetime import timedelta
from typing import Any

from app.api.errors import ApiError
from app.engine import ist_to_epoch

DATE_RE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
TIME_RE = re.compile(r"^(\d{1,2}):(\d{2})(?::\d{2})?$")


def normalize_train_no(value: Any) -> str:
    if isinstance(value, bool) or value is None:
        return ""
    raw = str(value).strip()
    if raw.isdigit():
        return raw.zfill(5)
    return raw.upper()


def parse_date(value: Any) -> date_cls | None:
    if not isinstance(value, str):
        return None
    match = DATE_RE.match(value.strip())
    if not match:
        return None
    year, month, day = (int(part) for part in match.groups())
    try:
        return date_cls(year, month, day)
    except ValueError:
        return None


def parse_time(value: Any) -> tuple[int, int] | None:
    if not isinstance(value, str):
        return None
    match = TIME_RE.match(value.strip())
    if not match:
        return None
    hour, minute = int(match.group(1)), int(match.group(2))
    if hour > 23 or minute > 59:
        return None
    return hour, minute


def _stop_epoch(source_date: date_cls, day: int, clock: tuple[int, int]) -> float:
    offset = max(1, int(day)) - 1
    civil = source_date + timedelta(days=offset)
    return ist_to_epoch(civil.year, civil.month, civil.day, clock[0], clock[1])


def _platform(value: Any, tentative_flag: Any) -> tuple[int | float | None, bool]:
    tentative = bool(tentative_flag)
    if isinstance(value, bool) or value is None:
        return None, tentative
    if isinstance(value, str):
        text = value.strip()
        if text.endswith("*"):
            tentative = True
            text = text[:-1].strip()
        if not text:
            return None, tentative
        try:
            number = float(text)
        except ValueError:
            return None, tentative
    elif isinstance(value, (int, float)):
        number = float(value)
    else:
        return None, tentative
    if number <= 0:
        return None, tentative
    return (int(number) if number.is_integer() else number), tentative


def _find_stop(route: list[Mapping[str, Any]], code: str) -> tuple[int, Mapping[str, Any]] | None:
    wanted = code.strip().upper()
    for index, stop in enumerate(route):
        if isinstance(stop, Mapping) and str(stop.get("stationCode", "")).strip().upper() == wanted:
            return index, stop
    return None


@dataclass(slots=True)
class ResolvedLeg:
    train_no: str
    name: str | None
    from_station: str
    from_name: str | None
    to_station: str
    to_name: str | None
    date: str
    source_date: str
    sched_dep: float
    sched_arr: float
    from_platform: int | float | None
    from_platform_tentative: bool
    to_platform: int | float | None
    to_platform_tentative: bool


def resolve_leg(
    schedule: Mapping[str, Any],
    *,
    train_no: str,
    from_code: str,
    to_code: str,
    board_date: date_cls,
    from_field: str,
    to_field: str,
) -> ResolvedLeg:
    """Resolve one leg's scheduled departure/arrival epochs and station names."""
    route_raw = schedule.get("route")
    route = route_raw if isinstance(route_raw, list) else []
    from_code_up = from_code.strip().upper()
    to_code_up = to_code.strip().upper()

    from_found = _find_stop(route, from_code_up)
    if from_found is None or from_found[1].get("isHalt") is False:
        raise ApiError(
            422,
            "STATION_NOT_ON_ROUTE",
            f"Train {train_no} does not halt at {from_code_up}.",
            field=from_field,
        )
    from_index, from_stop = from_found
    from_clock = parse_time(from_stop.get("departure"))
    if from_clock is None:
        raise ApiError(
            422,
            "STATION_NOT_ON_ROUTE",
            f"Train {train_no} has no departure time at {from_code_up}.",
            field=from_field,
        )

    to_found = _find_stop(route, to_code_up)
    if to_found is None or to_found[1].get("isHalt") is False:
        raise ApiError(
            422,
            "STATION_NOT_ON_ROUTE",
            f"Train {train_no} does not halt at {to_code_up}.",
            field=to_field,
        )
    to_index, to_stop = to_found
    if from_index >= to_index:
        raise ApiError(
            422,
            "STATION_NOT_ON_ROUTE",
            f"Train {train_no} does not run from {from_code_up} to {to_code_up}.",
            field=to_field,
        )
    to_clock = parse_time(to_stop.get("arrival"))
    if to_clock is None:
        raise ApiError(
            422,
            "STATION_NOT_ON_ROUTE",
            f"Train {train_no} has no arrival time at {to_code_up}.",
            field=to_field,
        )

    dep_day = int(from_stop.get("departureDay") or 1)
    arr_day = int(to_stop.get("arrivalDay") or 1)
    source_date = board_date - timedelta(days=max(1, dep_day) - 1)
    sched_dep = _stop_epoch(source_date, dep_day, from_clock)
    sched_arr = _stop_epoch(source_date, arr_day, to_clock)

    from_platform, from_tentative = _platform(
        from_stop.get("platform"), from_stop.get("platformTentative")
    )
    to_platform, to_tentative = _platform(
        to_stop.get("platform"), to_stop.get("platformTentative")
    )
    return ResolvedLeg(
        train_no=train_no,
        name=schedule.get("name") if isinstance(schedule.get("name"), str) else None,
        from_station=from_code_up,
        from_name=from_stop.get("stationName"),
        to_station=to_code_up,
        to_name=to_stop.get("stationName"),
        date=board_date.isoformat(),
        source_date=source_date.isoformat(),
        sched_dep=sched_dep,
        sched_arr=sched_arr,
        from_platform=from_platform,
        from_platform_tentative=from_tentative,
        to_platform=to_platform,
        to_platform_tentative=to_tentative,
    )


__all__ = [
    "ResolvedLeg",
    "normalize_train_no",
    "parse_date",
    "parse_time",
    "resolve_leg",
]
