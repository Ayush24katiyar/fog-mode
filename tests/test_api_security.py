import logging

import pytest
from fastapi.testclient import TestClient

from app import assess as assess_mod
from app.adapters import railradar
from app.adapters.errors import AdapterUnavailable
from app.main import app

SECRET = "SECRETVALUE-RAILRADAR-98765"


@pytest.fixture()
def client(monkeypatch, caplog):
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
    caplog.set_level(logging.DEBUG)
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


def test_railradar_key_never_appears_in_responses_or_logs(client, monkeypatch, caplog):
    monkeypatch.setenv("RAILRADAR_KEY", SECRET)
    responses = [client.get("/api/health"), client.get("/api/meta")]

    def fail_schedule(train_no):
        raise AdapterUnavailable("http_500", SECRET)

    monkeypatch.setattr(railradar, "fetch_train_schedule", fail_schedule)
    responses.append(client.post("/api/assess", json=_payload()))
    assert responses[-1].status_code == 502

    for response in responses:
        assert SECRET not in response.text, response.request.url
    assert SECRET not in caplog.text

    def boom(payload, now=None):
        raise RuntimeError(f"boom {SECRET}")

    monkeypatch.setattr(assess_mod, "assess", boom)
    crashed = client.post("/api/assess", json=_payload())
    assert crashed.status_code == 500
    assert crashed.json() == {"code": "INTERNAL", "message": "Internal server error."}
    assert SECRET not in crashed.text
    assert SECRET not in caplog.text


def test_user_text_is_validated_and_not_echoed(client, monkeypatch):
    monkeypatch.setenv("RAILRADAR_KEY", SECRET)
    payload = _payload()
    payload["legs"][0]["trainNo"] = "<script>alert(1)</script>"
    response = client.post("/api/assess", json=payload)
    assert response.status_code == 422
    assert response.headers["content-type"].startswith("application/json")
    body = response.json()
    assert body["code"] == "VALIDATION_ERROR"
    assert body["field"] == "legs[0].trainNo"
    assert "<script>" not in response.text
    assert SECRET not in response.text


def test_huge_inputs_are_rejected_with_bounded_messages(client):
    payload = _payload()
    payload["legs"][0]["trainNo"] = "9" * 5000
    response = client.post("/api/assess", json=payload)
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "VALIDATION_ERROR"
    assert len(body["message"]) < 200

    huge_body = b'{"legs": "' + b"x" * 100000 + b'"}'
    response = client.post(
        "/api/assess", content=huge_body, headers={"content-type": "application/json"}
    )
    assert response.status_code == 422
    assert len(response.json()["message"]) < 300
