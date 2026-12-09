from concurrent.futures import ThreadPoolExecutor
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from api.main import app, validate_runtime_config
from api.routers import auth
from api.services import audit_store
from api.services.data_loader import CONFLICTS, FEATURES, RELIABILITY, RESOLVED


ADMIN_EMAIL = "admin@example.gov"
ADMIN_PASSWORD = "StrongAdminPass123!"


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("AUTH_DATABASE_PATH", str(tmp_path / "auth.sqlite3"))
    monkeypatch.setenv("AUDIT_DATABASE_PATH", str(tmp_path / "auth.sqlite3"))
    monkeypatch.setenv("AUTH_BOOTSTRAP_EMAIL", ADMIN_EMAIL)
    monkeypatch.setenv("AUTH_BOOTSTRAP_PASSWORD", ADMIN_PASSWORD)
    monkeypatch.setenv("AUTH_COOKIE_SECURE", "false")
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setattr(audit_store, "AUDIT_LOG", Path(tmp_path / "audit.csv"))
    with TestClient(app) as test_client:
        yield test_client


def sign_in(client, email=ADMIN_EMAIL, password=ADMIN_PASSWORD):
    return client.post("/auth/login", json={"email": email, "password": password})


def test_data_routes_require_authentication(client):
    assert client.get("/patients/summary").status_code == 401
    assert client.get("/conflicts/").status_code == 401
    assert client.get("/audit/stats").status_code == 401


def test_login_sets_http_only_cookie_and_rejects_bad_password(client):
    rejected_origin = client.post(
        "/auth/login",
        json={"email": ADMIN_EMAIL, "password": ADMIN_PASSWORD},
        headers={"Origin": "https://untrusted.example"},
    )
    assert rejected_origin.status_code == 403

    bad_login = sign_in(client, password="incorrect-password")
    assert bad_login.status_code == 401

    response = sign_in(client)
    assert response.status_code == 200
    assert response.json()["user"]["role"] == "admin"
    cookie = response.headers["set-cookie"].lower()
    assert "httponly" in cookie
    assert "samesite=strict" in cookie
    assert "access_token" not in response.json()

    assert client.get("/auth/me").json()["email"] == ADMIN_EMAIL
    assert client.get("/patients/summary").status_code == 200
    assert client.get("/health/live").json() == {"status": "ok"}
    ready = client.get("/health/ready").json()
    assert ready["status"] == "ready"
    assert ready["database_connected"] is True
    assert client.get("/health/live").headers["cache-control"] == "no-store"
    assert client.get("/health/live").headers["x-content-type-options"] == "nosniff"


def test_login_rate_limit_persists_and_expires(client, monkeypatch, tmp_path):
    monkeypatch.setattr(auth, "LOGIN_FAILURE_LIMIT", 2)
    assert sign_in(client, ADMIN_EMAIL, "WrongPassword123!").status_code == 401
    limited = sign_in(client, ADMIN_EMAIL, "WrongPassword123!")
    assert limited.status_code == 429
    assert int(limited.headers["retry-after"]) > 0
    assert sign_in(client).status_code == 429

    with sqlite3.connect(tmp_path / "auth.sqlite3") as connection:
        connection.execute(
            "UPDATE login_attempts SET blocked_until = ?",
            ((datetime.now(timezone.utc) - timedelta(seconds=1)).isoformat(),),
        )
    assert sign_in(client).status_code == 200


def test_production_configuration_rejects_insecure_defaults(monkeypatch, tmp_path):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("AUTH_COOKIE_SECURE", "false")
    monkeypatch.setenv("CORS_ORIGINS", "https://dashboard.example.org")
    monkeypatch.setenv("AUTH_DATABASE_PATH", str(tmp_path / "auth.sqlite3"))
    with pytest.raises(RuntimeError, match="AUTH_COOKIE_SECURE"):
        validate_runtime_config()

    monkeypatch.setenv("AUTH_COOKIE_SECURE", "true")
    monkeypatch.setenv("CORS_ORIGINS", "http://localhost:3000")
    with pytest.raises(RuntimeError, match="HTTPS"):
        validate_runtime_config()

    monkeypatch.setenv("CORS_ORIGINS", "https://dashboard.example.org")
    validate_runtime_config()


def test_production_responses_include_transport_security_headers(client, monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("AUTH_COOKIE_SECURE", "true")
    response = client.get("/health/live")
    assert response.headers["strict-transport-security"].startswith("max-age=")
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"


def test_analyst_can_read_but_cannot_resolve_or_manage_accounts(client):
    assert sign_in(client).status_code == 200
    created = client.post(
        "/auth/users",
        json={
            "email": "analyst@example.gov",
            "password": "StrongAnalystPass123!",
            "name": "Data Analyst",
            "role": "analyst",
        },
    )
    assert created.status_code == 201

    client.post("/auth/logout")
    assert sign_in(
        client, "analyst@example.gov", "StrongAnalystPass123!"
    ).status_code == 200

    assert client.get("/patients/summary").status_code == 200
    assert client.get("/audit/stats").status_code == 200
    assert client.post("/conflicts/resolve/not-a-patient", json={}).status_code == 403
    assert client.post(
        "/auth/users",
        json={
            "email": "other@example.gov",
            "password": "StrongOtherPass123!",
            "name": "Other",
            "role": "chw",
        },
    ).status_code == 403


def test_logout_and_admin_password_reset_revoke_sessions(client):
    assert sign_in(client).status_code == 200
    created = client.post(
        "/auth/users",
        json={
            "email": "clinician@example.gov",
            "password": "StrongClinicianPass123!",
            "name": "Clinical Reviewer",
            "role": "clinician",
        },
    )
    assert created.status_code == 201

    with TestClient(app) as clinician_client:
        assert sign_in(
            clinician_client, "clinician@example.gov", "StrongClinicianPass123!"
        ).status_code == 200
        reset = client.put(
            "/auth/users/clinician@example.gov/password",
            json={"new_password": "NewClinicianPass123!"},
        )
        assert reset.status_code == 200
        assert clinician_client.get("/auth/me").status_code == 401
        assert sign_in(
            clinician_client, "clinician@example.gov", "NewClinicianPass123!"
        ).status_code == 200
        clinician_client.post("/auth/logout")
        assert clinician_client.get("/auth/me").status_code == 401

    client.post("/auth/logout")
    assert client.get("/auth/me").status_code == 401


def test_role_permissions_match_staff_roles(client):
    assert sign_in(client).status_code == 200
    for role, email in (
        ("clinician", "clinician@example.gov"),
        ("chw", "chw@example.gov"),
    ):
        response = client.post(
            "/auth/users",
            json={
                "email": email,
                "password": "StrongRolePass123!",
                "name": role.title(),
                "role": role,
            },
        )
        assert response.status_code == 201

    with TestClient(app) as clinician_client:
        assert (
            sign_in(
                clinician_client, "clinician@example.gov", "StrongRolePass123!"
            ).status_code
            == 200
        )
        assert (
            clinician_client.post(
                "/conflicts/resolve/not-a-patient",
                json={
                    "decision": "accept_bayesian",
                    "reason": "No actual conflict is present.",
                },
            ).status_code
            == 404
        )

    with TestClient(app) as chw_client:
        assert (
            sign_in(chw_client, "chw@example.gov", "StrongRolePass123!").status_code
            == 200
        )
        assert chw_client.get("/patients/summary").status_code == 200
        assert chw_client.get("/audit/stats").status_code == 403
        assert chw_client.post("/conflicts/resolve/not-a-patient", json={}).status_code == 403


def test_review_queue_records_manual_decision_and_audit_reason(client):
    assert sign_in(client).status_code == 200
    patient_id = CONFLICTS.loc[
        CONFLICTS["conflict_types"].astype(str).str.contains(
            "haemoglobin_conflict", regex=False
        ),
        "patient_id",
    ].iloc[0]

    queue = client.get("/conflicts/review-queue", params={"search": patient_id})
    assert queue.status_code == 200
    assert patient_id in {row["patient_id"] for row in queue.json()["records"]}
    resolved_row = RESOLVED[RESOLVED["patient_id"].astype(str) == patient_id]
    if not resolved_row.empty and resolved_row.iloc[0]["haemoglobin_gdl"] == resolved_row.iloc[0]["haemoglobin_gdl"]:
        detail_before_override = client.get(f"/conflicts/{patient_id}").json()
        assert detail_before_override["resolved_values"]["haemoglobin_gdl"] == resolved_row.iloc[0]["haemoglobin_gdl"]
        haemoglobin_conflict = next(
            field for field in detail_before_override["conflicting_values"]
            if field["field"] == "haemoglobin_gdl"
        )
        assert haemoglobin_conflict["dataset_value"] == resolved_row.iloc[0]["haemoglobin_gdl"]

    missing_reason = client.post(
        f"/conflicts/resolve/{patient_id}",
        json={"decision": "manual_override", "reason": "checked", "overrides": {"haemoglobin": 11.2}},
    )
    assert missing_reason.status_code == 422

    invalid_field = client.post(
        f"/conflicts/resolve/{patient_id}",
        json={
            "decision": "manual_override",
            "reason": "Verified with a new lab report.",
            "overrides": {"weight": 54.0},
        },
    )
    assert invalid_field.status_code == 422

    decision = client.post(
        f"/conflicts/resolve/{patient_id}",
        json={
            "decision": "manual_override",
            "reason": "Verified with a new lab report.",
            "overrides": {"haemoglobin": 11.2},
        },
    )
    assert decision.status_code == 200
    assert decision.json()["resolution_method"] == "Manual Override"

    records = client.get("/audit/resolved").json()["records"]
    reviewed = next(record for record in records if record["patient_id"] == patient_id)
    assert reviewed["resolved_by"] == ADMIN_EMAIL
    assert reviewed["reason"] == "Verified with a new lab report."
    assert reviewed["manual_overrides"] == {"haemoglobin": 11.2}
    detail = client.get(f"/conflicts/{patient_id}").json()
    assert detail["resolved_values"]["haemoglobin"] == 11.2
    assert detail["review_decision"]["reason"] == "Verified with a new lab report."
    assert patient_id not in {
        row["patient_id"]
        for row in client.get(
            "/conflicts/review-queue", params={"search": patient_id}
        ).json()["records"]
    }

    duplicate = client.post(
        f"/conflicts/resolve/{patient_id}",
        json={
            "decision": "accept_bayesian",
            "reason": "Duplicate review should not overwrite.",
        },
    )
    assert duplicate.status_code == 409


def test_accepting_proposed_values_does_not_require_a_reason(client):
    assert sign_in(client).status_code == 200
    patient_id = CONFLICTS.loc[
        CONFLICTS["conflict_types"].astype(str).str.contains(
            "haemoglobin_conflict", regex=False
        ),
        "patient_id",
    ].iloc[0]

    response = client.post(
        f"/conflicts/resolve/{patient_id}",
        json={"decision": "accept_bayesian"},
    )

    assert response.status_code == 200
    reviewed = next(
        record
        for record in client.get("/audit/resolved").json()["records"]
        if record["patient_id"] == patient_id
    )
    assert reviewed["reason"] == ""
    assert reviewed["resolution_method"] == "Bayesian Accepted"


def test_user_can_change_own_password(client):
    assert sign_in(client).status_code == 200
    changed = client.put(
        "/auth/me/password",
        json={
            "current_password": ADMIN_PASSWORD,
            "new_password": "NewStrongAdminPass123!",
        },
    )
    assert changed.status_code == 200
    assert client.get("/auth/me").status_code == 401
    assert sign_in(client, password="NewStrongAdminPass123!").status_code == 200


def test_idle_session_expires(client, tmp_path, monkeypatch):
    assert sign_in(client).status_code == 200
    database_path = tmp_path / "auth.sqlite3"
    expired = (datetime.now(timezone.utc) - timedelta(minutes=1)).isoformat()
    with sqlite3.connect(database_path) as connection:
        connection.execute("UPDATE sessions SET expires_at = ?", (expired,))

    assert client.get("/auth/me").status_code == 401


def test_patient_detail_notifications_quality_and_analytics_endpoints(client):
    assert sign_in(client).status_code == 200
    patient_id = str(FEATURES.iloc[0]["patient_id"])

    detail = client.get(f"/patients/{patient_id}")
    assert detail.status_code == 200
    assert detail.json()["patient_id"] == patient_id
    assert "sources" in detail.json()
    assert "timeline" in detail.json()
    assert "signals" in detail.json()["explainability"]
    assert "true_high_risk_reason" not in detail.json()["feature_values"]

    notifications = client.get("/patients/notifications")
    assert notifications.status_code == 200
    assert "outstanding_conflicts" in notifications.json()
    quality = client.get("/patients/data-quality")
    assert quality.status_code == 200
    assert "missing_source_field_rows" in quality.json()
    assert quality.json()["missing_by_field"]

    breakdown = client.get("/conflicts/breakdown")
    assert breakdown.status_code == 200
    assert sum(item["count"] for item in breakdown.json()["by_field_count"]) == breakdown.json()["active_conflicts"]
    assert client.get("/conflicts/count").json()["count"] == breakdown.json()["active_conflicts"]
    assert breakdown.json()["by_district"]
    assert breakdown.json()["by_conflict_type"]

    stats = client.get("/audit/stats").json()
    assert stats["total_resolved"] + stats["manual_pending"] == stats["with_conflicts"]
    assert stats["audit_records"] == stats["total_resolved"] + stats["historical_records"]
    assert stats["audit_records"] == stats["manual_resolved"] + stats["auto_resolved"]

    trends = client.get("/audit/trends")
    assert trends.status_code == 200
    assert len(trends.json()["months"]) == 12
    assert all("manual_overrides" in item for item in trends.json()["months"])
    loaded_data = client.get("/audit/pipeline").json()
    assert len(loaded_data["loaded_artifacts"]) == 4
    assert all(item["rows"] > 0 for item in loaded_data["loaded_artifacts"])

    source_weights = client.get("/reliability/").json()
    assert source_weights
    assert all("records" in row and row["records"] > 0 for row in source_weights)
    assert sum(row["records"] for row in source_weights) == len(RELIABILITY)


def test_child_immunization_conflict_detail_handles_missing_resolved_row(client):
    assert sign_in(client).status_code == 200
    patient_id = "C02553"
    response = client.get(f"/conflicts/{patient_id}")

    assert response.status_code == 200
    detail = response.json()
    assert detail["domain"] == "child"
    assert detail["conflicting_values"][0]["field"] == "dpt3_given"
    assert detail["conflicting_values"][0]["dataset_value"] == 1
    assert all(
        source["value"] in (0, 1, None)
        for source in detail["conflicting_values"][0]["sources"]
    )
    assert detail["resolved_values"].get("haemoglobin") is None
    assert detail["risk_assessment"]["status"] == "pending_review"
    assert detail["risk_score"] is None


def test_child_final_values_and_post_resolution_risk_are_domain_specific(client):
    assert sign_in(client).status_code == 200
    patient_id = "C02061"

    before = client.get(f"/conflicts/{patient_id}").json()
    assert before["resolved_values"]["weight_child_kg"] == 20.6
    assert before["resolved_values"]["height_cm"] == 116.55
    assert before["sources"][0]["values"]["weight_child_kg"] == 20.8
    assert before["sources"][0]["values"]["height_cm"] == 117.3
    assert before["conflicting_values"][0]["sources"][0]["value"] == 20.8
    assert "identity_mismatch_sources" not in before
    assert before["risk_assessment"]["status"] == "pending_review"
    assert before["risk_assessment"]["score"] is None
    before_list = client.get("/patients/", params={"search": patient_id}).json()["records"]
    before_row = next(record for record in before_list if record["patient_id"] == patient_id)
    assert before_row["risk_assessment_status"] == "pending_review"
    assert before_row["risk_score"] is None

    decision = client.post(
        f"/conflicts/resolve/{patient_id}",
        json={
            "decision": "manual_override",
            "reason": "Verified against the updated vaccination register.",
            "overrides": {"immunization_pentavalent_given": "no"},
        },
    )
    assert decision.status_code == 200

    after = client.get(f"/conflicts/{patient_id}").json()
    assert after["resolved_values"]["pentavalent_given"] == "no"
    assert after["risk_assessment"]["status"] == "assessed"
    assert after["risk_assessment"]["score_type"] == "child_risk_score"
    assert after["risk_assessment"]["score"] == 1
    assert after["risk_assessment"]["flagged_high"] is False
    after_list = client.get("/patients/", params={"search": patient_id}).json()["records"]
    after_row = next(record for record in after_list if record["patient_id"] == patient_id)
    assert after_row["risk_assessment_status"] == "assessed"
    assert after_row["risk_score_type"] == "child_risk_score"
    assert after_row["risk_score"] == 1

    patient = client.get(f"/patients/{patient_id}").json()
    assert patient["resolved_values"]["weight_child_kg"] == 20.6
    assert patient["resolved_values"]["pentavalent_given"] == "no"
    assert patient["explainability"]["status"] == "assessed"

    summary = client.get("/patients/summary").json()
    assert (
        summary["high_risk_patients"]
        + summary["normal_patients"]
        + summary["risk_not_assessed_patients"]
        == summary["total_patients"]
    )


def test_manual_override_recalculates_resource_priority_score(client):
    assert sign_in(client).status_code == 200
    patient_id = "C02903"
    response = client.post(
        f"/conflicts/resolve/{patient_id}",
        json={
            "decision": "manual_override",
            "reason": "Updated measurement confirmed during field follow-up.",
            "overrides": {"muac": 10.0},
        },
    )
    assert response.status_code == 200

    detail = client.get(f"/conflicts/{patient_id}").json()
    assert detail["risk_assessment"]["status"] == "assessed"
    assert detail["risk_assessment"]["score"] == 5
    assert detail["risk_assessment"]["flagged_high"] is True
    assert any(
        signal["key"] == "severe_acute_malnutrition"
        for signal in detail["risk_assessment"]["signals"]
    )

    high_risk = client.get(
        "/patients/high-risk", params={"search": patient_id}
    ).json()["records"]
    assert any(
        row["patient_id"] == patient_id
        and row["risk_score"] == 5
        and row["predicted_high_risk"] == 1
        for row in high_risk
    )


def test_sensitive_exports_are_role_protected(client):
    assert sign_in(client).status_code == 200
    assert client.get("/patients/export.csv").status_code == 200
    assert client.get("/audit/export.csv").status_code == 200

    client.post("/auth/users", json={
        "email": "chw@example.gov",
        "password": "StrongRolePass123!",
        "name": "Community Worker",
        "role": "chw",
    })
    client.post("/auth/logout")
    assert sign_in(client, "chw@example.gov", "StrongRolePass123!").status_code == 200
    assert client.get("/patients/export.csv").status_code == 403
    assert client.get("/audit/export.csv").status_code == 403
    assert client.get("/admin/reference-data").status_code == 403


def test_admin_role_changes_are_audited_and_revoke_sessions(client):
    assert sign_in(client).status_code == 200
    assert client.post("/auth/users", json={
        "email": "clinician@example.gov",
        "password": "StrongClinicianPass123!",
        "name": "Clinical Reviewer",
        "role": "clinician",
    }).status_code == 201
    with TestClient(app) as clinician_client:
        assert sign_in(
            clinician_client, "clinician@example.gov", "StrongClinicianPass123!"
        ).status_code == 200
        changed = client.put("/auth/users/clinician@example.gov", json={
            "name": "Data Reviewer",
            "role": "analyst",
        })
        assert changed.status_code == 200
        assert clinician_client.get("/auth/me").status_code == 401
    events = client.get("/auth/admin-audit").json()
    assert any(event["action"] == "updated_user" for event in events)
    assert client.put("/auth/users/admin@example.gov", json={
        "name": "System Administrator",
        "role": "analyst",
    }).status_code == 400


def test_legacy_audit_csv_is_imported_once(client, tmp_path, monkeypatch):
    legacy_csv = tmp_path / "legacy-audit.csv"
    legacy_csv.write_text(
        "patient_id,name,district,conflict_types,resolution_method,resolved_by,resolved_at\n"
        "LEGACY01,Example Patient,Demo District,haemoglobin_conflict,Bayesian Accepted,Legacy Reviewer,2026-01-02T03:04:05Z\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(audit_store, "AUDIT_LOG", legacy_csv)

    audit_store.init_audit_store()
    audit_store.init_audit_store()
    records = audit_store.read_audit_log()
    assert len(records[records["patient_id"] == "LEGACY01"]) == 1
    assert records.loc[records["patient_id"] == "LEGACY01", "manual_overrides"].iloc[0] == "{}"


def test_concurrent_review_writes_are_transactionally_unique(client):
    record = {
        "patient_id": "TRANSACTION-TEST",
        "name": "Synthetic Test Record",
        "district": "Test",
        "conflict_types": "haemoglobin_conflict",
        "resolution_method": "Manual Override",
        "resolved_by": ADMIN_EMAIL,
        "resolved_at": datetime.now(timezone.utc).isoformat(),
        "reason": "Synthetic concurrency test",
        "manual_overrides": "{}",
    }

    def save_review():
        try:
            audit_store.append_resolution(record)
            return "saved"
        except ValueError:
            return "duplicate"

    with ThreadPoolExecutor(max_workers=2) as executor:
        results = list(executor.map(lambda _: save_review(), range(2)))
    assert sorted(results) == ["duplicate", "saved"]
