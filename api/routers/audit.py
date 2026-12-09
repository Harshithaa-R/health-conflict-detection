import csv
import io
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from typing import Optional
from api.services.data_loader import CONFLICTS, FEATURES, RELIABILITY, RESOLVED
from api.routers.auth import require_roles
from api.services.audit_store import decode_manual_overrides, read_audit_log

router = APIRouter(
    prefix="/audit",
    tags=["Audit"],
    dependencies=[Depends(require_roles("admin", "clinician", "analyst"))],
)

@router.get("/pipeline")
def pipeline_status():
    return {
        "loaded_artifacts": [
            {"name": "Feature records", "rows": int(len(FEATURES))},
            {"name": "Conflict records", "rows": int(len(CONFLICTS))},
            {"name": "Reliability-scored source records", "rows": int(len(RELIABILITY))},
            {"name": "Resolved records", "rows": int(len(RESOLVED))},
        ],
        "note": "These counts confirm only that processed files were loaded by this API. They do not indicate that upstream pipeline stages ran successfully or recently.",
    }


@router.get("/resolved")
def resolved_records(
    search: Optional[str] = Query(None),
    district: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
):
    df = read_audit_log()

    if search:
        s = search.strip().lower()
        mask = (
            df["patient_id"].astype(str).str.lower().str.contains(s, na=False)
            |
            df["name"].astype(str).str.lower().str.contains(s, na=False)
            |
            df["district"].astype(str).str.lower().str.contains(s, na=False)
        )
        df = df[mask]

    if district:
        df = df[
            df["district"].astype(str).str.lower()
            == district.strip().lower()
        ]

    total_filtered = len(df)

    start = (page - 1) * limit

    records = df.iloc[start:start + limit].to_dict(orient="records")
    for record in records:
        record["manual_overrides"] = decode_manual_overrides(
            record.get("manual_overrides", "")
        )

    return {
        "total": total_filtered,
        "page": page,
        "limit": limit,
        "records": records,
    }

@router.get("/stats")
def audit_stats():
    audit = read_audit_log()
    conflict_ids = set(
        CONFLICTS.loc[
            CONFLICTS["conflict_types"] != "no_conflict", "patient_id"
        ].dropna().astype(str)
    )
    reviewed_ids = set(audit["patient_id"].dropna().astype(str))
    resolved_count = len(reviewed_ids & conflict_ids)
    manual_count = int((audit["resolution_method"] == "Manual Override").sum())
    auto_accepted = int((audit["resolution_method"] == "Bayesian Accepted").sum())
    pending_count = len(conflict_ids - reviewed_ids)

    return {
        "total_resolved": resolved_count,
        "audit_records": int(len(audit)),
        "historical_records": len(reviewed_ids - conflict_ids),
        "with_conflicts": len(conflict_ids),
        "auto_resolved": auto_accepted,
        "manual_resolved": manual_count,
        "manual_pending": pending_count,
    }


@router.get("/export.csv")
def export_audit(
    from_date: Optional[date] = Query(None),
    to_date: Optional[date] = Query(None),
    user: dict = Depends(require_roles("admin", "clinician", "analyst")),
):
    if from_date and to_date and from_date > to_date:
        raise HTTPException(status_code=422, detail="from_date must not be after to_date")
    audit = read_audit_log()
    if not audit.empty:
        timestamps = audit["resolved_at"].astype(str).str.slice(0, 10)
        if from_date:
            audit = audit[timestamps >= from_date.isoformat()]
            timestamps = timestamps.loc[audit.index]
        if to_date:
            audit = audit[timestamps <= to_date.isoformat()]
    output = io.StringIO()
    audit.to_csv(output, index=False, quoting=csv.QUOTE_MINIMAL)
    filename = f"audit-report-{datetime.now(timezone.utc):%Y%m%d}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/monthly")
def monthly_report(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    user: dict = Depends(require_roles("admin", "clinician", "analyst")),
):
    try:
        start = date.fromisoformat(f"{month}-01")
    except ValueError as error:
        raise HTTPException(status_code=422, detail="month must be a valid YYYY-MM") from error
    next_month = date(start.year + (start.month == 12), 1 if start.month == 12 else start.month + 1, 1)
    audit = read_audit_log()
    if audit.empty:
        records = audit
    else:
        timestamps = audit["resolved_at"].astype(str).str.slice(0, 10)
        records = audit[
            (timestamps >= start.isoformat())
            & (timestamps < next_month.isoformat())
        ]
    return {
        "month": month,
        "reviewed_total": int(len(records)),
        "manual_overrides": int((records["resolution_method"] == "Manual Override").sum()),
        "model_weighted_acceptances": int((records["resolution_method"] == "Bayesian Accepted").sum()),
        "records": records.astype(object).where(records.notna(), None).to_dict(orient="records"),
        "note": "This report summarizes decisions recorded in the review audit log only; it is not a complete clinical activity or patient outcome report.",
    }


@router.get("/trends")
def review_trends(
    months: int = Query(12, ge=1, le=36),
    user: dict = Depends(require_roles("admin", "clinician", "analyst")),
):
    now = datetime.now(timezone.utc)
    year, month = now.year, now.month
    requested = []
    for _ in range(months):
        requested.append(f"{year:04d}-{month:02d}")
        month -= 1
        if month == 0:
            year -= 1
            month = 12
    requested.reverse()

    audit = read_audit_log()
    counts = {
        month_key: {"month": month_key, "reviews": 0, "manual_overrides": 0, "model_weighted_acceptances": 0}
        for month_key in requested
    }
    if not audit.empty:
        month_keys = audit["resolved_at"].astype(str).str.slice(0, 7)
        for index, month_key in month_keys.items():
            if month_key in counts:
                counts[month_key]["reviews"] += 1
                method = audit.at[index, "resolution_method"]
                if method == "Manual Override":
                    counts[month_key]["manual_overrides"] += 1
                elif method == "Bayesian Accepted":
                    counts[month_key]["model_weighted_acceptances"] += 1
    return {
        "months": [counts[month_key] for month_key in requested],
        "note": "Counts reflect only human decisions present in the audit log; earlier pipeline history is not available in this dataset.",
    }