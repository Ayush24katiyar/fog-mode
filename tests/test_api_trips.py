import pytest
from fastapi.testclient import TestClient

from app import assess as assess_mod
from app.adapters import railradar
from app.main import app


@pytest.fixture()
def client(monkeypatch):
    for name in (
        "RAILRADAR_KEY",
        "ALLOWED_ORIGINS",
        "RAILRADAR_MONTHLY_BUDGET",
        "RAILRADAR_PER_MINUTE_BUDGET",
        "ASSESS_TTL_SEC",
    ):
        monkeypatch.delenv(name, raising=False)
    assess_mod.reset_state()
    railradar.reset_client()
    with TestClient(app) as test_client:
        yield test_client
    railradar.reset_client()
    assess_mod.reset_state()


def _payload():
    return {
        "legs": [
            {"trainNo": "12952", "from": "GZB", "to": "NDLS", "date": "2026-12-29"},
            {"trainNo": "12002", "from": "NDLS", "to": "BPL", "date": "2026-12-29"},
        ]
    }


def test_missing_and_malformed_body_are_422(client):
    missing = client.post("/api/assess")
    assert missing.status_code == 422
    assert missing.json()["code"] in ("VALIDATION_ERROR", "INVALID_JSON")

    malformed = client.post(
        "/api/assess", content=b"{bad", headers={"content-type": "application/json"}
    )
    assert malformed.status_code == 422
    assert malformed.json()["code"] == "INVALID_JSON"

    not_object = client.post("/api/assess", json=["not", "an", "object"])
    assert not_object.status_code == 422
    body = not_object.json()
    assert body["code"] == "VALIDATION_ERROR"
    assert body["field"] == "body"


VALIDATION_CASES = [
    ("missing_legs", lambda p: p.pop("legs"), "legs", "VALIDATION_ERROR"),
    ("one_leg", lambda p: p.update({"legs": p["legs"][:1]}), "legs", "VALIDATION_ERROR"),
    ("three_legs", lambda p: p["legs"].append(p["legs"][0]), "legs", "VALIDATION_ERROR"),
    ("leg_not_object", lambda p: p.update({"legs": ["x", p["legs"][1]]}), "legs[0]", "VALIDATION_ERROR"),
    ("missing_train1", lambda p: p["legs"][0].pop("trainNo"), "legs[0].trainNo", "VALIDATION_ERROR"),
    ("missing_train2", lambda p: p["legs"][1].update({"trainNo": " "}), "legs[1].trainNo", "VALIDATION_ERROR"),
    ("bad_train1", lambda p: p["legs"][0].update({"trainNo": "<script>"}), "legs[0].trainNo", "VALIDATION_ERROR"),
    ("huge_train", lambda p: p["legs"][0].update({"trainNo": "9" * 5000}), "legs[0].trainNo", "VALIDATION_ERROR"),
    ("missing_from", lambda p: p["legs"][0].update({"from": ""}), "legs[0].from", "VALIDATION_ERROR"),
    ("bad_from", lambda p: p["legs"][0].update({"from": "A B"}), "legs[0].from", "VALIDATION_ERROR"),
    ("missing_to", lambda p: p["legs"][0].update({"to": ""}), "legs[0].to", "VALIDATION_ERROR"),
    ("missing_from2", lambda p: p["legs"][1].update({"from": ""}), "legs[1].from", "VALIDATION_ERROR"),
    ("missing_to2", lambda p: p["legs"][1].update({"to": " "}), "legs[1].to", "VALIDATION_ERROR"),
    ("bad_date", lambda p: p["legs"][0].update({"date": "29-12-2026"}), "legs[0].date", "VALIDATION_ERROR"),
    ("invalid_calendar_date", lambda p: p["legs"][1].update({"date": "2026-02-30"}), "legs[1].date", "VALIDATION_ERROR"),
    ("same_station_leg1", lambda p: p["legs"][0].update({"to": "GZB"}), "legs[0].to", "VALIDATION_ERROR"),
    ("change_mismatch", lambda p: p["legs"][1].update({"from": "GZB"}), "legs[1].from", "VALIDATION_ERROR"),
    ("same_station_leg2", lambda p: p["legs"][1].update({"to": "NDLS"}), "legs[1].to", "VALIDATION_ERROR"),
    ("same_train", lambda p: p["legs"][1].update({"trainNo": "12952"}), "legs[1].trainNo", "VALIDATION_ERROR"),
    ("force_not_bool", lambda p: p.update({"force": "yes"}), "force", "VALIDATION_ERROR"),
]


@pytest.mark.parametrize(
    ("mutate", "field", "code"),
    [case[1:] for case in VALIDATION_CASES],
    ids=[case[0] for case in VALIDATION_CASES],
)
def test_assess_validation_errors(client, mutate, field, code):
    payload = _payload()
    mutate(payload)
    response = client.post("/api/assess", json=payload)
    assert response.status_code == 422
    body = response.json()
    assert body["field"] == field
    assert body["code"] == code
    assert isinstance(body["message"], str) and body["message"]
    assert len(body["message"]) < 300
    assert response.headers["access-control-allow-origin"] == "*"


def test_assess_date_order_is_impossible_connection(client):
    payload = _payload()
    payload["legs"][1]["date"] = "2026-12-28"
    response = client.post("/api/assess", json=payload)
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "IMPOSSIBLE_CONNECTION"
    assert body["field"] == "legs[1].date"


def test_assess_huge_inputs_are_bounded(client):
    payload = _payload()
    payload["legs"][0]["trainNo"] = "9" * 5000
    response = client.post("/api/assess", json=payload)
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "VALIDATION_ERROR"
    assert len(body["message"]) < 200

    payload = _payload()
    payload["legs"][0]["from"] = "X" * 5000
    response = client.post("/api/assess", json=payload)
    assert response.status_code == 422
    assert len(response.json()["message"]) < 200
