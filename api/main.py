import ipaddress
import os
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from api.services.data_loader import CONFLICTS, FEATURES, RELIABILITY
from api.routers import (
    admin,
    auth,
    patients,
    conflicts,
    reliability,
    audit
)
from api.routers.auth import auth_store_ready, init_auth_store
from api.services.audit_store import audit_store_ready, init_audit_store


def validate_runtime_config() -> None:
    if os.environ.get("APP_ENV", "development").strip().lower() not in {
        "production", "prod",
    }:
        return

    if os.environ.get("AUTH_COOKIE_SECURE", "true").strip().lower() in {
        "0", "false", "no",
    }:
        raise RuntimeError("AUTH_COOKIE_SECURE must be true in production")

    configured_origins = os.environ.get("CORS_ORIGINS", "").strip()
    origins = {origin.strip() for origin in configured_origins.split(",") if origin.strip()}
    if not origins or "*" in origins:
        raise RuntimeError(
            "Production CORS_ORIGINS must list explicit HTTPS dashboard origins"
        )
    for origin in origins:
        parsed_origin = urlsplit(origin)
        hostname = parsed_origin.hostname or ""
        try:
            is_loopback = ipaddress.ip_address(hostname).is_loopback
        except ValueError:
            is_loopback = hostname == "localhost" or hostname.endswith(".localhost")
        if (
            parsed_origin.scheme != "https"
            or not parsed_origin.netloc
            or is_loopback
            or parsed_origin.username
            or parsed_origin.password
            or parsed_origin.path not in ("", "/")
            or parsed_origin.query
            or parsed_origin.fragment
        ):
            raise RuntimeError(
                "Production CORS_ORIGINS must contain only HTTPS origins without paths"
            )

    database_path = os.environ.get("AUTH_DATABASE_PATH", "").strip()
    if not database_path or not Path(database_path).is_absolute():
        raise RuntimeError(
            "Production AUTH_DATABASE_PATH must be an explicit absolute path on persistent storage"
        )
    audit_database_path = os.environ.get("AUDIT_DATABASE_PATH", database_path).strip()
    if not Path(audit_database_path).is_absolute():
        raise RuntimeError(
            "Production AUDIT_DATABASE_PATH must be absolute when configured"
        )

    bootstrap_email = os.environ.get("AUTH_BOOTSTRAP_EMAIL", "").strip()
    bootstrap_password = os.environ.get("AUTH_BOOTSTRAP_PASSWORD", "")
    if bool(bootstrap_email) != bool(bootstrap_password):
        raise RuntimeError(
            "Set both AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD"
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    validate_runtime_config()
    init_auth_store()
    init_audit_store()
    yield


app = FastAPI(
    title="Maternal Health Conflict Resolution API",
    lifespan=lifespan,
)
allowed_origins = [
    origin.strip()
    for origin in os.environ.get(
        "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
    ).split(",")
    if origin.strip()
]
if "*" in allowed_origins:
    raise RuntimeError("CORS_ORIGINS must list explicit origins when cookies are enabled")
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = (
        "camera=(), microphone=(), geolocation=()"
    )
    if (
        os.environ.get("APP_ENV", "development").strip().lower()
        in {"production", "prod"}
        and os.environ.get("AUTH_COOKIE_SECURE", "true").strip().lower()
        not in {"0", "false", "no"}
    ):
        response.headers["Strict-Transport-Security"] = (
            "max-age=31536000; includeSubDomains"
        )
    return response
app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(
    patients.router
)

app.include_router(
    conflicts.router
)

app.include_router(
    reliability.router
)

app.include_router(
    audit.router
)


@app.get("/")
def home():

    return {
        "message":
        "Maternal Health API Running"
    }


@app.get("/health/live", tags=["Health"])
def liveness():
    return {"status": "ok"}


@app.get("/health/ready", tags=["Health"])
def readiness():
    required_columns = (
        (FEATURES, {"patient_id", "predicted_high_risk"}),
        (CONFLICTS, {"patient_id", "conflict_types"}),
        (RELIABILITY, {"patient_id", "cadre", "source_reliability"}),
    )
    if any(not len(frame) or not columns.issubset(frame.columns) for frame, columns in required_columns):
        raise HTTPException(status_code=503, detail="Required dataset artifacts are unavailable")
    try:
        database_ready = auth_store_ready() and audit_store_ready()
    except sqlite3.Error as error:
        raise HTTPException(status_code=503, detail="Application database is not ready") from error
    if not database_ready:
        raise HTTPException(status_code=503, detail="Application database is not ready")
    return {"status": "ready", "datasets_loaded": True, "database_connected": True}