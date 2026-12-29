"""On-demand live assessment for a two-leg Indian Railways connection."""

from __future__ import annotations

import copy
import hashlib
import json
import time
from collections import OrderedDict
from collections.abc import Mapping
from typing import Any

from app import config, fixtures
from app.adapters import railradar, weather
from app.adapters.errors import AdapterUnavailable
from app.api.errors import ApiError
from app.engine import (
    EvaluateMemory,
    LegSnapshot,
    NextCandidate,
    Snapshot,
    SnapshotProvenance,
    TripLeg,
    advance_memory,
    evaluate,
    is_finite_num,
    ist_parts,
    ist_to_epoch,
)
from app.schedule import (
    normalize_train_no,
    parse_date,
    parse_time,
    resolve_leg,
)

MAX_MEMORY_ENTRIES = 256

#: signature -> {"response": dict, "lastEvaluatedAt": float}
_ASSESS_CACHE: dict[str, dict[str, Any]] = {}
#: signature -> EvaluateMemory (bounded, least-recently-used eviction)
_MEMORY: OrderedDict[str, EvaluateMemory] = OrderedDict()


def reset_state() -> None:
    """Clear in-process caches/memory (tests)."""
    _ASSESS_CACHE.clear()
    _MEMORY.clear()


def _num(value: Any) -> int | float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)) and is_finite_num(value):
        return int(value) if float(value).is_integer() else value
    return None


def _norm_seq(value: Any) -> int | float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)) and is_finite_num(value):
        return int(value) if float(value).is_integer() else value
    return None


def _validate_payload(payload: Any) -> tuple[list[dict[str, Any]], bool]:
    if not isinstance(payload, Mapping):
        raise ApiError(
            422, "VALIDATION_ERROR", "Send a JSON object with a legs array.", field="body"
        )
    force_raw = payload.get("force", False)
    if force_raw is None:
        force = False
    elif isinstance(force_raw, bool):
        force = force_raw
    else:
        raise ApiError(422, "VALIDATION_ERROR", "force must be a boolean.", field="force")

    legs_raw = payload.get("legs")
    if not isinstance(legs_raw, list) or len(legs_raw) != 2:
        raise ApiError(
            422, "VALIDATION_ERROR", "A trip needs exactly two legs.", field="legs"
        )

    legs: list[dict[str, Any]] = []
    for index, raw in enumerate(legs_raw):
        prefix = f"legs[{index}]"
        if not isinstance(raw, Mapping):
            raise ApiError(
                422, "VALIDATION_ERROR", "Each leg must be a JSON object.", field=prefix
            )

        raw_train = raw.get("trainNo")
        if isinstance(raw_train, bool) or not isinstance(raw_train, (str, int)):
            raise ApiError(
                422,
                "VALIDATION_ERROR",
                "Enter a train number, e.g. 12952.",
                field=f"{prefix}.trainNo",
            )
        train_no = normalize_train_no(raw_train)
        if not train_no or not train_no.isalnum() or len(train_no) > 12:
            raise ApiError(
                422,
                "VALIDATION_ERROR",
                "Enter a valid train number, e.g. 12952.",
                field=f"{prefix}.trainNo",
            )

        station_values: dict[str, str] = {}
        for key in ("from", "to"):
            value = raw.get(key)
            station = value.strip().upper() if isinstance(value, str) else ""
            if not station or not station.isalnum() or len(station) > 12:
                raise ApiError(
                    422,
                    "VALIDATION_ERROR",
                    f"Enter a valid {key} station code, e.g. NDLS.",
                    field=f"{prefix}.{key}",
                )
            station_values[key] = station

        raw_date = raw.get("date")
        parsed_date = parse_date(raw_date)
        if parsed_date is None:
            raise ApiError(
                422,
                "VALIDATION_ERROR",
                "Enter the date as YYYY-MM-DD.",
                field=f"{prefix}.date",
            )

        legs.append(
            {
                "trainNo": train_no,
                "from": station_values["from"],
                "to": station_values["to"],
                "date": parsed_date.isoformat(),
                "dateObj": parsed_date,
            }
        )

    leg1, leg2 = legs
    if leg1["from"] == leg1["to"]:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Leg 1 origin and destination must differ.",
            field="legs[0].to",
        )
    if leg2["from"] != leg1["to"]:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            f"Leg 2 must depart from the change station {leg1['to']}.",
            field="legs[1].from",
        )
    if leg2["from"] == leg2["to"]:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Leg 2 origin and destination must differ.",
            field="legs[1].to",
        )
    if leg1["trainNo"] == leg2["trainNo"]:
        raise ApiError(
            422,
            "VALIDATION_ERROR",
            "Both legs are the same train. Enter the connecting train.",
            field="legs[1].trainNo",
        )
    if leg2["dateObj"] < leg1["dateObj"]:
        raise ApiError(
            422,
            "IMPOSSIBLE_CONNECTION",
            "Leg 2's date is before leg 1's date.",
            field="legs[1].date",
        )
    return legs, force


def _signature(legs: list[dict[str, Any]]) -> str:
    normalized = {
        "legs": [
            {
                "trainNo": leg["trainNo"],
                "from": leg["from"],
                "to": leg["to"],
                "date": leg["date"],
            }
            for leg in legs
        ]
    }
    raw = json.dumps(normalized, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _map_adapter_error(
    exc: AdapterUnavailable,
    *,
    field: str | None = None,
    train_no: str | None = None,
    live: bool = False,
) -> ApiError:
    reason = exc.reason
    if reason == "no_key":
        return ApiError(
            503,
            "LIVE_DATA_NOT_CONFIGURED",
            "Live data is not configured (RAILRADAR_KEY is missing).",
        )
    if reason in ("monthly_budget_exhausted", "rate_limit"):
        return ApiError(
            429,
            "BUDGET_EXHAUSTED",
            "The live data budget is exhausted. Try again later.",
        )
    if reason == "http_404" and not live:
        return ApiError(
            422,
            "TRAIN_NOT_FOUND",
            f"Train {train_no or ''} was not found.".replace("  ", " "),
            field=field,
        )
    if reason == "timeout":
        return ApiError(502, "UPSTREAM_UNAVAILABLE", "RailRadar did not respond in time.")
    return ApiError(502, "UPSTREAM_UNAVAILABLE", "RailRadar is temporarily unavailable.")


def _fetch_schedule(train_no: str, field: str) -> dict[str, Any]:
    try:
        return railradar.fetch_train_schedule(train_no)
    except AdapterUnavailable as exc:
        raise _map_adapter_error(exc, field=field, train_no=train_no) from exc


def _fetch_live(train_no: str, station: str, date: str) -> Any:
    try:
        return railradar.fetch_train_live(train_no, station=station, date=date)
    except AdapterUnavailable as exc:
        raise _map_adapter_error(exc, train_no=train_no, live=True) from exc


def _resolve_platform(
    obs: Any,
    sched_platform: float | None,
    sched_tentative: bool,
) -> tuple[int | float | None, bool]:
    if obs is not None and is_finite_num(getattr(obs, "platform", None)):
        return _num(obs.platform), bool(getattr(obs, "platform_tentative", False))
    return sched_platform, bool(sched_tentative)


def _next_candidates(
    *,
    change: str,
    destination: str,
    leg2_date: str,
    leg2_train_no: str,
    arr_expected: float,
) -> list[NextCandidate]:
    try:
        rows = railradar.fetch_trains_between(change, destination, date=leg2_date)
    except Exception:  # noqa: BLE001 - candidates are optional enrichment
        return []
    if not isinstance(rows, list):
        return []
    excluded = normalize_train_no(leg2_train_no)
    anchor = ist_parts(arr_expected)
    horizon = arr_expected + 12 * 3600
    out: list[NextCandidate] = []
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        train_no = normalize_train_no(row.get("trainNo"))
        if not train_no or train_no == excluded:
            continue
        clock = parse_time(row.get("fromDeparture"))
        if clock is None:
            continue
        epoch = ist_to_epoch(anchor.year, anchor.month, anchor.day, clock[0], clock[1])
        if epoch < arr_expected:
            epoch += 86400
        if epoch > horizon:
            continue
        out.append(
            NextCandidate(
                train_no=train_no,
                sched_dep=epoch,
                exp_dep=epoch,
                delay_min=0,
                source="timetable",
            )
        )
    out.sort(key=lambda candidate: (candidate.sched_dep or 0.0, candidate.train_no))
    return out[:5]


def _arrival_estimate(obs: Any, sched_arr: float) -> float:
    exp_arr = getattr(obs, "exp_arr", None)
    if is_finite_num(exp_arr):
        return float(exp_arr)
    delay = getattr(obs, "delay_min", None)
    delay_min = float(delay) if is_finite_num(delay) else 0.0
    return float(sched_arr) + delay_min * 60.0


def assess(payload: Any, now: float | None = None) -> dict[str, Any]:
    """Validate, fetch live/schedule data, evaluate and return the assess response."""
    now_value = time.time() if now is None else float(now)
    legs, force = _validate_payload(payload)
    signature = _signature(legs)

    if not config.railradar_key():
        raise ApiError(
            503,
            "LIVE_DATA_NOT_CONFIGURED",
            "Live data is not configured (RAILRADAR_KEY is missing).",
        )

    if not force:
        cached = _ASSESS_CACHE.get(signature)
        if cached is not None:
            ttl = config.assess_ttl_sec()
            if now_value - float(cached["lastEvaluatedAt"]) < ttl:
                response = copy.deepcopy(cached["response"])
                response["refreshed"] = False
                return response

    leg1_in, leg2_in = legs
    change = leg1_in["to"]

    schedule1 = _fetch_schedule(leg1_in["trainNo"], "legs[0].trainNo")
    schedule2 = _fetch_schedule(leg2_in["trainNo"], "legs[1].trainNo")
    train1_no = str(schedule1.get("trainNo") or leg1_in["trainNo"])
    train2_no = str(schedule2.get("trainNo") or leg2_in["trainNo"])

    leg1 = resolve_leg(
        schedule1,
        train_no=train1_no,
        from_code=leg1_in["from"],
        to_code=leg1_in["to"],
        board_date=leg1_in["dateObj"],
        from_field="legs[0].from",
        to_field="legs[0].to",
    )
    leg2 = resolve_leg(
        schedule2,
        train_no=train2_no,
        from_code=leg2_in["from"],
        to_code=leg2_in["to"],
        board_date=leg2_in["dateObj"],
        from_field="legs[1].from",
        to_field="legs[1].to",
    )
    if leg2.sched_dep <= leg1.sched_arr:
        raise ApiError(
            422,
            "IMPOSSIBLE_CONNECTION",
            f"Leg 2 departs {change} at or before leg 1 arrives.",
            field="legs[1].date",
        )

    obs1 = _fetch_live(train1_no, change, leg1.source_date)
    obs2 = _fetch_live(train2_no, change, leg2.source_date)

    arr_expected = _arrival_estimate(obs1, leg1.sched_arr)
    candidates = _next_candidates(
        change=change,
        destination=leg2.to_station,
        leg2_date=leg2_in["date"],
        leg2_train_no=train2_no,
        arr_expected=arr_expected,
    )

    try:
        fog = weather.fetch_fog_observation(change, now_value)
    except Exception:  # noqa: BLE001 - fog is optional
        fog = None
    station = fixtures.station_params(change)

    trip_leg1 = TripLeg(
        train_no=train1_no,
        name=leg1.name,
        from_station=leg1.from_station,
        to_station=leg1.to_station,
        date=leg1.date,
        sched_arr=leg1.sched_arr,
        sched_dep=leg1.sched_dep,
        platform=leg1.to_platform,
        platform_tentative=leg1.to_platform_tentative,
        source="railradar-schedule",
    )
    trip_leg2 = TripLeg(
        train_no=train2_no,
        name=leg2.name,
        from_station=leg2.from_station,
        to_station=leg2.to_station,
        date=leg2.date,
        sched_arr=leg2.sched_arr,
        sched_dep=leg2.sched_dep,
        platform=leg2.from_platform,
        platform_tentative=leg2.from_platform_tentative,
        source="railradar-schedule",
    )

    mem_before = _MEMORY.get(signature)
    if mem_before is None:
        mem_before = EvaluateMemory()
    prev_seq = _norm_seq(mem_before.evidence_seq)
    seq = int(prev_seq + 1) if prev_seq is not None else 1

    sources = [
        "RailRadar live (free API)",
        "Open-Meteo fog (airport proxy)"
        if fog is not None
        else "Weather: no observation",
        "Timetable: RailRadar schedule",
    ]
    snapshot = Snapshot(
        v=1,
        trip_id="assess",
        label="LIVE",
        evidence_seq=seq,
        observed_at=obs1.observed_at if is_finite_num(obs1.observed_at) else None,
        leg1=LegSnapshot.from_parts(trip_leg1, obs1),
        leg2=LegSnapshot.from_parts(trip_leg2, obs2),
        station=station,
        fog=fog,
        next_services=candidates,
        provenance=SnapshotProvenance(
            sources=sources,
            notes=[
                "Live adapter data can be late or missing; the schedule is the fallback baseline."
            ],
        ),
    )
    decision = evaluate(snapshot, now_value, mem_before)
    new_mem = advance_memory(mem_before, snapshot, decision)
    _MEMORY[signature] = new_mem
    _MEMORY.move_to_end(signature)
    while len(_MEMORY) > MAX_MEMORY_ENTRIES:
        _MEMORY.popitem(last=False)

    leg1_platform, _ = _resolve_platform(
        obs1, leg1.to_platform, leg1.to_platform_tentative
    )
    leg2_platform, leg2_tentative = _resolve_platform(
        obs2, leg2.from_platform, leg2.from_platform_tentative
    )
    change_platform = _num(leg2_platform)
    change_tentative = bool(leg2_tentative) if change_platform is not None else False
    delay1 = _num(snapshot.leg1.delay_min)
    delay2 = _num(
        snapshot.leg2.dep_delay_min
        if snapshot.leg2.dep_delay_min is not None
        else snapshot.leg2.delay_min
    )

    response: dict[str, Any] = {
        "ok": True,
        "assessedAt": now_value,
        "nextCheckAt": decision.next_check_at,
        "refreshed": True,
        "trip": {
            "title": f"{train1_no} → {train2_no} via {change}",
            "changeStation": change,
            "changeStationName": leg1.to_name or leg2.from_name or change,
            "changePlatform": change_platform,
            "changePlatformTentative": change_tentative,
            "walkSec": round(decision.parts.walk),
            "legs": [
                {
                    "trainNo": train1_no,
                    "name": leg1.name,
                    "from": leg1.from_station,
                    "fromName": leg1.from_name,
                    "to": leg1.to_station,
                    "toName": leg1.to_name,
                    "schedDep": leg1.sched_dep,
                    "schedArr": leg1.sched_arr,
                    "platform": _num(leg1_platform),
                    "delayMin": delay1,
                },
                {
                    "trainNo": train2_no,
                    "name": leg2.name,
                    "from": leg2.from_station,
                    "fromName": leg2.from_name,
                    "to": leg2.to_station,
                    "toName": leg2.to_name,
                    "schedDep": leg2.sched_dep,
                    "schedArr": leg2.sched_arr,
                    "platform": _num(leg2_platform),
                    "delayMin": delay2,
                },
            ],
        },
        "decision": decision.model_dump(by_alias=True, mode="json"),
    }
    _ASSESS_CACHE[signature] = {"response": response, "lastEvaluatedAt": now_value}
    return response


__all__ = ["assess", "reset_state"]
