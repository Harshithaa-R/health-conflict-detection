import csv
import io
from datetime import datetime, timezone
from typing import Optional

import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse

from api.services.audit_store import decode_manual_overrides, read_audit_log, resolved_patient_ids
from api.services.data_loader import FEATURES, CONFLICTS, RELIABILITY, RESOLVED
from api.services.conflict_services import DOMAIN_VALUE_FIELDS
from api.services.risk_assessment import (
    DOMAIN_RULES,
    OVERRIDE_FEATURE_FIELDS,
    assess_final_record,
)
from api.routers.auth import require_roles

router = APIRouter(
    prefix="/patients",
    tags=["Patients"],
    dependencies=[Depends(require_roles("admin", "clinician", "analyst", "chw"))],
)


def _json_safe(value):
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_json_safe(item) for item in value]
    if pd.isna(value):
        return None
    if hasattr(value, "item"):
        return value.item()
    return value


def _patient_export_frame(search, district, risk_level, sort_by, sort_order):
    df = _patient_frame()
    if risk_level == "high":
        df = df[
            (df["risk_assessment_status"] == "assessed")
            & (df["predicted_high_risk"] == 1)
        ]
    elif risk_level == "normal":
        df = df[
            (df["risk_assessment_status"] == "assessed")
            & (df["predicted_high_risk"] == 0)
        ]
    elif risk_level == "unassessed":
        df = df[df["risk_assessment_status"] != "assessed"]
    if search:
        term = search.strip().lower()
        mask = pd.Series(False, index=df.index)
        for column in ("patient_id", "name", "district", "village"):
            mask |= df[column].astype(str).str.lower().str.contains(term, na=False)
        df = df[mask]
    if district:
        df = df[df["district"].astype(str).str.lower() == district.strip().lower()]
    if sort_by in df.columns:
        df = df.sort_values(sort_by, ascending=sort_order == "asc", na_position="last")
    return df


def _patient_frame():
    name_map = CONFLICTS[["patient_id", "name", "village"]].drop_duplicates("patient_id")
    df = FEATURES.merge(name_map, on="patient_id", how="left", suffixes=("", "_conflict"))
    df = df.drop(columns=["true_high_risk_reason"], errors="ignore")
    if "village_conflict" in df.columns:
        df["village"] = df["village"].fillna(df["village_conflict"])
        df = df.drop(columns=["village_conflict"])
    return _add_final_risk_assessments(df)


def _add_final_risk_assessments(df):
    result = df.copy()
    result["risk_score"] = None
    result["risk_score_type"] = None
    result["risk_assessment_status"] = "insufficient_data"
    result["predicted_high_risk"] = None

    for domain, rules in DOMAIN_RULES.items():
        domain_rows = result["domain"].astype(str).str.lower() == domain
        score_field = rules["score_field"]
        if score_field not in result.columns:
            continue
        score_values = pd.to_numeric(result[score_field], errors="coerce")
        domain_rows &= score_values.notna()
        for field in rules["required_fields"]:
            if field not in result.columns:
                domain_rows &= False
                break
            domain_rows &= result[field].notna()
        result.loc[domain_rows, "risk_score"] = score_values[domain_rows]
        result.loc[domain_rows, "risk_score_type"] = score_field
        result.loc[domain_rows, "risk_assessment_status"] = "assessed"
        result.loc[domain_rows, "predicted_high_risk"] = (
            score_values[domain_rows] >= rules["high_threshold"]
        ).astype(int)

    audit = read_audit_log()
    reviewed_ids = set()
    manual_reviews = {}
    if not audit.empty:
        latest_reviews = audit.sort_values("resolved_at").drop_duplicates(
            "patient_id", keep="last"
        )
        reviewed_ids = set(latest_reviews["patient_id"].astype(str))
        manual_reviews = {
            str(row["patient_id"]): row
            for _, row in latest_reviews.iterrows()
            if row.get("resolution_method") == "Manual Override"
        }

    conflicted = CONFLICTS[
        CONFLICTS["conflict_types"].astype(str) != "no_conflict"
    ]
    pending_ids = set(conflicted["patient_id"].astype(str)) - reviewed_ids
    pending = result["patient_id"].astype(str).isin(pending_ids)
    result.loc[pending, ["risk_score", "risk_score_type"]] = None
    result.loc[pending, "risk_assessment_status"] = "pending_review"

    for patient_id, review in manual_reviews.items():
        feature_rows = FEATURES[FEATURES["patient_id"].astype(str) == patient_id]
        result_rows = result.index[result["patient_id"].astype(str) == patient_id]
        if feature_rows.empty or len(result_rows) == 0:
            continue
        feature = feature_rows.iloc[0]
        resolved_rows = RESOLVED[RESOLVED["patient_id"].astype(str) == patient_id]
        assessment = assess_final_record(
            feature,
            feature.get("domain"),
            resolved_values=resolved_rows.iloc[0] if not resolved_rows.empty else None,
            overrides=decode_manual_overrides(review.get("manual_overrides", "")),
        )
        row_index = result_rows[0]
        result.at[row_index, "risk_score"] = assessment["score"]
        result.at[row_index, "risk_score_type"] = assessment["score_type"]
        result.at[row_index, "risk_assessment_status"] = assessment["status"]
        result.at[row_index, "predicted_high_risk"] = assessment["flagged_high"]

    result.loc[pending, "predicted_high_risk"] = None
    return result

@router.get("/summary")
def patient_summary():

    total = int(len(FEATURES))
    risk_frame = _patient_frame()
    assessed = risk_frame[risk_frame["risk_assessment_status"] == "assessed"]
    high_risk = int((assessed["predicted_high_risk"] == 1).sum())
    normal = int((assessed["predicted_high_risk"] == 0).sum())
    not_assessed = total - len(assessed)

    resolved_ids = resolved_patient_ids()

    active_conflicts = CONFLICTS[
        (CONFLICTS["conflict_types"] != "no_conflict")
        &
        (~CONFLICTS["patient_id"].astype(str).isin(resolved_ids))
    ].drop_duplicates("patient_id")

    patients_with_conflicts = int(active_conflicts["patient_id"].nunique())

    patients_analysed = int(CONFLICTS["patient_id"].nunique())

    conflict_rate = round(
        patients_with_conflicts * 100 / patients_analysed,
        1
    )

    return {
        "total_patients": total,
        "district_count": int(FEATURES["district"].dropna().nunique()),
        "high_risk_patients": high_risk,
        "normal_patients": normal,
        "risk_not_assessed_patients": int(not_assessed),
        "patients_analysed": patients_analysed,
        "patients_with_conflicts": patients_with_conflicts,
        "conflict_rate": conflict_rate,
    }


@router.get("/")
def all_patients(
    search:     Optional[str] = Query(None),
    district:   Optional[str] = Query(None),
    risk_level: Optional[str] = Query(None, description="high | normal | unassessed"),
    sort_by: str = Query("patient_id"),
    sort_order: str = Query("asc", pattern="^(asc|desc)$"),
    page:  int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
):
    allowed_sorts = {
        "patient_id", "name", "maternal_risk_score", "child_risk_score",
        "chronic_risk_score", "predicted_high_risk", "risk_score",
    }
    if sort_by not in allowed_sorts:
        raise HTTPException(
            status_code=422,
            detail=f"sort_by must be one of: {', '.join(sorted(allowed_sorts))}",
        )
    df = _patient_export_frame(search, district, risk_level, sort_by, sort_order)
    total_filtered = len(df)
    start   = (page - 1) * limit
    records = _json_safe(df.iloc[start: start + limit].to_dict(orient="records"))

    return {"total": total_filtered, "page": page, "limit": limit, "records": records}


@router.get("/high-risk")
def high_risk_patients(
    search:   Optional[str] = Query(None),
    district: Optional[str] = Query(None),
    page:  int = Query(1, ge=1),
    limit: int = Query(50, ge=1, le=200),
):
    df = _patient_export_frame(search, district, "high", "patient_id", "asc")

    total_filtered = len(df)
    start   = (page - 1) * limit
    records = _json_safe(df.iloc[start: start + limit].to_dict(orient="records"))

    return {"total": total_filtered, "page": page, "limit": limit, "records": records}


@router.get("/export.csv")
def export_patients(
    search: Optional[str] = Query(None),
    district: Optional[str] = Query(None),
    risk_level: Optional[str] = Query(None, description="high | normal | unassessed"),
    user: dict = Depends(require_roles("admin", "clinician", "analyst")),
):
    df = _patient_export_frame(search, district, risk_level, "patient_id", "asc")
    selected_columns = [
        column for column in (
            "patient_id", "name", "domain", "district", "village",
            "haemoglobin_gdl", "systolic_bp", "blood_sugar_fasting",
            "risk_score", "risk_score_type", "risk_assessment_status",
            "predicted_high_risk", "sources_used",
            "conflict_types",
        )
        if column in df.columns
    ]
    conflict_labels = CONFLICTS[["patient_id", "conflict_types"]].drop_duplicates("patient_id")
    df = df[selected_columns].merge(
        conflict_labels, on="patient_id", how="left", suffixes=("", "_conflicts")
    )
    output = io.StringIO()
    df.to_csv(output, index=False, quoting=csv.QUOTE_MINIMAL)
    filename = f"patient-report-{datetime.now(timezone.utc):%Y%m%d}.csv"
    return StreamingResponse(
        iter([output.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/notifications")
def patient_notifications(
    user: dict = Depends(require_roles("admin", "clinician", "analyst", "chw")),
):
    reviewed_ids = resolved_patient_ids()
    unresolved = CONFLICTS[
        (CONFLICTS["conflict_types"] != "no_conflict")
        & (~CONFLICTS["patient_id"].astype(str).isin(reviewed_ids))
    ].drop_duplicates("patient_id")
    high_risk_unreviewed = FEATURES[
        (FEATURES["predicted_high_risk"] == 1)
        & FEATURES["patient_id"].astype(str).isin(set(unresolved["patient_id"].astype(str)))
    ]
    risk_frame = _patient_frame()
    assessed = risk_frame[risk_frame["risk_assessment_status"] == "assessed"]
    high_risk = assessed[assessed["predicted_high_risk"] == 1]
    audit = read_audit_log()
    recent_reviews = []
    if not audit.empty:
        recent_reviews = _json_safe(
            audit.sort_values("resolved_at", ascending=False)
            .head(5)[
                ["patient_id", "name", "resolution_method", "resolved_by", "resolved_at"]
            ]
            .to_dict(orient="records")
        )
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "outstanding_conflicts": int(len(unresolved)),
        "high_risk_patients": int(len(high_risk)),
        "high_risk_unreviewed": int(len(high_risk_unreviewed)),
        "recent_reviews": recent_reviews,
        "tasks": _json_safe(
            unresolved.sort_values("num_conflicts", ascending=False)
            .head(10)[["patient_id", "name", "district", "conflict_types", "num_conflicts"]]
            .to_dict(orient="records")
        ),
    }


@router.get("/data-quality")
def data_quality_queue(
    user: dict = Depends(require_roles("admin", "clinician", "analyst")),
):
    observed_fields = [
        "haemoglobin_gdl", "systolic_bp", "weight_kg", "anc_visits_count",
        "weight_child_kg", "height_cm", "muac_cm", "hba1c", "creatinine",
    ]
    available_fields = [field for field in observed_fields if field in RELIABILITY.columns]
    source_rows = RELIABILITY.copy()
    missing_mask = source_rows[available_fields].isna()
    rows_with_missing = missing_mask.any(axis=1)
    missing_field_counts = missing_mask.sum().sort_values(ascending=False)
    missing_rows = []
    selected_columns = [
        field for field in
        ("patient_id", "data_source", "cadre", "source_record_id")
        if field in source_rows.columns
    ]
    for index, row in source_rows.loc[rows_with_missing, selected_columns].head(100).iterrows():
        missing_rows.append({
            "patient_id": str(row["patient_id"]),
            "source": row.get("data_source") or row.get("cadre"),
            "source_record_id": row.get("source_record_id"),
            "missing_fields": [
                field for field in available_fields
                if pd.isna(source_rows.at[index, field])
            ],
        })

    duplicates = RELIABILITY[
        RELIABILITY["source_record_id"].notna()
        & RELIABILITY["source_record_id"].duplicated(keep=False)
    ] if "source_record_id" in RELIABILITY.columns else RELIABILITY.iloc[0:0]
    duplicate_rows = _json_safe(
        duplicates[[
            field for field in ("patient_id", "data_source", "cadre", "source_record_id")
            if field in duplicates.columns
        ]].head(100).to_dict(orient="records")
    )
    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "missing_source_field_rows": int(rows_with_missing.sum()),
        "missing_by_field": [
            {"field": str(field).replace("_", " ").title(), "count": int(count)}
            for field, count in missing_field_counts.items()
            if count > 0
        ],
        "duplicate_source_record_rows": int(len(duplicates)),
        "missing_fields": _json_safe(missing_rows[:100]),
        "duplicate_source_records": duplicate_rows,
        "note": "Missing values and repeated source record IDs are structural review signals, not proof of an error. This view does not change source data. Use the source system to correct missing/non-conflicting records; conflict-field overrides require an authorized human review and a reason.",
    }


@router.get("/districts")
def patient_districts():
    return sorted(FEATURES["district"].dropna().astype(str).unique().tolist())


@router.get("/{patient_id}")
def patient_detail(patient_id: str):
    feature_rows = FEATURES[FEATURES["patient_id"].astype(str) == patient_id]
    if feature_rows.empty:
        raise HTTPException(status_code=404, detail="Patient not found")
    feature = feature_rows.iloc[0]
    conflict_rows = CONFLICTS[CONFLICTS["patient_id"].astype(str) == patient_id]
    conflict = conflict_rows.iloc[0] if not conflict_rows.empty else None
    resolved_rows = RESOLVED[RESOLVED["patient_id"].astype(str) == patient_id]
    resolved = resolved_rows.iloc[0] if not resolved_rows.empty else None
    source_rows = RELIABILITY[RELIABILITY["patient_id"].astype(str) == patient_id]
    source_fields = [
        "name", "cadre", "data_source", "source_record_id", "source_reliability",
        "visit_date", "record_entry_date", "haemoglobin_gdl", "systolic_bp",
        "diastolic_bp", "blood_sugar_fasting", "weight_kg", "fundal_height_cm",
        "anc_visits_count", "weight_child_kg", "height_cm", "haemoglobin_child",
        "muac_cm", "waz_score", "haz_score", "bcg_given", "opv0_given",
        "opv1_given", "opv2_given", "opv3_given", "dpt1_given", "dpt2_given",
        "dpt3_given", "hepatitis_b_given", "measles_given", "mmr_given",
        "pentavalent_given", "vitamin_a_given", "ifa_child_given",
        "deworming_given", "developmental_milestone_met", "immunization_score",
        "hba1c", "fasting_blood_sugar", "postprandial_blood_sugar",
        "bp_systolic_reading1", "bp_diastolic_reading1", "missed_doses_count",
        "hiv_coinfection", "chronic_condition", "creatinine", "bmi",
    ]
    sources = _json_safe(
        source_rows[[field for field in source_fields if field in source_rows.columns]]
        .to_dict(orient="records")
    )
    audit = read_audit_log()
    patient_audit = audit[audit["patient_id"].astype(str) == patient_id]
    timeline = []
    for source in sources:
        for date_field in ("visit_date", "record_entry_date"):
            if source.get(date_field):
                timeline.append({
                    "date": source[date_field],
                    "event": "Source visit" if date_field == "visit_date" else "Source record entered",
                    "source": source.get("data_source") or source.get("cadre"),
                    "source_record_id": source.get("source_record_id"),
                })
    for record in patient_audit.to_dict(orient="records"):
        timeline.append({
            "date": record.get("resolved_at"),
            "event": record.get("resolution_method") or "Conflict review",
            "source": record.get("resolved_by"),
            "reason": record.get("reason"),
        })
    timeline.sort(key=lambda event: str(event.get("date") or ""))

    overrides = (
        decode_manual_overrides(patient_audit.iloc[-1].get("manual_overrides", ""))
        if not patient_audit.empty else {}
    )
    domain = str(feature.get("domain", "")).lower()
    value_fields = DOMAIN_VALUE_FIELDS.get(domain, ())
    resolved_values = {
        field: (
            resolved.get(field)
            if resolved is not None and field in resolved.index and pd.notna(resolved.get(field))
            else feature.get(field)
        )
        for field in value_fields
        if field in feature.index or (resolved is not None and field in resolved.index)
    }
    for override_key, value in overrides.items():
        field = OVERRIDE_FEATURE_FIELDS.get(override_key)
        if field:
            resolved_values[field] = value
    has_conflicts = (
        conflict is not None
        and str(conflict.get("conflict_types") or "") != "no_conflict"
    )
    risk_assessment = assess_final_record(
        feature,
        domain,
        resolved_values=resolved,
        overrides=overrides,
        pending_review=has_conflicts and patient_audit.empty,
    )
    latest = patient_audit.iloc[-1] if not patient_audit.empty else None
    latest_review = (
        {
            "resolution_method": latest.get("resolution_method"),
            "resolved_by": latest.get("resolved_by"),
            "resolved_at": latest.get("resolved_at"),
            "reason": latest.get("reason"),
            "manual_overrides": overrides,
        }
        if latest is not None
        else None
    )
    return _json_safe({
        "patient_id": patient_id,
        "name": conflict.get("name") if conflict is not None else None,
        "domain": feature.get("domain"),
        "district": feature.get("district"),
        "village": feature.get("village"),
        "feature_values": feature.drop(labels=["true_high_risk_reason"], errors="ignore").to_dict(),
        "conflict_types": conflict.get("conflict_types") if conflict is not None else "no_conflict",
        "sources": sources,
        "resolved_values": resolved_values,
        "review_history": [
            {
                "resolution_method": record.get("resolution_method"),
                "resolved_by": record.get("resolved_by"),
                "resolved_at": record.get("resolved_at"),
                "reason": record.get("reason"),
                "manual_overrides": decode_manual_overrides(record.get("manual_overrides", "")),
            }
            for record in patient_audit.to_dict(orient="records")
        ],
        "timeline": timeline,
        "explainability": {
            **risk_assessment,
            "high_risk": risk_assessment["flagged_high"],
        },
        "source_count": int(len(source_rows)),
        "latest_review": latest_review,
    })