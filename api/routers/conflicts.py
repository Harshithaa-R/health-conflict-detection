import json
import io
import csv
import math
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
import pandas as pd
from fastapi.responses import StreamingResponse

from api.services.data_loader import CONFLICTS, FEATURES, RESOLVED
from api.services.conflict_services import get_patient_conflict
from api.services.risk_assessment import OVERRIDE_FEATURE_FIELDS, assess_final_record
from api.services.audit_store import (
    append_resolution,
    decode_manual_overrides,
    read_audit_log,
    resolved_patient_ids,
)
from api.routers.auth import require_roles


class ResolveRequest(BaseModel):
    decision: Literal["accept_bayesian", "manual_override"]
    reason: Optional[str] = Field(default=None, max_length=1000)
    overrides: dict[str, object] = Field(default_factory=dict)

router = APIRouter(
    prefix="/conflicts",
    tags=["Conflicts"],
    dependencies=[Depends(require_roles("admin", "clinician", "analyst", "chw"))],
)

OVERRIDE_FIELDS = {
    "haemoglobin": ("haemoglobin_conflict", "number"),
    "blood_pressure": ("blood_pressure_conflict", "number"),
    "blood_sugar": ("blood_sugar_conflict", "number"),
    "anc_visits": ("anc_visit_conflict", "number"),
    "weight": ("weight_conflict", "number"),
    "fundal_height": ("fundal_height_conflict", "number"),
    "bmi": ("bmi_conflict", "number"),
    "bp_diastolic": ("bp_diastolic_conflict", "number"),
    "bp_systolic": ("bp_systolic_conflict", "number"),
    "child_height": ("child_height_conflict", "number"),
    "child_weight": ("child_weight_conflict", "number"),
    "creatinine": ("creatinine_conflict", "number"),
    "fasting_glucose": ("fasting_glucose_conflict", "number"),
    "haz": ("haz_conflict", "number"),
    "hba1c": ("hba1c_conflict", "number"),
    "missed_doses": ("missed_doses_conflict", "number"),
    "muac": ("muac_conflict", "number"),
    "postprandial_glucose": ("postprandial_glucose_conflict", "number"),
    "waz": ("waz_conflict", "number"),
    "immunization_bcg_given": ("immunization_conflict_bcg_given", "boolean"),
    "immunization_dpt1_given": ("immunization_conflict_dpt1_given", "boolean"),
    "immunization_dpt2_given": ("immunization_conflict_dpt2_given", "boolean"),
    "immunization_dpt3_given": ("immunization_conflict_dpt3_given", "boolean"),
    "immunization_hepatitis_b_given": ("immunization_conflict_hepatitis_b_given", "boolean"),
    "immunization_measles_given": ("immunization_conflict_measles_given", "boolean"),
    "immunization_mmr_given": ("immunization_conflict_mmr_given", "boolean"),
    "immunization_opv0_given": ("immunization_conflict_opv0_given", "boolean"),
    "immunization_opv1_given": ("immunization_conflict_opv1_given", "boolean"),
    "immunization_opv2_given": ("immunization_conflict_opv2_given", "boolean"),
    "immunization_opv3_given": ("immunization_conflict_opv3_given", "boolean"),
    "immunization_pentavalent_given": ("immunization_conflict_pentavalent_given", "boolean"),
}
OVERRIDE_LABELS = {
    key: key.replace("immunization_", "").replace("_given", "").replace("_", " ").title()
    if key.startswith("immunization_")
    else key.replace("_", " ").title()
    for key in OVERRIDE_FIELDS
}

# Human-readable conflict field labels
FIELD_LABELS = {
    "haemoglobin_conflict":     "Haemoglobin Level",
    "blood_pressure_conflict":  "Blood Pressure",
    "blood_sugar_conflict":     "Blood Sugar (Fasting)",
    "anc_visit_conflict":       "ANC Visits",
    "weight_conflict":          "Body Weight",
    "fundal_height_conflict":   "Fundal Height",
    "no_conflict":              "No Conflict",
}
for _override_key, _override_label in OVERRIDE_LABELS.items():
    FIELD_LABELS.setdefault(OVERRIDE_FIELDS[_override_key][0], _override_label)

def humanise_conflicts(raw: str) -> str:
    """Convert 'blood_pressure_conflict,anc_visit_conflict' → 'Blood Pressure, ANC Visits'"""
    if not raw or raw == "no_conflict":
        return "No Conflict"
    parts = [c.strip() for c in raw.split(",")]
    return ", ".join(FIELD_LABELS.get(p, p.replace("_", " ").title()) for p in parts)

def enrich_row(row: dict) -> dict:
    row["conflict_label"] = humanise_conflicts(row.get("conflict_types", ""))
    return row


def json_safe(value):
    if isinstance(value, dict):
        return {key: json_safe(item) for key, item in value.items()}
    if isinstance(value, list):
        return [json_safe(item) for item in value]
    if pd.isna(value):
        return None
    if hasattr(value, "item"):
        return value.item()
    return value


@router.get("/summary")
def conflict_summary():

    total = int(CONFLICTS["patient_id"].nunique())
    audit = read_audit_log()
    resolved_ids = resolved_patient_ids()
    conflict_rows = CONFLICTS[CONFLICTS["conflict_types"] != "no_conflict"]
    conflict_ids = set(conflict_rows["patient_id"].astype(str))
    resolved_count = len(conflict_ids & resolved_ids)

    active = conflict_rows[
        ~conflict_rows["patient_id"].astype(str).isin(resolved_ids)
    ].drop_duplicates("patient_id")

    conflict_count = int(active["patient_id"].nunique())

    return {
        "patients_analysed": int(total),
        "patients_with_conflicts": conflict_count,
        "resolved_conflicts": resolved_count
    }


@router.get("/count")
def conflict_count():
    """Returns just the number of active (unresolved) conflicts — for sidebar badge."""
    resolved_ids = resolved_patient_ids()
    active = CONFLICTS[
        (CONFLICTS["conflict_types"] != "no_conflict")
        &
        (~CONFLICTS["patient_id"].astype(str).isin(resolved_ids))
    ].drop_duplicates("patient_id")

    count = int(active["patient_id"].nunique())
    return {"count": count}


@router.get("/breakdown")
def conflict_breakdown():
    active = CONFLICTS[
        (CONFLICTS["conflict_types"] != "no_conflict")
        & (~CONFLICTS["patient_id"].astype(str).isin(resolved_patient_ids()))
    ].drop_duplicates("patient_id")
    by_conflict_type = (
        active["conflict_types"]
        .dropna()
        .astype(str)
        .str.split(",")
        .explode()
        .str.strip()
        .replace("", pd.NA)
        .dropna()
        .value_counts()
    )
    by_district = active["district"].fillna("Unknown").value_counts().head(10)
    return {
        "active_conflicts": int(active["patient_id"].nunique()),
        "by_field_count": [
            {"label": label, "count": int(((active["num_conflicts"] >= lower) & (active["num_conflicts"] <= upper)).sum())}
            for label, lower, upper in (
                ("1 field", 1, 1),
                ("2 fields", 2, 2),
                ("3+ fields", 3, 10_000),
            )
        ],
        "by_district": [
            {"label": str(label), "count": int(count)}
            for label, count in by_district.items()
        ],
        "by_conflict_type": [
            {"label": str(label).replace("_conflict", "").replace("_", " ").title(), "count": int(count)}
            for label, count in by_conflict_type.head(10).items()
        ],
    }


@router.get("/review-queue")
def review_queue(
    search: Optional[str] = Query(None, description="Search by name, patient ID, district, or village"),
    district: Optional[str] = Query(None),
    conflict_type: Optional[str] = Query(None),
    high_risk_only: bool = Query(False),
    page: int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
):
    """Return conflicts that have not yet received a human review decision."""
    df = CONFLICTS[
        (CONFLICTS["conflict_types"] != "no_conflict")
        & (~CONFLICTS["patient_id"].astype(str).isin(resolved_patient_ids()))
    ].drop_duplicates("patient_id").copy()
    if high_risk_only:
        high_risk_ids = set(
            FEATURES.loc[FEATURES["predicted_high_risk"] == 1, "patient_id"].astype(str)
        )
        df = df[df["patient_id"].astype(str).isin(high_risk_ids)]

    if search:
        term = search.strip().lower()
        mask = pd.Series(False, index=df.index)
        for column in ("name", "patient_id", "district", "village"):
            mask |= df[column].astype(str).str.lower().str.contains(term, na=False)
        df = df[mask]
    if district:
        df = df[df["district"].astype(str).str.lower() == district.strip().lower()]
    if conflict_type:
        df = df[df["conflict_types"].astype(str).str.contains(conflict_type, na=False)]

    total = len(df)
    page_df = df.iloc[(page - 1) * limit : page * limit]
    records = [enrich_row(record) for record in page_df.to_dict(orient="records")]
    return {"total": total, "page": page, "limit": limit, "records": records}


@router.get("/export.csv")
def export_conflicts(
    search: Optional[str] = Query(None),
    district: Optional[str] = Query(None),
    conflict_type: Optional[str] = Query(None),
    user: dict = Depends(require_roles("admin", "clinician", "analyst")),
):
    df = CONFLICTS[
        (CONFLICTS["conflict_types"] != "no_conflict")
        & (~CONFLICTS["patient_id"].astype(str).isin(resolved_patient_ids()))
    ].drop_duplicates("patient_id").copy()
    if search:
        term = search.strip().lower()
        mask = pd.Series(False, index=df.index)
        for column in ("patient_id", "name", "district", "village"):
            mask |= df[column].astype(str).str.lower().str.contains(term, na=False)
        df = df[mask]
    if district:
        df = df[df["district"].astype(str).str.lower() == district.strip().lower()]
    if conflict_type:
        df = df[df["conflict_types"].astype(str).str.contains(conflict_type, na=False)]
    output = io.StringIO()
    df.to_csv(output, index=False, quoting=csv.QUOTE_MINIMAL)
    filename = f"conflict-queue-{datetime.now(timezone.utc):%Y%m%d}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/")
def all_conflicts(
    search:   Optional[str] = Query(None, description="Search by name, patient_id, district, or village"),
    district: Optional[str] = Query(None),
    conflict_type: Optional[str] = Query(None, description="e.g. haemoglobin_conflict"),
    has_conflict: Optional[bool] = Query(None),
    high_risk_only: bool = Query(False),
    page:  int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
):
    df = CONFLICTS.copy()
    df = df[~df["patient_id"].astype(str).isin(resolved_patient_ids())]
    df = df.drop_duplicates("patient_id")
    if high_risk_only:
        high_risk_ids = set(
            FEATURES.loc[FEATURES["predicted_high_risk"] == 1, "patient_id"].astype(str)
        )
        df = df[df["patient_id"].astype(str).isin(high_risk_ids)]

    # Search across name, patient_id, district, village
    if search:
        s = search.strip().lower()
        mask = (
            df["name"].str.lower().str.contains(s, na=False) |
            df["patient_id"].str.lower().str.contains(s, na=False) |
            df["district"].str.lower().str.contains(s, na=False) |
            df["village"].str.lower().str.contains(s, na=False)
        )
        df = df[mask]

    if district:
        df = df[df["district"].str.lower() == district.strip().lower()]

    if conflict_type:
        df = df[df["conflict_types"].str.contains(conflict_type, na=False)]

    if has_conflict is not None:
        df = df[df["has_conflict"] == has_conflict]

    total_filtered = len(df)
    start = (page - 1) * limit
    end = start + limit
    page_df = df.iloc[start:end]

    records = [enrich_row(r) for r in page_df.to_dict(orient="records")]

    return {
        "total":   total_filtered,
        "page":    page,
        "limit":   limit,
        "records": records,
    }


@router.get("/districts")
def list_districts():
    """All unique districts — for filter dropdown."""
    return sorted(CONFLICTS["district"].dropna().unique().tolist())


@router.get("/conflict-types")
def list_conflict_types():
    """All unique conflict type keys — for filter dropdown."""
    return [
        {"key": k, "label": v}
        for k, v in FIELD_LABELS.items()
        if k != "no_conflict"
    ]


@router.get("/{patient_id}")
def patient_conflict(patient_id: str):
    result = get_patient_conflict(patient_id)
    if "error" in result:
        raise HTTPException(status_code=404, detail=result["error"])
    result["conflict_label"] = humanise_conflicts(result.get("conflict_types", ""))
    audit = read_audit_log()
    reviewed = audit[audit["patient_id"].astype(str) == patient_id]
    if not reviewed.empty:
        decision = reviewed.iloc[-1]
        overrides = decode_manual_overrides(decision.get("manual_overrides", ""))
        if decision.get("resolution_method") == "Manual Override":
            for field, value in overrides.items():
                source_field = OVERRIDE_FEATURE_FIELDS.get(field, field)
                result["resolved_values"][source_field] = value
                if field in {"haemoglobin", "blood_pressure", "blood_sugar", "anc_visits", "weight", "fundal_height"}:
                    result["resolved_values"][field] = value
                for conflict_value in result.get("conflicting_values", []):
                    if conflict_value["field"] == source_field:
                        conflict_value["dataset_value"] = value
        result["review_decision"] = {
            "resolution_method": decision.get("resolution_method", ""),
            "resolved_by": decision.get("resolved_by", ""),
            "resolved_at": decision.get("resolved_at", ""),
            "reason": decision.get("reason", ""),
            "manual_overrides": overrides,
        }
    else:
        result["review_decision"] = None

    feature_rows = FEATURES[FEATURES["patient_id"].astype(str) == patient_id]
    feature = feature_rows.iloc[0]
    resolved_rows = RESOLVED[RESOLVED["patient_id"].astype(str) == patient_id]
    has_conflicts = result["conflict_types"] != "no_conflict"
    assessment = assess_final_record(
        feature,
        result.get("domain"),
        resolved_values=resolved_rows.iloc[0] if not resolved_rows.empty else None,
        overrides=overrides if not reviewed.empty else None,
        pending_review=has_conflicts and reviewed.empty,
    )
    result["risk_assessment"] = assessment
    result["risk_score"] = assessment["score"]
    result["risk_score_type"] = assessment["score_type"]
    result["predicted_high_risk"] = assessment["flagged_high"]
    return json_safe(result)

@router.post("/resolve/{patient_id}")
def resolve_conflict(
    patient_id: str,
    payload: ResolveRequest,
    user: dict = Depends(require_roles("admin", "clinician")),
):
    row = CONFLICTS[
        (CONFLICTS["patient_id"] == patient_id)
        & (CONFLICTS["conflict_types"] != "no_conflict")
    ]

    if row.empty:
        raise HTTPException(status_code=404, detail="Conflict not found")

    row = row.iloc[0]
    reason = (payload.reason or "").strip()
    if payload.decision == "manual_override" and len(reason) < 10:
        raise HTTPException(
            status_code=422, detail="Please provide a reason of at least 10 characters"
        )

    overrides = payload.overrides
    if payload.decision == "manual_override":
        if not overrides:
            raise HTTPException(
                status_code=422,
                detail="Provide at least one manual value to override",
            )
        unknown = set(overrides) - set(OVERRIDE_FIELDS)
        if unknown:
            raise HTTPException(
                status_code=422,
                detail=f"Unsupported override fields: {', '.join(sorted(unknown))}",
            )
        conflicted_fields = set(str(row["conflict_types"]).split(","))
        unrelated = [
            field for field in overrides
            if OVERRIDE_FIELDS[field][0] not in conflicted_fields
        ]
        if unrelated:
            raise HTTPException(
                status_code=422,
                detail=f"Override fields must match this patient's conflicts: {', '.join(sorted(unrelated))}",
            )
        for field, value in overrides.items():
            field_type = OVERRIDE_FIELDS[field][1]
            if field_type == "number":
                if isinstance(value, bool) or not isinstance(value, (int, float)):
                    raise HTTPException(
                        status_code=422,
                        detail=f"{field} must have a numeric override value",
                    )
                if not math.isfinite(value):
                    raise HTTPException(status_code=422, detail="Override values must be finite numbers")
            elif not isinstance(value, str) or value.strip().lower() not in {
                "yes", "no", "unknown",
            }:
                raise HTTPException(
                    status_code=422,
                    detail=f"{field} must be yes, no, or unknown",
                )
    elif overrides:
        raise HTTPException(
            status_code=422,
            detail="Override values are only valid for a manual override decision",
        )

    method = (
        "Manual Override"
        if payload.decision == "manual_override"
        else "Bayesian Accepted"
    )
    try:
        append_resolution(
            {
                "patient_id": patient_id,
                "name": row["name"],
                "district": row["district"],
                "conflict_types": row["conflict_types"],
                "resolution_method": method,
                "resolved_by": user["email"],
                "resolved_at": datetime.now(timezone.utc).isoformat(),
                "reason": reason,
                "manual_overrides": json.dumps(overrides, sort_keys=True),
            }
        )
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail=str(error)
        ) from error

    return {
        "success": True,
        "patient_id": patient_id,
        "resolution_method": method,
    }