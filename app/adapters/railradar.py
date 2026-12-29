"""Live RailRadar client (free API, best-effort).

Endpoint shape follows the public RailRadar docs (railradar.in/docs):

- base URL ``https://api.railradar.in`` (env ``RAILRADAR_BASE_URL``), paths ``/v1/...``
- envelope ``{success, data, meta{traceId, timestamp, executionTime, source}}``
- auth: ``Authorization: Bearer <RAILRADAR_KEY>`` (the vendor also accepts
  ``X-Api-Key``; override with ``RAILRADAR_AUTH_HEADER`` / ``RAILRADAR_AUTH_SCHEME``)
- ``GET /v1/trains/{number}/live?date=YYYY-MM-DD`` -> ``data{lastUpdatedAt,
  delayMinutes, isLive, startDate, route[]{stationCode, scheduledArrival,
  scheduledDeparture, actualArrival, actualDeparture, delayArrival,
  delayDeparture, platform, provenance, status}, exceptions[]}``
- ``GET /v1/trains/{number}?haltsOnly=true`` -> ``data{train, route[]}``
- ``GET /v1/stations/{code}/live`` -> ``data{trains[]{train, stop, live}}``
- ``GET /v1/trains/between/{from}/{to}?date=YYYY-MM-DD`` -> ``data{trains[]}``

The key is never logged or echoed. Every failure (missing key, timeout, HTTP
error, malformed payload, monthly budget exhausted, per-minute rate cap) raises
``AdapterUnavailable``; callers degrade gracefully or map it to an API error. A
tiny in-process TTL cache (``RAILRADAR_CACHE_TTL_SEC``, default 240 s, with
longer per-call overrides for schedules and between queries), a monthly call
budget (``RAILRADAR_MONTHLY_BUDGET``, default 450) and a per-minute cap
(``RAILRADAR_PER_MINUTE_BUDGET``, default 25) keep the free tier
(500/month, 30/min) safe.
"""

from __future__ import annotations

import math
import os
import time
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import quote, urlencode

import httpx

from app import config
from app.adapters.errors import AdapterUnavailable
from app.engine import FeedObservation

DEFAULT_BASE_URL = "https://api.railradar.in"
DEFAULT_TIMEOUT_SEC = 4.0
DEFAULT_CACHE_TTL_SEC = 240.0
DEFAULT_SCHEDULE_TTL_SEC = 86400.0
BETWEEN_TTL_SEC = 4 * 3600.0
_IST_OFFSET = timedelta(hours=5, minutes=30)


def _finite(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)) and math.isfinite(value):
        return float(value)
    if isinstance(value, str):
        try:
            parsed = float(value.strip())
        except ValueError:
            return None
        return parsed if math.isfinite(parsed) else None
    return None


def _parse_ts(value: Any) -> float | None:
    """Parse an epoch (s or ms) or ISO-8601 timestamp to epoch seconds."""
    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        number = float(value)
        if not math.isfinite(number):
            return None
        return number / 1000.0 if abs(number) > 1e12 else number
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        if _looks_numeric(text):
            try:
                return _parse_ts(float(text))
            except ValueError:
                pass
        try:
            parsed = datetime.fromisoformat(text)
        except ValueError:
            return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.timestamp()
    return None


def _looks_numeric(text: str) -> bool:
    try:
        float(text)
    except ValueError:
        return False
    return True


def _parse_platform(value: Any) -> tuple[int | float | None, bool]:
    """Platform value; a trailing ``*`` marks a tentative number."""
    if value is None or isinstance(value, bool):
        return None, False
    tentative = False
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
            return text, tentative
    elif isinstance(value, (int, float)):
        number = float(value)
    else:
        return None, tentative
    if not math.isfinite(number) or number <= 0:
        return None, tentative
    if number.is_integer():
        return int(number), tentative
    return number, tentative


def _int_like(value: float | None) -> int | float | None:
    if value is None:
        return None
    return int(value) if float(value).is_integer() else value


def _int_day(value: Any) -> int:
    if isinstance(value, bool) or value is None:
        return 1
    try:
        number = int(value)
    except (TypeError, ValueError):
        return 1
    return max(number, 1)


def _bool_flag(value: Any, default: bool = True) -> bool:
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    if isinstance(value, str):
        return value.strip().lower() not in ("false", "0", "no", "off", "")
    return default


def _envelope_data(payload: Any) -> Any:
    if not isinstance(payload, Mapping):
        raise AdapterUnavailable("malformed_json", "RailRadar payload is not an object")
    if payload.get("success") is False:
        raise AdapterUnavailable("upstream_error", "RailRadar reported success=false")
    if "data" not in payload:
        raise AdapterUnavailable("malformed_json", "RailRadar payload has no data field")
    return payload.get("data")


def _exception_flags(exceptions: Any) -> tuple[list[str], str | None]:
    flags: list[str] = []
    status: str | None = None
    if not isinstance(exceptions, list):
        return flags, status
    for item in exceptions[:8]:
        if isinstance(item, Mapping):
            label = str(
                item.get("type")
                or item.get("code")
                or item.get("kind")
                or item.get("message")
                or "exception"
            )
        else:
            label = str(item)
        flags.append(label[:80])
        lowered = label.lower()
        if "cancel" in lowered:
            status = "cancelled"
        elif "divert" in lowered:
            status = "diverted"
        elif "short" in lowered and "terminat" in lowered:
            status = "short-terminated"
    return flags, status


def parse_train_live(
    payload: Mapping[str, Any],
    *,
    train_no: str,
    station: str | None = None,
    start_date: str | None = None,
) -> FeedObservation:
    """Map a ``/v1/trains/{number}/live`` envelope to ``FeedObservation``."""
    data = _envelope_data(payload)
    if not isinstance(data, Mapping):
        raise AdapterUnavailable("malformed_json", "RailRadar live data is not an object")
    meta = payload.get("meta") if isinstance(payload.get("meta"), Mapping) else {}
    observed_at = _parse_ts(data.get("lastUpdatedAt"))
    if observed_at is None:
        observed_at = _parse_ts(meta.get("timestamp"))
    delay_top = _finite(data.get("delayMinutes"))

    route = data.get("route") if isinstance(data.get("route"), list) else []
    stop: Mapping[str, Any] | None = None
    if station:
        wanted = str(station).strip().upper()
        for item in route:
            if isinstance(item, Mapping) and str(item.get("stationCode", "")).upper() == wanted:
                stop = item
                break

    delay_arr: float | None = None
    delay_dep: float | None = None
    exp_arr: float | None = None
    exp_dep: float | None = None
    platform: int | float | str | None = None
    tentative = False
    stop_status: str | None = None
    if stop is not None:
        delay_arr = _finite(stop.get("delayArrival"))
        delay_dep = _finite(stop.get("delayDeparture"))
        exp_arr = _parse_ts(stop.get("actualArrival"))
        exp_dep = _parse_ts(stop.get("actualDeparture"))
        platform, tentative = _parse_platform(stop.get("platform"))
        if isinstance(stop.get("status"), str) and stop["status"].strip():
            stop_status = stop["status"].strip().lower()

    delay_min = delay_arr if delay_arr is not None else delay_top
    dep_delay_min = delay_dep if delay_dep is not None else delay_top

    flags, exception_status = _exception_flags(data.get("exceptions"))
    status = exception_status or stop_status
    observed = observed_at is not None or data.get("isLive") is True
    observation_type = "observed" if observed else "scheduled"

    resolved_train = str(data.get("trainNumber") or train_no)
    return FeedObservation(
        train_no=resolved_train,
        source="railradar",
        observed_at=observed_at,
        delay_min=delay_min,
        dep_delay_min=dep_delay_min,
        exp_arr=exp_arr,
        exp_dep=exp_dep,
        platform=platform if isinstance(platform, (int, float)) else None,
        platform_tentative=tentative,
        type=observation_type,
        status=status or ("running" if observed else "scheduled"),
        flags=flags,
        start_date=str(data.get("startDate") or start_date) if (data.get("startDate") or start_date) else None,
    )


def parse_train_schedule(
    payload: Mapping[str, Any],
    *,
    train_no: str | None = None,
) -> dict[str, Any]:
    """Map ``/v1/trains/{number}?haltsOnly=true`` to a compact schedule."""
    data = _envelope_data(payload)
    if not isinstance(data, Mapping):
        raise AdapterUnavailable("malformed_json", "RailRadar schedule data is not an object")
    train = data.get("train") if isinstance(data.get("train"), Mapping) else {}
    route_raw = data.get("route") if isinstance(data.get("route"), list) else []
    number = train.get("number") or train.get("trainNo") or train.get("trainNumber") or train_no
    if number is None:
        raise AdapterUnavailable("malformed_json", "RailRadar schedule has no train number")
    stops: list[dict[str, Any]] = []
    for item in route_raw:
        if not isinstance(item, Mapping):
            continue
        station = item.get("station") if isinstance(item.get("station"), Mapping) else {}
        code = station.get("code") or item.get("stationCode")
        if code is None:
            continue
        platform, tentative = _parse_platform(item.get("platform"))
        stops.append(
            {
                "sequence": item.get("sequence"),
                "stationCode": str(code).strip().upper(),
                "stationName": station.get("name") or item.get("stationName"),
                "arrival": item.get("arrival"),
                "arrivalDay": _int_day(item.get("arrivalDay")),
                "departure": item.get("departure"),
                "departureDay": _int_day(item.get("departureDay")),
                "platform": platform,
                "platformTentative": tentative,
                "isHalt": _bool_flag(item.get("isHalt"), default=True),
                "distance": item.get("distance"),
            }
        )
    return {
        "trainNo": str(number),
        "name": train.get("name"),
        "route": stops,
    }


def parse_station_live(payload: Mapping[str, Any], code: str) -> dict[str, Any]:
    """Map a ``/v1/stations/{code}/live`` envelope to a compact station board."""
    data = _envelope_data(payload)
    meta = payload.get("meta") if isinstance(payload.get("meta"), Mapping) else {}
    observed_at = _parse_ts(meta.get("timestamp"))
    if isinstance(data, Mapping):
        trains_raw = data.get("trains") if isinstance(data.get("trains"), list) else []
        observed_at = _parse_ts(data.get("lastUpdatedAt")) or observed_at
    elif isinstance(data, list):
        trains_raw = data
    else:
        raise AdapterUnavailable("malformed_json", "RailRadar station data is not usable")

    trains: list[dict[str, Any]] = []
    for item in trains_raw:
        if not isinstance(item, Mapping):
            continue
        train = item.get("train")
        if isinstance(train, Mapping):
            number = train.get("number") or train.get("trainNumber") or train.get("trainNo")
            name = train.get("name")
        else:
            number = train if isinstance(train, (str, int)) else None
            name = None
        stop = item.get("stop") if isinstance(item.get("stop"), Mapping) else {}
        live = item.get("live") if isinstance(item.get("live"), Mapping) else {}
        platform, tentative = _parse_platform(stop.get("platform"))
        trains.append(
            {
                "trainNo": str(number) if number is not None else None,
                "name": name,
                "platform": platform,
                "platformTentative": tentative,
                "liveType": live.get("type"),
                "delayMinutes": _finite(live.get("delayMinutes")),
                "startDate": live.get("startDate"),
                "expectedArrivalTime": _parse_ts(live.get("expectedArrivalTime")),
                "expectedDepartureTime": _parse_ts(live.get("expectedDepartureTime")),
            }
        )
    return {
        "station": code.strip().upper(),
        "observedAt": observed_at,
        "trains": trains,
    }


def parse_trains_between(payload: Mapping[str, Any]) -> list[dict[str, Any]]:
    """Map a ``/v1/trains/between/{from}/{to}`` envelope to compact candidates."""
    data = _envelope_data(payload)
    if isinstance(data, Mapping):
        trains_raw = data.get("trains") if isinstance(data.get("trains"), list) else []
    elif isinstance(data, list):
        trains_raw = data
    else:
        raise AdapterUnavailable("malformed_json", "RailRadar between data is not usable")
    out: list[dict[str, Any]] = []
    for item in trains_raw:
        if not isinstance(item, Mapping):
            continue
        train = item.get("train") if isinstance(item.get("train"), Mapping) else {}
        from_info = item.get("from") if isinstance(item.get("from"), Mapping) else {}
        to_info = item.get("to") if isinstance(item.get("to"), Mapping) else {}
        number = train.get("number") or train.get("trainNo") or train.get("trainNumber")
        if number is None:
            continue
        day_raw = from_info.get("day")
        out.append(
            {
                "trainNo": str(number),
                "name": train.get("name"),
                "type": train.get("type"),
                "fromDeparture": from_info.get("departure"),
                "fromDay": _int_day(day_raw) if day_raw is not None else None,
                "toArrival": to_info.get("arrival"),
                "runDays": train.get("runDays"),
                "runningDaysBitmap": train.get("runningDaysBitmap"),
            }
        )
    return out


class RailRadarClient:
    """Small synchronous RailRadar client with TTL cache, monthly budget and rate cap."""

    def __init__(
        self,
        *,
        key: str | None = None,
        base_url: str | None = None,
        monthly_budget: int | None = None,
        per_minute_budget: int | None = None,
        cache_ttl_sec: float | None = None,
        schedule_ttl_sec: float | None = None,
        timeout_sec: float | None = None,
        transport: httpx.BaseTransport | None = None,
        now_fn: Any = None,
    ) -> None:
        self.key = (key if key is not None else os.environ.get("RAILRADAR_KEY", "")).strip()
        env_base = os.environ.get("RAILRADAR_BASE_URL", "").strip()
        self.base_url = (base_url or env_base or DEFAULT_BASE_URL).rstrip("/")
        self.monthly_budget = (
            int(monthly_budget)
            if monthly_budget is not None
            else config.railradar_monthly_budget()
        )
        self.per_minute_budget = (
            int(per_minute_budget)
            if per_minute_budget is not None
            else config.railradar_per_minute_budget()
        )
        if cache_ttl_sec is None:
            cache_ttl_sec = config.railradar_cache_ttl_sec()
        self.cache_ttl_sec = float(cache_ttl_sec)
        if schedule_ttl_sec is None:
            schedule_ttl_sec = config.railradar_schedule_ttl_sec()
        self.schedule_ttl_sec = float(schedule_ttl_sec)
        if timeout_sec is None:
            raw_timeout = os.environ.get("RAILRADAR_TIMEOUT_SEC", "").strip()
            try:
                timeout_sec = float(raw_timeout) if raw_timeout else DEFAULT_TIMEOUT_SEC
            except ValueError:
                timeout_sec = DEFAULT_TIMEOUT_SEC
        self.timeout_sec = float(timeout_sec)
        self._transport = transport
        self._client: httpx.Client | None = None
        self._cache: dict[str, tuple[float, Any]] = {}
        self._budget_month: str | None = None
        self._budget_count = 0
        self._rate_minute: int | None = None
        self._rate_count = 0
        self._now_fn = now_fn or time.time
        self.http_requests = 0

    def _now(self) -> float:
        return float(self._now_fn())

    def _current_month_ist(self) -> str:
        stamp = datetime.fromtimestamp(self._now(), tz=UTC) + _IST_OFFSET
        return stamp.strftime("%Y-%m")

    def _http(self) -> httpx.Client:
        if self._client is None:
            self._client = httpx.Client(
                timeout=httpx.Timeout(self.timeout_sec), transport=self._transport
            )
        return self._client

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None

    def monthly_used(self) -> int:
        """Calls consumed in the current IST month."""
        if self._budget_month != self._current_month_ist():
            return 0
        return int(self._budget_count)

    def _consume_budget(self) -> None:
        if not self.key:
            raise AdapterUnavailable("no_key", "RAILRADAR_KEY is not configured")
        now = self._now()
        month = self._current_month_ist()
        if self._budget_month != month:
            self._budget_month = month
            self._budget_count = 0
        minute = int(now // 60)
        if self._rate_minute != minute:
            self._rate_minute = minute
            self._rate_count = 0
        if self._budget_count >= self.monthly_budget:
            raise AdapterUnavailable(
                "monthly_budget_exhausted",
                f"RailRadar monthly budget of {self.monthly_budget} calls is used up",
            )
        if self._rate_count >= self.per_minute_budget:
            raise AdapterUnavailable(
                "rate_limit",
                f"RailRadar per-minute cap of {self.per_minute_budget} calls is hit",
            )
        self._budget_count += 1
        self._rate_count += 1

    def _auth_headers(self) -> dict[str, str]:
        header_name = os.environ.get("RAILRADAR_AUTH_HEADER", "").strip() or "Authorization"
        raw_scheme = os.environ.get("RAILRADAR_AUTH_SCHEME")
        scheme = "Bearer" if raw_scheme is None else raw_scheme.strip()
        value = f"{scheme} {self.key}".strip() if scheme else self.key
        return {header_name: value, "Accept": "application/json"}

    def _get(
        self,
        path: str,
        params: Mapping[str, Any] | None = None,
        *,
        ttl_sec: float | None = None,
    ) -> Any:
        clean_params = {key: value for key, value in (params or {}).items() if value is not None}
        cache_key = path + ("?" + urlencode(sorted(clean_params.items())) if clean_params else "")
        now = self._now()
        cached = self._cache.get(cache_key)
        if cached is not None and cached[0] > now:
            return cached[1]

        if not self.key:
            raise AdapterUnavailable("no_key", "RAILRADAR_KEY is not configured")
        self._consume_budget()

        try:
            response = self._http().get(
                self.base_url + path,
                params=clean_params or None,
                headers=self._auth_headers(),
            )
        except httpx.TimeoutException as exc:
            raise AdapterUnavailable("timeout", "RailRadar request timed out") from exc
        except httpx.HTTPError as exc:
            raise AdapterUnavailable("http_error", type(exc).__name__) from exc
        self.http_requests += 1
        if response.status_code >= 400:
            detail = "RailRadar returned an error status"
            try:
                error_payload = response.json()
            except ValueError:
                error_payload = None
            if isinstance(error_payload, Mapping):
                error = error_payload.get("error")
                if isinstance(error, Mapping):
                    code = error.get("code") or error.get("message")
                    if code:
                        detail = str(code)[:120]
                elif isinstance(error, str) and error:
                    detail = error[:120]
            raise AdapterUnavailable(f"http_{response.status_code}", detail)
        try:
            payload = response.json()
        except ValueError as exc:
            raise AdapterUnavailable("malformed_json", "RailRadar returned non-JSON") from exc
        _envelope_data(payload)
        ttl = self.cache_ttl_sec if ttl_sec is None else float(ttl_sec)
        if ttl > 0:
            self._cache[cache_key] = (now + ttl, payload)
        return payload

    def fetch_train_live(
        self,
        train_no: str,
        *,
        station: str | None = None,
        date: str | None = None,
    ) -> FeedObservation:
        """Live status for one train, optionally mapped at ``station`` (change station)."""
        path = f"/v1/trains/{quote(str(train_no).strip(), safe='')}/live"
        payload = self._get(path, {"date": date} if date else None)
        observation = parse_train_live(
            payload, train_no=str(train_no), station=station, start_date=date
        )
        observation.ttl = int(self._now()) + 2 * 86400
        return observation

    def fetch_train_schedule(self, train_no: str) -> dict[str, Any]:
        """Full halt schedule for one train (cached ~24 h by default)."""
        path = f"/v1/trains/{quote(str(train_no).strip(), safe='')}"
        payload = self._get(path, {"haltsOnly": "true"}, ttl_sec=self.schedule_ttl_sec)
        return parse_train_schedule(payload, train_no=str(train_no))

    def fetch_station_live(self, code: str, hours: int = 4) -> dict[str, Any]:
        """Station board (arrivals/departures with platform hints)."""
        path = f"/v1/stations/{quote(str(code).strip(), safe='')}/live"
        payload = self._get(path, {"hours": hours})
        return parse_station_live(payload, str(code))

    def fetch_trains_between(
        self,
        from_code: str,
        to_code: str,
        date: str | None = None,
    ) -> list[dict[str, Any]]:
        """Direct trains between two stations (for next-service candidates)."""
        path = (
            f"/v1/trains/between/{quote(str(from_code).strip(), safe='')}"
            f"/{quote(str(to_code).strip(), safe='')}"
        )
        payload = self._get(path, {"date": date} if date else None, ttl_sec=BETWEEN_TTL_SEC)
        return parse_trains_between(payload)


_default_client: RailRadarClient | None = None
_default_signature: tuple[str, ...] | None = None


def get_client() -> RailRadarClient:
    """Return the process-wide default client, rebuilt when env config changes."""
    global _default_client, _default_signature
    signature = (
        config.railradar_key(),
        os.environ.get("RAILRADAR_BASE_URL", "").strip(),
        str(config.railradar_monthly_budget()),
        str(config.railradar_per_minute_budget()),
        str(config.railradar_cache_ttl_sec()),
        str(config.railradar_schedule_ttl_sec()),
        os.environ.get("RAILRADAR_TIMEOUT_SEC", "").strip(),
        os.environ.get("RAILRADAR_AUTH_HEADER", "").strip(),
        os.environ.get("RAILRADAR_AUTH_SCHEME", ""),
    )
    if _default_client is None or _default_signature != signature:
        if _default_client is not None:
            _default_client.close()
        _default_client = RailRadarClient()
        _default_signature = signature
    return _default_client


def reset_client() -> None:
    """Drop the default client (tests)."""
    global _default_client, _default_signature
    if _default_client is not None:
        _default_client.close()
    _default_client = None
    _default_signature = None


def monthly_usage() -> tuple[int, int]:
    """``(used, monthlyBudget)`` for the process-wide client."""
    client = get_client()
    return client.monthly_used(), client.monthly_budget


def fetch_train_live(
    train_no: str,
    *,
    station: str | None = None,
    date: str | None = None,
) -> FeedObservation:
    return get_client().fetch_train_live(train_no, station=station, date=date)


def fetch_train_schedule(train_no: str) -> dict[str, Any]:
    return get_client().fetch_train_schedule(train_no)


def fetch_station_live(code: str, hours: int = 4) -> dict[str, Any]:
    return get_client().fetch_station_live(code, hours=hours)


def fetch_trains_between(
    from_code: str,
    to_code: str,
    date: str | None = None,
) -> list[dict[str, Any]]:
    return get_client().fetch_trains_between(from_code, to_code, date=date)


__all__ = [
    "BETWEEN_TTL_SEC",
    "DEFAULT_BASE_URL",
    "DEFAULT_CACHE_TTL_SEC",
    "DEFAULT_SCHEDULE_TTL_SEC",
    "RailRadarClient",
    "fetch_station_live",
    "fetch_train_live",
    "fetch_train_schedule",
    "fetch_trains_between",
    "get_client",
    "monthly_usage",
    "parse_station_live",
    "parse_train_live",
    "parse_train_schedule",
    "parse_trains_between",
    "reset_client",
]
