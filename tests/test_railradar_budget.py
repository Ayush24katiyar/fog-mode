import httpx
import pytest
from conftest import T0

from app.adapters.errors import AdapterUnavailable
from app.adapters.railradar import RailRadarClient

LIVE_PAYLOAD = {
    "success": True,
    "data": {
        "trainNumber": "12952",
        "lastUpdatedAt": "2026-12-20T05:48:00+05:30",
        "delayMinutes": 0,
        "isLive": True,
        "route": [],
        "exceptions": [],
    },
    "meta": {},
}

SCHEDULE_PAYLOAD = {
    "success": True,
    "data": {
        "train": {"number": "12952", "name": "Rajdhani"},
        "route": [
            {
                "sequence": 1,
                "station": {"code": "GZB", "name": "Ghaziabad"},
                "arrival": "05:35",
                "arrivalDay": 1,
                "departure": "05:40",
                "departureDay": 1,
                "platform": "3",
                "isHalt": True,
            }
        ],
    },
    "meta": {},
}


def _client(requests, clock, **kwargs):
    def handle(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        if request.url.path == "/v1/trains/12952":
            return httpx.Response(200, json=SCHEDULE_PAYLOAD)
        return httpx.Response(200, json=LIVE_PAYLOAD)

    return RailRadarClient(
        key="k",
        base_url="https://api.example.test",
        transport=httpx.MockTransport(handle),
        now_fn=lambda: clock["now"],
        **kwargs,
    )


def test_monthly_budget_caps_calls_and_resets_next_ist_month():
    requests = []
    clock = {"now": T0}
    client = _client(requests, clock, monthly_budget=2, per_minute_budget=10)

    client.fetch_train_live("12952")
    client.fetch_train_live("12953")
    assert len(requests) == 2
    assert client.monthly_used() == 2

    with pytest.raises(AdapterUnavailable) as info:
        client.fetch_train_live("12954")
    assert info.value.reason == "monthly_budget_exhausted"
    assert len(requests) == 2

    clock["now"] = T0 + 12 * 86400  # next IST month (Jan 1)
    assert client.monthly_used() == 0
    client.fetch_train_live("12954")
    assert len(requests) == 3


def test_per_minute_cap_resets_next_minute():
    requests = []
    clock = {"now": T0}
    client = _client(requests, clock, per_minute_budget=2, monthly_budget=100)

    client.fetch_train_live("12952")
    client.fetch_train_live("12953")
    with pytest.raises(AdapterUnavailable) as info:
        client.fetch_train_live("12954")
    assert info.value.reason == "rate_limit"
    assert len(requests) == 2

    clock["now"] = T0 + 60
    client.fetch_train_live("12954")
    assert len(requests) == 3


def test_cache_hits_do_not_consume_budget_and_ttls_are_per_call():
    requests = []
    clock = {"now": T0}
    client = _client(
        requests,
        clock,
        monthly_budget=10,
        per_minute_budget=1,
        cache_ttl_sec=60,
        schedule_ttl_sec=86400,
    )

    client.fetch_train_live("12952")
    assert len(requests) == 1
    # Cached live call does not consume the per-minute token.
    client.fetch_train_live("12952")
    assert len(requests) == 1

    clock["now"] = T0 + 61  # live cache expired, but minute changed too
    client.fetch_train_live("12952")
    assert len(requests) == 2

    # Schedule call uses the longer schedule TTL override.
    clock["now"] = T0 + 120
    client.fetch_train_schedule("12952")
    assert len(requests) == 3
    clock["now"] = T0 + 120 + 3600
    client.fetch_train_schedule("12952")
    assert len(requests) == 3
    clock["now"] = T0 + 120 + 86401
    client.fetch_train_schedule("12952")
    assert len(requests) == 4
