import pytest
from fastapi.testclient import TestClient

from app import assess as assess_mod
from app.adapters import railradar
from app.main import app

ENV_TO_CLEAR = (
    "ALLOWED_ORIGINS",
    "RAILRADAR_KEY",
    "RAILRADAR_MONTHLY_BUDGET",
    "RAILRADAR_PER_MINUTE_BUDGET",
    "RAILRADAR_CACHE_TTL_SEC",
    "RAILRADAR_SCHEDULE_TTL_SEC",
    "ASSESS_TTL_SEC",
)


@pytest.fixture()
def client(monkeypatch):
    for name in ENV_TO_CLEAR:
        monkeypatch.delenv(name, raising=False)
    assess_mod.reset_state()
    railradar.reset_client()
    with TestClient(app) as test_client:
        yield test_client
    railradar.reset_client()
    assess_mod.reset_state()


def test_health_shape_without_and_with_key(client, monkeypatch):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "engineVersion": "1.0.0",
        "liveConfigured": False,
    }

    monkeypatch.setenv("RAILRADAR_KEY", "SECRETVALUE")
    body = client.get("/api/health").json()
    assert body == {
        "ok": True,
        "engineVersion": "1.0.0",
        "liveConfigured": True,
    }
    assert "SECRETVALUE" not in str(body)


def test_meta_shape_budget_and_used(client, monkeypatch):
    response = client.get("/api/meta")
    assert response.status_code == 200
    assert response.json() == {
        "ok": True,
        "engineVersion": "1.0.0",
        "liveConfigured": False,
        "monthlyBudget": 450,
        "used": 0,
    }

    monkeypatch.setenv("RAILRADAR_KEY", "SECRETVALUE")
    monkeypatch.setenv("RAILRADAR_MONTHLY_BUDGET", "123")
    body = client.get("/api/meta").json()
    assert body["liveConfigured"] is True
    assert body["monthlyBudget"] == 123
    assert body["used"] == 0
    assert "SECRETVALUE" not in str(body)


def test_cors_headers_on_200_404_405_422_500_and_options(client, monkeypatch):
    ok = client.get("/api/health")
    assert ok.status_code == 200
    assert ok.headers["access-control-allow-origin"] == "*"
    assert ok.headers["access-control-allow-methods"] == "GET, POST, DELETE, OPTIONS"
    assert "Content-Type" in ok.headers["access-control-allow-headers"]
    assert "access-control-allow-credentials" not in ok.headers
    assert "access-control-expose-headers" not in ok.headers

    missing = client.get("/api/does-not-exist")
    assert missing.status_code == 404
    assert missing.json() == {"code": "NOT_FOUND", "message": "Not found."}
    assert missing.headers["access-control-allow-origin"] == "*"

    method = client.put("/api/health")
    assert method.status_code == 405
    assert method.json()["code"] == "METHOD_NOT_ALLOWED"
    assert method.headers["access-control-allow-origin"] == "*"

    invalid = client.post("/api/assess", json={"legs": []})
    assert invalid.status_code == 422
    assert invalid.json()["code"] == "VALIDATION_ERROR"
    assert invalid.headers["access-control-allow-origin"] == "*"

    def boom():
        raise RuntimeError("secret detail that must not leak")

    monkeypatch.setattr("app.api.routes.railradar.monthly_usage", boom)
    failed = client.get("/api/meta")
    assert failed.status_code == 500
    assert failed.json() == {"code": "INTERNAL", "message": "Internal server error."}
    assert "secret detail" not in failed.text
    assert failed.headers["access-control-allow-origin"] == "*"

    preflight = client.options(
        "/api/assess",
        headers={
            "Origin": "https://web.example",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert preflight.status_code == 204
    assert preflight.headers["access-control-allow-origin"] == "*"
    assert preflight.headers["access-control-allow-methods"] == "GET, POST, DELETE, OPTIONS"
    assert preflight.content == b""


def test_locked_cors_echoes_only_allowed_origins(client, monkeypatch):
    monkeypatch.setenv("ALLOWED_ORIGINS", "https://allowed.example, https://two.example")

    allowed = client.get("/api/health", headers={"Origin": "https://allowed.example"})
    assert allowed.headers["access-control-allow-origin"] == "https://allowed.example"
    assert allowed.headers["vary"] == "Origin"

    evil = client.get("/api/health", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in evil.headers
    assert evil.status_code == 200

    evil_preflight = client.options("/api/assess", headers={"Origin": "https://evil.example"})
    assert evil_preflight.status_code == 204
    assert "access-control-allow-origin" not in evil_preflight.headers

    ok_preflight = client.options("/api/assess", headers={"Origin": "https://two.example"})
    assert ok_preflight.headers["access-control-allow-origin"] == "https://two.example"
    assert ok_preflight.headers["vary"] == "Origin"


def test_validation_error_shape_for_malformed_json(client):
    response = client.post(
        "/api/assess",
        content=b"{not-json",
        headers={"content-type": "application/json"},
    )
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "INVALID_JSON"
    assert body["field"] == "body"
    assert body["message"]
    assert response.headers["access-control-allow-origin"] == "*"
