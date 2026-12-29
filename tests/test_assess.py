import types

import pytest
from fastapi.testclient import TestClient

from app import assess as assess_mod
from app.adapters import railradar
from app.adapters.errors import AdapterUnavailable
from app.api import routes as routes_mod
from app.engine import (
    FeedObservation,
    FogObservation,
    ist_to_epoch,
)
from app.main import app

NOW = ist_to_epoch(2026, 12, 29, 5, 0)
DEP1 = ist_to_epoch(2026, 12, 29, 5, 40)
ARR1 = ist_to_epoch(2026, 12, 29, 6, 10)
EXP_ARR1 = ist_to_epoch(2026, 12, 29, 6, 15)
DEP2 = ist_to_epoch(2026, 12, 29, 6, 50)
ARR2 = ist_to_epoch(2026, 12, 29, 14, 30)

SCHEDULES = {
    "12952": {
        "trainNo": "12952",
        "name": "New Delhi Rajdhani",
        "route": [
            {
                "sequence": 1,
                "stationCode": "GZB",
                "stationName": "Ghaziabad",
                "arrival": "05:35",
                "arrivalDay": 1,
                "departure": "05:40",
                "departureDay": 1,
                "platform": 3,
                "platformTentative": False,
                "isHalt": True,
            },
            {
                "sequence": 2,
                "stationCode": "NDLS",
                "stationName": "New Delhi",
                "arrival": "06:10",
                "arrivalDay": 1,
                "departure": "06:15",
                "departureDay": 1,
                "platform": 9,
                "platformTentative": False,
                "isHalt": True,
            },
        ],
    },
    "12002": {
        "trainNo": "12002",
        "name": "Bhopal Shatabdi",
        "route": [
            {
                "sequence": 1,
                "stationCode": "NDLS",
                "stationName": "New Delhi",
                "arrival": "06:40",
                "arrivalDay": 1,
                "departure": "06:50",
                "departureDay": 1,
                "platform": 4,
                "platformTentative": False,
                "isHalt": True,
            },
            {
                "sequence": 2,
                "stationCode": "BPL",
                "stationName": "Bhopal",
                "arrival": "14:30",
                "arrivalDay": 1,
                "departure": "14:35",
                "departureDay": 1,
                "platform": 1,
                "platformTentative": False,
                "isHalt": True,
            },
        ],
    },
}

PAYLOAD = {
    "legs": [
        {"trainNo": "12952", "from": "GZB", "to": "NDLS", "date": "2026-12-29"},
        {"trainNo": "12002", "from": "NDLS", "to": "BPL", "date": "2026-12-29"},
    ]
}


def _live_obs(train_no: str, platform: int | None = 16) -> FeedObservation:
    if train_no == "12952":
        return FeedObservation(
            train_no="12952",
            source="railradar",
            observed_at=NOW - 60,
            delay_min=5,
            dep_delay_min=5,
            exp_arr=EXP_ARR1,
            exp_dep=ist_to_epoch(2026, 12, 29, 6, 20),
            platform=9,
            platform_tentative=False,
            type="observed",
            status="running",
            start_date="2026-12-29",
        )
    return FeedObservation(
        train_no="12002",
        source="railradar",
        observed_at=NOW - 60,
        delay_min=0,
        dep_delay_min=0,
        exp_arr=ARR2,
        exp_dep=DEP2,
        platform=platform,
        platform_tentative=False,
        type="observed",
        status="running",
        start_date="2026-12-29",
    )


class Env:
    def __init__(self, monkeypatch):
        self.monkeypatch = monkeypatch
        self.clock = {"now": NOW}
        self.counts = {"schedule": 0, "live": 0, "between": 0}
        self.schedules = SCHEDULES
        self.obs = _live_obs
        self.between = [
            {"trainNo": "12002", "fromDeparture": "07:00", "fromDay": 1},
            {"trainNo": "12004", "fromDeparture": "07:15", "fromDay": 1},
            {"trainNo": "12006", "fromDeparture": "08:00", "fromDay": 1},
        ]
        self.fog = None
        self.schedule_error: dict[str, Exception] = {}
        self.live_error: dict[str, Exception] = {}

        monkeypatch.setenv("RAILRADAR_KEY", "TESTKEY-123")
        monkeypatch.delenv("ALLOWED_ORIGINS", raising=False)
        monkeypatch.delenv("ASSESS_TTL_SEC", raising=False)
        assess_mod.reset_state()
        monkeypatch.setattr(routes_mod, "time", types.SimpleNamespace(time=lambda: self.clock["now"]))

        env = self

        def fake_schedule(train_no):
            env.counts["schedule"] += 1
            if train_no in env.schedule_error:
                raise env.schedule_error[train_no]
            if train_no not in env.schedules:
                raise AdapterUnavailable("http_404", "TRAIN_NOT_FOUND")
            return env.schedules[train_no]

        def fake_live(train_no, *, station=None, date=None):
            env.counts["live"] += 1
            if train_no in env.live_error:
                raise env.live_error[train_no]
            return env.obs(train_no)

        def fake_between(from_code, to_code, date=None):
            env.counts["between"] += 1
            return env.between

        def fake_fog(station, now):
            return env.fog

        monkeypatch.setattr(railradar, "fetch_train_schedule", fake_schedule)
        monkeypatch.setattr(railradar, "fetch_train_live", fake_live)
        monkeypatch.setattr(railradar, "fetch_trains_between", fake_between)
        monkeypatch.setattr("app.assess.weather.fetch_fog_observation", fake_fog)

    @property
    def upstream_calls(self) -> int:
        return sum(self.counts.values())

    def post(self, client, payload=None, **kwargs):
        return client.post("/api/assess", json=PAYLOAD if payload is None else payload, **kwargs)


@pytest.fixture()
def env(monkeypatch):
    return Env(monkeypatch)


@pytest.fixture()
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_assess_happy_path_shape_and_fields(client, env):
    response = env.post(client)
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"ok", "assessedAt", "nextCheckAt", "refreshed", "trip", "decision"}
    assert body["ok"] is True
    assert body["assessedAt"] == NOW
    assert body["refreshed"] is True
    assert body["nextCheckAt"] == body["decision"]["nextCheckAt"]

    decision = body["decision"]
    assert {
        "v",
        "state",
        "pMake",
        "pLow",
        "slackSec",
        "sigmaSec",
        "parts",
        "reasons",
        "nextService",
        "alternatives",
        "nextCheckAt",
        "explain",
        "provenance",
    } <= set(decision)
    assert decision["provenance"]["label"] == "LIVE"
    source_names = [src["name"] for src in decision["provenance"]["sources"]]
    assert "RailRadar live (free API)" in source_names
    assert "Weather: no observation" in source_names
    assert "Timetable: RailRadar schedule" in source_names
    assert decision["nextService"]["trainNo"] == "12004"
    assert all(alt["trainNo"] != "12002" for alt in decision["alternatives"])

    trip = body["trip"]
    assert trip["title"] == "12952 → 12002 via NDLS"
    assert trip["changeStation"] == "NDLS"
    assert trip["changeStationName"] == "New Delhi"
    assert trip["changePlatform"] == 16
    assert trip["changePlatformTentative"] is False
    assert trip["walkSec"] == round(decision["parts"]["walk"])
    assert len(trip["legs"]) == 2
    leg1, leg2 = trip["legs"]
    assert set(leg1) == {
        "trainNo",
        "name",
        "from",
        "fromName",
        "to",
        "toName",
        "schedDep",
        "schedArr",
        "platform",
        "delayMin",
    }
    assert leg1["trainNo"] == "12952"
    assert leg1["name"] == "New Delhi Rajdhani"
    assert leg1["from"] == "GZB"
    assert leg1["fromName"] == "Ghaziabad"
    assert leg1["to"] == "NDLS"
    assert leg1["toName"] == "New Delhi"
    assert leg1["schedDep"] == DEP1
    assert leg1["schedArr"] == ARR1
    assert leg1["platform"] == 9
    assert leg1["delayMin"] == 5
    assert leg2["trainNo"] == "12002"
    assert leg2["from"] == "NDLS"
    assert leg2["to"] == "BPL"
    assert leg2["schedDep"] == DEP2
    assert leg2["schedArr"] == ARR2
    assert leg2["platform"] == 16
    assert leg2["delayMin"] == 0


def test_assess_schedule_platform_fallback_when_live_platform_missing(client, env):
    env.obs = lambda train_no: _live_obs(train_no, platform=None)
    response = env.post(client)
    assert response.status_code == 200
    body = response.json()
    assert body["trip"]["changePlatform"] == 4
    assert body["trip"]["legs"][1]["platform"] == 4


def test_assess_cache_within_ttl_and_force_refresh(client, env):
    first = env.post(client)
    assert first.status_code == 200
    first_body = first.json()
    assert first_body["refreshed"] is True
    calls_after_first = env.upstream_calls
    assert calls_after_first > 0

    env.clock["now"] = NOW + 100
    second = env.post(client)
    assert second.status_code == 200
    second_body = second.json()
    assert second_body["refreshed"] is False
    assert second_body["assessedAt"] == first_body["assessedAt"] == NOW
    assert second_body["decision"] == first_body["decision"]
    assert second_body["trip"] == first_body["trip"]
    assert env.upstream_calls == calls_after_first

    env.clock["now"] = NOW + 200
    third = env.post(client)
    assert third.status_code == 200
    third_body = third.json()
    assert third_body["refreshed"] is True
    assert third_body["assessedAt"] == NOW + 200
    assert env.upstream_calls > calls_after_first
    calls_after_third = env.upstream_calls

    forced_payload = {**PAYLOAD, "force": True}
    forced = env.post(client, forced_payload)
    assert forced.status_code == 200
    assert forced.json()["refreshed"] is True
    assert env.upstream_calls > calls_after_third


def test_assess_rejects_impossible_connection(client, env):
    impossible = {
        "trainNo": "12002",
        "name": "Bhopal Shatabdi",
        "route": [
            {
                "sequence": 1,
                "stationCode": "NDLS",
                "stationName": "New Delhi",
                "arrival": "05:00",
                "arrivalDay": 1,
                "departure": "06:00",
                "departureDay": 1,
                "platform": 4,
                "platformTentative": False,
                "isHalt": True,
            },
            {
                "sequence": 2,
                "stationCode": "BPL",
                "stationName": "Bhopal",
                "arrival": "14:00",
                "arrivalDay": 1,
                "departure": "14:05",
                "departureDay": 1,
                "platform": 1,
                "platformTentative": False,
                "isHalt": True,
            },
        ],
    }
    env.schedules = {**SCHEDULES, "12002": impossible}
    response = env.post(client)
    assert response.status_code == 422
    assert response.json()["code"] == "IMPOSSIBLE_CONNECTION"

    date_before = {
        "legs": [
            PAYLOAD["legs"][0],
            {**PAYLOAD["legs"][1], "date": "2026-12-28"},
        ]
    }
    response = env.post(client, date_before)
    assert response.status_code == 422
    assert response.json()["code"] == "IMPOSSIBLE_CONNECTION"


def test_assess_station_not_on_route_and_change_mismatch(client, env):
    response = env.post(
        client,
        {
            "legs": [
                {**PAYLOAD["legs"][0], "from": "ZZZZ"},
                PAYLOAD["legs"][1],
            ]
        },
    )
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "STATION_NOT_ON_ROUTE"
    assert body["field"] == "legs[0].from"

    response = env.post(
        client,
        {
            "legs": [
                PAYLOAD["legs"][0],
                {**PAYLOAD["legs"][1], "from": "GZB"},
            ]
        },
    )
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "VALIDATION_ERROR"
    assert body["field"] == "legs[1].from"


def test_assess_train_not_found_maps_to_422_with_field(client, env):
    env.schedule_error["12952"] = AdapterUnavailable("http_404", "TRAIN_NOT_FOUND")
    response = env.post(client)
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "TRAIN_NOT_FOUND"
    assert body["field"] == "legs[0].trainNo"

    env.schedule_error = {"12002": AdapterUnavailable("http_404", "TRAIN_NOT_FOUND")}
    response = env.post(client)
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "TRAIN_NOT_FOUND"
    assert body["field"] == "legs[1].trainNo"


def test_assess_no_key_returns_503_live_data_not_configured(client, env, monkeypatch):
    monkeypatch.delenv("RAILRADAR_KEY", raising=False)
    response = env.post(client)
    assert response.status_code == 503
    body = response.json()
    assert body["code"] == "LIVE_DATA_NOT_CONFIGURED"
    assert body.get("message")
    assert env.upstream_calls == 0


def test_assess_upstream_failures_return_502(client, env):
    env.live_error["12952"] = AdapterUnavailable("timeout", "slow")
    response = env.post(client)
    assert response.status_code == 502
    assert response.json()["code"] == "UPSTREAM_UNAVAILABLE"

    env.live_error = {}
    env.schedule_error["12952"] = AdapterUnavailable("http_500", "boom")
    response = env.post(client)
    assert response.status_code == 502
    assert response.json()["code"] == "UPSTREAM_UNAVAILABLE"


@pytest.mark.parametrize("reason", ["monthly_budget_exhausted", "rate_limit"])
def test_assess_budget_and_rate_limit_return_429(client, env, reason):
    env.live_error["12002"] = AdapterUnavailable(reason, "limit")
    response = env.post(client)
    assert response.status_code == 429
    body = response.json()
    assert body["code"] == "BUDGET_EXHAUSTED"
    assert body["message"]


def test_assess_candidate_failure_does_not_fail_and_fog_is_optional(client, env, monkeypatch):
    def broken_between(from_code, to_code, date=None):
        env.counts["between"] += 1
        raise AdapterUnavailable("http_500", "boom")

    monkeypatch.setattr(railradar, "fetch_trains_between", broken_between)
    env.fog = FogObservation(
        airport="VIDP",
        visibility_m=500.0,
        temp_c=7.0,
        dew_point_c=6.5,
        observed_at=NOW,
    )
    response = env.post(client)
    assert response.status_code == 200
    decision = response.json()["decision"]
    assert decision["nextService"] is None
    assert decision["alternatives"] == []
    source_names = [src["name"] for src in decision["provenance"]["sources"]]
    assert any("Open-Meteo" in name for name in source_names)
