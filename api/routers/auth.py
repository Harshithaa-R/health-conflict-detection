import base64
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Iterator

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel, Field

router = APIRouter(prefix="/auth", tags=["auth"])

ROLES = ("admin", "clinician", "analyst", "chw")
SESSION_COOKIE = "healthsync_session"
IDLE_TIMEOUT = timedelta(minutes=30)
MAX_SESSION_AGE = timedelta(hours=12)
PASSWORD_ITERATIONS = 310_000
LOGIN_FAILURE_LIMIT = 8
LOGIN_FAILURE_WINDOW = timedelta(minutes=15)
LOGIN_BLOCK_DURATION = timedelta(minutes=15)
EMAIL_PATTERN = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
_DUMMY_SALT = b"health-conflict-login-dummy"


class LoginRequest(BaseModel):
    email: str
    password: str = Field(min_length=1, max_length=128)


class CreateUserRequest(BaseModel):
    email: str
    password: str = Field(min_length=12, max_length=128)
    name: str = Field(min_length=1, max_length=120)
    role: str


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)


class ResetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=12, max_length=128)


class UpdateUserRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    role: str


class UserOut(BaseModel):
    email: str
    name: str
    role: str


class LoginOut(BaseModel):
    user: UserOut


def _database_path() -> Path:
    configured = Path(os.environ.get("AUTH_DATABASE_PATH", "data/auth.sqlite3"))
    if not configured.is_absolute():
        configured = Path(__file__).resolve().parents[2] / configured
    return configured


@contextmanager
def _database() -> Iterator[sqlite3.Connection]:
    path = _database_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(path, timeout=5)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    finally:
        connection.close()


def _normalise_email(email: str) -> str:
    value = email.strip().lower()
    if len(value) > 254 or not EMAIL_PATTERN.fullmatch(value):
        raise HTTPException(status_code=422, detail="Enter a valid email address")
    return value


def _password_digest(password: str, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PASSWORD_ITERATIONS
    )


_DUMMY_HASH = _password_digest("not-a-real-password", _DUMMY_SALT)


def _record_admin_action(
    connection: sqlite3.Connection, actor: str, action: str, target: str
) -> None:
    connection.execute(
        "INSERT INTO admin_audit (actor_email, action, target_email, created_at) VALUES (?, ?, ?, ?)",
        (actor, action, target, datetime.now(timezone.utc).isoformat()),
    )


def _hash_password(password: str) -> tuple[str, str]:
    salt = secrets.token_bytes(16)
    digest = _password_digest(password, salt)
    return (
        base64.b64encode(salt).decode("ascii"),
        base64.b64encode(digest).decode("ascii"),
    )


def _verify_password(password: str, salt: str, expected_hash: str) -> bool:
    actual = _password_digest(password, base64.b64decode(salt))
    return hmac.compare_digest(actual, base64.b64decode(expected_hash))


def _validate_role(role: str) -> str:
    normalized = role.strip().lower()
    if normalized not in ROLES:
        raise HTTPException(
            status_code=422,
            detail=f"Role must be one of: {', '.join(ROLES)}",
        )
    return normalized


def _validate_password(password: str) -> None:
    if len(password) < 12:
        raise HTTPException(
            status_code=422, detail="Password must be at least 12 characters"
        )


def _validate_origin(request: Request) -> None:
    origin = request.headers.get("origin")
    if origin is None:
        return
    allowed = {
        value.strip()
        for value in os.environ.get(
            "CORS_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000"
        ).split(",")
        if value.strip()
    }
    if origin not in allowed:
        raise HTTPException(status_code=403, detail="Request origin is not allowed")


def _secure_cookie_enabled() -> bool:
    value = os.environ.get("AUTH_COOKIE_SECURE", "true").strip().lower()
    return value not in {"0", "false", "no"}


def _create_user(
    connection: sqlite3.Connection,
    email: str,
    password: str,
    name: str,
    role: str,
) -> None:
    salt, digest = _hash_password(password)
    now = datetime.now(timezone.utc).isoformat()
    connection.execute(
        """
        INSERT INTO users (email, name, role, password_salt, password_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (email, name.strip(), role, salt, digest, now),
    )


def init_auth_store() -> None:
    with _database() as connection:
        connection.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
                email TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('admin', 'clinician', 'analyst', 'chw')),
                password_salt TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS sessions (
                token_hash TEXT PRIMARY KEY,
                email TEXT NOT NULL REFERENCES users(email) ON DELETE CASCADE,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS sessions_email_idx ON sessions(email);
            CREATE TABLE IF NOT EXISTS login_attempts (
                attempt_key TEXT PRIMARY KEY,
                window_started_at TEXT NOT NULL,
                failures INTEGER NOT NULL,
                blocked_until TEXT
            );
            CREATE INDEX IF NOT EXISTS login_attempts_blocked_until_idx
                ON login_attempts(blocked_until);
            CREATE TABLE IF NOT EXISTS admin_audit (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                actor_email TEXT NOT NULL,
                action TEXT NOT NULL,
                target_email TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )

        bootstrap_email = os.environ.get("AUTH_BOOTSTRAP_EMAIL", "").strip()
        bootstrap_password = os.environ.get("AUTH_BOOTSTRAP_PASSWORD", "")
        if bool(bootstrap_email) != bool(bootstrap_password):
            raise RuntimeError(
                "Set both AUTH_BOOTSTRAP_EMAIL and AUTH_BOOTSTRAP_PASSWORD"
            )
        if bootstrap_email:
            email = _normalise_email(bootstrap_email)
            _validate_password(bootstrap_password)
            bootstrap_name = os.environ.get(
                "AUTH_BOOTSTRAP_NAME", "System Administrator"
            ).strip()
            if not bootstrap_name:
                raise RuntimeError("AUTH_BOOTSTRAP_NAME must not be empty")
            existing = connection.execute(
                "SELECT role FROM users WHERE email = ?", (email,)
            ).fetchone()
            if existing is None:
                _create_user(
                    connection,
                    email,
                    bootstrap_password,
                    bootstrap_name,
                    "admin",
                )
            elif existing["role"] != "admin":
                raise RuntimeError("The bootstrap account must have the admin role")


def auth_store_ready() -> bool:
    with _database() as connection:
        connection.execute("SELECT 1").fetchone()
    return True


def get_current_user(request: Request) -> dict:
    _validate_origin(request)
    token = request.cookies.get(SESSION_COOKIE)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )

    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    now = datetime.now(timezone.utc)
    with _database() as connection:
        session = connection.execute(
            """
            SELECT sessions.created_at, sessions.expires_at, users.email, users.name, users.role
            FROM sessions JOIN users ON users.email = sessions.email
            WHERE sessions.token_hash = ?
            """,
            (token_hash,),
        ).fetchone()
        if session is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session is invalid or expired",
            )

        created_at = datetime.fromisoformat(session["created_at"])
        if now >= datetime.fromisoformat(session["expires_at"]) or now >= (
            created_at + MAX_SESSION_AGE
        ):
            connection.execute(
                "DELETE FROM sessions WHERE token_hash = ?", (token_hash,)
            )
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session expired",
            )

        expires_at = min(now + IDLE_TIMEOUT, created_at + MAX_SESSION_AGE)
        connection.execute(
            "UPDATE sessions SET expires_at = ? WHERE token_hash = ?",
            (expires_at.isoformat(), token_hash),
        )

    return {
        "email": session["email"],
        "name": session["name"],
        "role": session["role"],
    }


def require_roles(*roles: str):
    allowed = frozenset(roles)

    def check_role(user: dict = Depends(get_current_user)) -> dict:
        if user["role"] not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You do not have permission to perform this action",
            )
        return user

    return check_role


def _set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=SESSION_COOKIE,
        value=token,
        max_age=int(MAX_SESSION_AGE.total_seconds()),
        httponly=True,
        secure=_secure_cookie_enabled(),
        samesite="strict",
        path="/",
    )


@router.post("/login", response_model=LoginOut)
def login_user(payload: LoginRequest, request: Request, response: Response):
    _validate_origin(request)
    email = _normalise_email(payload.email)
    client_host = request.client.host if request.client else "unknown"
    attempt_key = hashlib.sha256(
        f"{email}\0{client_host}".encode("utf-8")
    ).hexdigest()
    now = datetime.now(timezone.utc)
    blocked_until = None
    valid_credentials = False
    with _database() as connection:
        connection.execute("BEGIN IMMEDIATE")
        connection.execute(
            """
            DELETE FROM login_attempts
            WHERE (blocked_until IS NOT NULL AND blocked_until < ?)
               OR (blocked_until IS NULL AND window_started_at < ?)
            """,
            (
                now.isoformat(),
                (now - LOGIN_FAILURE_WINDOW).isoformat(),
            ),
        )
        attempt = connection.execute(
            "SELECT window_started_at, failures, blocked_until FROM login_attempts WHERE attempt_key = ?",
            (attempt_key,),
        ).fetchone()
        if attempt and attempt["blocked_until"]:
            blocked_until = datetime.fromisoformat(attempt["blocked_until"])

        if blocked_until is None or now >= blocked_until:
            if blocked_until is not None:
                connection.execute(
                    "DELETE FROM login_attempts WHERE attempt_key = ?", (attempt_key,)
                )
                attempt = None
                blocked_until = None
        user = connection.execute(
            "SELECT email, name, role, password_salt, password_hash FROM users WHERE email = ?",
            (email,),
        ).fetchone()
        if blocked_until is None:
            if user is None:
                hmac.compare_digest(_password_digest(payload.password, _DUMMY_SALT), _DUMMY_HASH)
            else:
                valid_credentials = _verify_password(
                    payload.password, user["password_salt"], user["password_hash"]
                )
            if valid_credentials:
                connection.execute(
                    "DELETE FROM login_attempts WHERE attempt_key = ?", (attempt_key,)
                )
                token = secrets.token_urlsafe(32)
                connection.execute(
                    "INSERT INTO sessions (token_hash, email, created_at, expires_at) VALUES (?, ?, ?, ?)",
                    (
                        hashlib.sha256(token.encode("utf-8")).hexdigest(),
                        email,
                        now.isoformat(),
                        (now + IDLE_TIMEOUT).isoformat(),
                    ),
                )
            else:
                window_started = (
                    datetime.fromisoformat(attempt["window_started_at"])
                    if attempt else now
                )
                failures = attempt["failures"] + 1 if attempt else 1
                blocked_until = (
                    now + LOGIN_BLOCK_DURATION
                    if failures >= LOGIN_FAILURE_LIMIT
                    else None
                )
                connection.execute(
                    """
                    INSERT INTO login_attempts
                        (attempt_key, window_started_at, failures, blocked_until)
                    VALUES (?, ?, ?, ?)
                    ON CONFLICT(attempt_key) DO UPDATE SET
                        window_started_at = excluded.window_started_at,
                        failures = excluded.failures,
                        blocked_until = excluded.blocked_until
                    """,
                    (
                        attempt_key,
                        window_started.isoformat(),
                        failures,
                        blocked_until.isoformat() if blocked_until else None,
                    ),
                )

    if blocked_until is not None:
        retry_after = max(1, int((blocked_until - now).total_seconds()))
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many failed sign-in attempts. Try again later.",
            headers={"Retry-After": str(retry_after)},
        )
    if not valid_credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )
    _set_session_cookie(response, token)
    return LoginOut(user=UserOut(email=email, name=user["name"], role=user["role"]))


@router.get("/me", response_model=UserOut)
def get_me(user: dict = Depends(get_current_user)):
    return UserOut(**user)


@router.post("/logout")
def logout_user(request: Request, response: Response):
    token = request.cookies.get(SESSION_COOKIE)
    if token:
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        with _database() as connection:
            connection.execute(
                "DELETE FROM sessions WHERE token_hash = ?", (token_hash,)
            )
    response.delete_cookie(
        key=SESSION_COOKIE,
        httponly=True,
        secure=_secure_cookie_enabled(),
        samesite="strict",
        path="/",
    )
    return {"message": "Logged out successfully"}


@router.get("/users", response_model=list[UserOut])
def list_users(user: dict = Depends(require_roles("admin"))):
    with _database() as connection:
        users = connection.execute(
            "SELECT email, name, role FROM users ORDER BY email"
        ).fetchall()
    return [UserOut(**dict(item)) for item in users]


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
def create_user(
    payload: CreateUserRequest,
    user: dict = Depends(require_roles("admin")),
):
    email = _normalise_email(payload.email)
    role = _validate_role(payload.role)
    _validate_password(payload.password)
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Name must not be empty")
    with _database() as connection:
        try:
            _create_user(connection, email, payload.password, name, role)
            _record_admin_action(connection, user["email"], "created_user", email)
        except sqlite3.IntegrityError as error:
            if "users.email" in str(error):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="An account with this email already exists",
                ) from error
            raise
    return UserOut(email=email, name=name, role=role)


@router.put("/users/{email}", response_model=UserOut)
def update_user(
    email: str,
    payload: UpdateUserRequest,
    user: dict = Depends(require_roles("admin")),
):
    target_email = _normalise_email(email)
    name = payload.name.strip()
    role = _validate_role(payload.role)
    if not name:
        raise HTTPException(status_code=422, detail="Name must not be empty")
    with _database() as connection:
        target = connection.execute(
            "SELECT email, name, role FROM users WHERE email = ?", (target_email,)
        ).fetchone()
        if target is None:
            raise HTTPException(status_code=404, detail="User not found")
        if target_email == user["email"] and role != "admin":
            raise HTTPException(
                status_code=400, detail="You cannot remove your own admin role"
            )
        if target["role"] == "admin" and role != "admin":
            count = connection.execute(
                "SELECT COUNT(*) FROM users WHERE role = 'admin'"
            ).fetchone()[0]
            if count <= 1:
                raise HTTPException(
                    status_code=400, detail="At least one admin account must remain"
                )
        connection.execute(
            "UPDATE users SET name = ?, role = ? WHERE email = ?",
            (name, role, target_email),
        )
        _record_admin_action(connection, user["email"], "updated_user", target_email)
        if role != target["role"]:
            connection.execute("DELETE FROM sessions WHERE email = ?", (target_email,))
    return UserOut(email=target_email, name=name, role=role)


@router.get("/admin-audit")
def admin_audit(user: dict = Depends(require_roles("admin"))):
    with _database() as connection:
        records = connection.execute(
            "SELECT actor_email, action, target_email, created_at FROM admin_audit ORDER BY id DESC LIMIT 100"
        ).fetchall()
    return [dict(record) for record in records]


@router.put("/me/password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    response: Response,
    user: dict = Depends(get_current_user),
):
    _validate_password(payload.new_password)
    token = request.cookies.get(SESSION_COOKIE)
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
    with _database() as connection:
        account = connection.execute(
            "SELECT password_salt, password_hash FROM users WHERE email = ?",
            (user["email"],),
        ).fetchone()
        if account is None or not _verify_password(
            payload.current_password, account["password_salt"], account["password_hash"]
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Current password is incorrect",
            )
        salt, digest = _hash_password(payload.new_password)
        connection.execute(
            "UPDATE users SET password_salt = ?, password_hash = ? WHERE email = ?",
            (salt, digest, user["email"]),
        )
        connection.execute("DELETE FROM sessions WHERE email = ?", (user["email"],))
        _record_admin_action(
            connection, user["email"], "changed_own_password", user["email"]
        )
    response.delete_cookie(
        key=SESSION_COOKIE,
        httponly=True,
        secure=_secure_cookie_enabled(),
        samesite="strict",
        path="/",
    )
    return {"message": "Password changed. Sign in again to continue."}


@router.put("/users/{email}/password")
def reset_user_password(
    email: str,
    payload: ResetPasswordRequest,
    user: dict = Depends(require_roles("admin")),
):
    target_email = _normalise_email(email)
    _validate_password(payload.new_password)
    salt, digest = _hash_password(payload.new_password)
    with _database() as connection:
        cursor = connection.execute(
            "UPDATE users SET password_salt = ?, password_hash = ? WHERE email = ?",
            (salt, digest, target_email),
        )
        if cursor.rowcount == 0:
            raise HTTPException(status_code=404, detail="User not found")
        connection.execute("DELETE FROM sessions WHERE email = ?", (target_email,))
        _record_admin_action(connection, user["email"], "reset_password", target_email)
    return {"message": "Password reset. The user must sign in again."}


@router.get("/health")
def auth_health():
    return {"status": "ok"}
