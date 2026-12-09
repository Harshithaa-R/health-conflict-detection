# Authentication and access control

The API and dashboard require a staff account. There are no built-in demo users or passwords. The API creates its SQLite account/session store at `data/auth.sqlite3` by default; set `AUTH_DATABASE_PATH` to a persistent, access-controlled location when deploying. The review audit is stored transactionally in the same SQLite database unless `AUDIT_DATABASE_PATH` is set separately.

## Initial setup

Set `AUTH_BOOTSTRAP_EMAIL` and `AUTH_BOOTSTRAP_PASSWORD` before starting the API. On its first start, the API creates that account with the `admin` role. The password must contain at least 12 characters. Bootstrap values are only used to create the account; changing the environment password does not change an existing account's stored password. Use the admin password reset endpoint for subsequent changes.

Example PowerShell setup for local development:

```powershell
$env:AUTH_BOOTSTRAP_EMAIL = "admin@example.gov"
$env:AUTH_BOOTSTRAP_PASSWORD = Read-Host "Choose a strong bootstrap password"
$env:CORS_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000"
$env:AUTH_COOKIE_SECURE = "false"
$env:APP_ENV = "development"
uvicorn api.main:app --reload
```

In a second PowerShell window from the repository root, start the dashboard:

```powershell
npm --prefix dashboard ci
$env:REACT_APP_API_URL = "http://localhost:8000"
npm --prefix dashboard start
```

Open `http://localhost:3000`. To run validation from the repository root, use `python -m pytest -q`, `npm --prefix dashboard run build`, and `python -m compileall -q api src tests`. The first API startup creates the configured admin only if that email is not already registered; no demo credentials are provided.

Set `AUTH_COOKIE_SECURE=true` when the dashboard is served over HTTPS. Configure `CORS_ORIGINS` with the exact dashboard origin(s); do not use `*` for a credentialed deployment. Set `REACT_APP_API_URL` at dashboard build time if the API is not at `http://localhost:8000`. Keep the dashboard and API on the same site so the SameSite strict cookie is sent; separate-site deployments require an explicit cookie/CSRF design. The session cookie is HTTP-only, SameSite strict, and expires after 30 minutes of inactivity or 12 hours total. The browser also signs the user out after 30 minutes without interaction. Failed login attempts are rate limited per email/IP pair: after eight failures in 15 minutes, that pair is blocked for 15 minutes. This application-level control is not a substitute for edge rate limiting, bot protection, or monitoring.

Set `DATA_PROCESSED_DIR` to the directory containing the existing synthetic processed CSV artifacts if they are mounted outside the repository. By default, the API resolves these paths relative to the repository, not the process working directory.

## Roles

| Role | Access |
|---|---|
| Admin | All dashboard data, audit views, conflict decisions, and user/password administration |
| Clinician | Patient and conflict review, conflict decisions, reliability, analytics, and audit views |
| Analyst | Read-only dashboard, patient/conflict data, reliability, analytics, and audit views |
| CHW | Read-only dashboard, patient data, and conflict review |

Authorization is enforced by the API, not only by hidden dashboard controls. Create additional accounts as an administrator with `POST /auth/users` and a JSON body containing `email`, `name`, `role`, and a 12-character-minimum `password`. An admin can reset a user's password with `PUT /auth/users/{email}/password`; this revokes that user's sessions. A signed-in user can change their own password with `PUT /auth/me/password`, supplying `current_password` and `new_password`; this also revokes all sessions and requires signing in again.

`POST /auth/login` establishes the cookie session; `GET /auth/me` returns the signed-in user; `POST /auth/logout` revokes the current session. Passwords are stored as salted PBKDF2 hashes. Session identifiers are random and only their hashes are persisted.

## Conflict review and audit

`GET /conflicts/review-queue` returns active conflicts that have not yet received a staff decision. Admins and clinicians can record a decision with `POST /conflicts/resolve/{patient_id}`. Accepting proposed values does not require a reason. A manual correction requires a reason of 10–1,000 characters and at least one verified override:

```json
{
  "decision": "manual_override",
  "reason": "Verified against the latest facility lab report.",
  "overrides": {
    "haemoglobin": 11.2
  }
}
```

Use `decision: "accept_bayesian"` with an empty `overrides` object to accept the proposed values as a reconciliation decision. Manual overrides are limited to fields that conflict for that patient; numeric overrides must be finite numbers, and immunization values must be `yes`, `no`, or `unknown`. Record a factual reason such as “Verified against the ANC register dated [date]” or “Corrected from the lab report recorded on [date]”; replace placeholders with the actual source and date. A repeated decision for a reviewed patient returns HTTP 409 rather than replacing audit history. The audit entry records the authenticated staff email, timestamp, decision type, reason, and override values. `GET /audit/resolved` exposes this information to authorized roles.

Admins can add another administrator in the dashboard under **Administration → Create staff account**: enter the staff member’s email and name, choose **Admin**, and set a temporary password of at least 12 characters. Deliver the temporary password securely and have the new administrator change it after signing in.

On first startup, rows from the legacy `AUDIT_LOG_PATH` CSV (default `data/processed/audit_log.csv`) are imported into the SQLite review-audit table once; the CSV is retained as a migration source, not updated afterward. Set `AUDIT_DATABASE_PATH` only if audit events should use a different persistent SQLite database from accounts/sessions. SQLite transactions and a unique patient constraint protect decisions from duplicate concurrent writes on one host. This is still a single-node storage design: do not put SQLite on a network filesystem or use it for multi-host deployment; move to PostgreSQL with managed backups and schema migrations before scaling horizontally. Back up the database consistently and test restore. The audit log is an operational record, not a medical record system of record. Manual values and model-weighted values must be verified by authorized staff and must not be interpreted as clinical advice.

## Patient operations, reports, and data quality

The patient detail view combines loaded feature values, available source rows and visit/entry dates, model flags, and saved conflict-review decisions. The timeline is limited to dates present in the loaded source rows and audit log; it is not a complete longitudinal clinical history. The data-quality view flags missing measured fields and repeated source record IDs for review but cannot amend upstream records. Corrections to non-conflicting fields must be made in the system of record; conflict-field overrides are recorded through the authorized review endpoint.

Admins, clinicians, and analysts can use patient, conflict, and audit CSV exports and monthly reports. Treat exported data as sensitive health information and store it only in approved, access-controlled locations. Workload notifications are periodic summaries calculated from the currently loaded records and local audit log; they are not real-time alerts or an external messaging service. Administration exposes staff account controls and read-only location/cadre references derived from the loaded dataset, not a master directory. Clinic/CHW provisioning and model-version administration are unavailable because no authoritative integrations or model-version registry exist.

Analytics show current dataset counts and review decisions in the audit log. Historical charts are limited to decisions actually recorded; there is no historical prediction or outcome dataset. Source-reliability values are assigned model weights, not accuracy estimates. Conflict counts represent reconciliation workload, not disease risk. On patient and conflict details, the risk-indicator score is recalculated from final feature values and recorded manual overrides after a conflict review; unresolved records show no score, and missing required inputs suppress the score. These are prototype rules over synthetic data—not diagnoses, calibrated probabilities, validated clinical predictions, or a basis for care or resource eligibility.

## Deployment notes

For production startup, set `APP_ENV=production`, `AUTH_COOKIE_SECURE=true`, an absolute persistent `AUTH_DATABASE_PATH`, and exact HTTPS dashboard origins in `CORS_ORIGINS`; startup rejects insecure or implicit local defaults. The API adds no-store and baseline browser security headers, plus HSTS in production. `/health/live` is a liveness check and `/health/ready` confirms the required synthetic datasets were loaded. Keep the service behind HTTPS termination and a trusted reverse proxy; configure forwarded headers only for known proxy addresses so login IP rate limits cannot be spoofed. Store bootstrap credentials in a deployment secret manager and remove them after account initialization. Use edge rate limits and centralized monitoring as well; the built-in login throttle is intentionally modest and only coordinates through the configured SQLite file. Health data and model outputs are sensitive decision-support data; model scores are not clinical diagnoses and must be reviewed by qualified staff.
