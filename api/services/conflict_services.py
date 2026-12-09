import math

import pandas as pd

from api.services.data_loader import CONFLICTS, FEATURES, RELIABILITY, RESOLVED


CONFLICT_VALUE_FIELDS = {
    "haemoglobin_conflict": ("haemoglobin_gdl", "Haemoglobin"),
    "blood_pressure_conflict": ("systolic_bp", "Systolic blood pressure"),
    "blood_sugar_conflict": ("blood_sugar_fasting", "Fasting blood sugar"),
    "anc_visit_conflict": ("anc_visits_count", "ANC visits"),
    "weight_conflict": ("weight_kg", "Weight"),
    "fundal_height_conflict": ("fundal_height_cm", "Fundal height"),
    "bp_diastolic_conflict": ("diastolic_bp", "Diastolic blood pressure"),
    "bp_systolic_conflict": ("systolic_bp", "Systolic blood pressure"),
    "child_height_conflict": ("height_cm", "Child height"),
    "child_weight_conflict": ("weight_child_kg", "Child weight"),
    "creatinine_conflict": ("creatinine", "Creatinine"),
    "fasting_glucose_conflict": ("fasting_blood_sugar", "Fasting glucose"),
    "haz_conflict": ("haz_score", "Height-for-age score"),
    "hba1c_conflict": ("hba1c", "HbA1c"),
    "missed_doses_conflict": ("missed_doses_count", "Missed doses"),
    "muac_conflict": ("muac_cm", "MUAC"),
    "postprandial_glucose_conflict": ("postprandial_blood_sugar", "Postprandial glucose"),
    "waz_conflict": ("waz_score", "Weight-for-age score"),
}
for _field in (
    "bcg_given", "dpt1_given", "dpt2_given", "dpt3_given",
    "hepatitis_b_given", "measles_given", "mmr_given", "opv0_given",
    "opv1_given", "opv2_given", "opv3_given", "pentavalent_given",
):
    CONFLICT_VALUE_FIELDS[f"immunization_conflict_{_field}"] = (
        _field,
        _field.replace("_given", "").replace("_", " ").upper(),
    )

LEGACY_RESOLVED_FIELDS = {
    "haemoglobin": "haemoglobin_gdl",
    "blood_pressure": "systolic_bp",
    "blood_sugar": "blood_sugar_fasting",
    "anc_visits": "anc_visits_count",
    "weight": "weight_kg",
    "fundal_height": "fundal_height_cm",
}

DOMAIN_VALUE_FIELDS = {
    "maternal": (
        "haemoglobin_gdl", "systolic_bp", "diastolic_bp",
        "blood_sugar_fasting", "weight_kg", "fundal_height_cm",
        "anc_visits_count",
    ),
    "child": (
        "weight_child_kg", "height_cm", "muac_cm", "waz_score",
        "haz_score", "haemoglobin_child", "immunization_score",
        "bcg_given", "opv1_given", "dpt1_given", "measles_given",
        "pentavalent_given", "developmental_milestone_met",
    ),
    "chronic": (
        "hba1c", "fasting_blood_sugar", "postprandial_blood_sugar",
        "bp_systolic_reading1", "bp_diastolic_reading1",
        "missed_doses_count", "hiv_coinfection", "chronic_condition",
        "creatinine", "bmi",
    ),
}


def _json_value(value):
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    if hasattr(value, "item"):
        value = value.item()
    if isinstance(value, float) and not math.isfinite(value):
        return None
    return value


def _row_for_patient(frame, patient_id):
    rows = frame[frame["patient_id"].astype(str) == str(patient_id)]
    return None if rows.empty else rows.iloc[0]


def get_patient_conflict(patient_id):
    conflict = _row_for_patient(CONFLICTS, patient_id)
    if conflict is None:
        return {"error": "Patient not found"}

    feature = _row_for_patient(FEATURES, patient_id)
    if feature is None:
        return {"error": "Patient feature record not found"}

    source_rows = RELIABILITY[RELIABILITY["patient_id"].astype(str) == str(patient_id)]
    resolved = _row_for_patient(RESOLVED, patient_id)

    sources = []
    value_columns = {item[0] for item in CONFLICT_VALUE_FIELDS.values()}
    value_columns.update(
        field
        for fields in DOMAIN_VALUE_FIELDS.values()
        for field in fields
    )
    for _, row in source_rows.iterrows():
        values = {
            column: _json_value(row[column])
            for column in value_columns
            if column in row.index
        }
        sources.append({
            "name": _json_value(row.get("name")),
            "cadre": _json_value(row.get("cadre")),
            "data_source": _json_value(row.get("data_source")),
            "source_record_id": _json_value(row.get("source_record_id")),
            "reliability": _json_value(row.get("source_reliability")),
            "values": values,
            "haemoglobin": _json_value(row.get("haemoglobin_gdl")),
            "blood_pressure": _json_value(row.get("systolic_bp")),
            "blood_sugar": _json_value(row.get("blood_sugar_fasting")),
            "anc_visits": _json_value(row.get("anc_visits_count")),
            "weight": _json_value(row.get("weight_kg")),
            "fundal_height": _json_value(row.get("fundal_height_cm")),
        })

    raw_conflicts = str(conflict.get("conflict_types") or "")
    conflict_fields = [field.strip() for field in raw_conflicts.split(",") if field.strip()]
    conflicting_values = []
    for field in conflict_fields:
        source_field, label = CONFLICT_VALUE_FIELDS.get(
            field,
            (field.removesuffix("_conflict"), field.removesuffix("_conflict").replace("_", " ").title()),
        )
        dataset_value = (
            resolved.get(source_field)
            if resolved is not None
            and source_field in resolved.index
            and pd.notna(resolved.get(source_field))
            else feature.get(source_field)
        )
        conflicting_values.append({
            "field": source_field,
            "label": label,
            "dataset_value": _json_value(dataset_value),
            "sources": [
                {
                    "cadre": source["data_source"] or source["cadre"],
                    "source_record_id": source["source_record_id"],
                    "value": source["values"].get(source_field),
                }
                for source in sources
            ],
        })

    domain = str(feature.get("domain", "")).lower()
    value_fields = DOMAIN_VALUE_FIELDS.get(domain, ())
    resolved_values = {
        column: _json_value(
            resolved.get(column)
            if resolved is not None and column in resolved.index and pd.notna(resolved.get(column))
            else feature.get(column)
        )
        for column in value_fields
        if column in feature.index or (resolved is not None and column in resolved.index)
    }
    if domain == "maternal":
        resolved_values.update({
            key: resolved_values.get(column)
            for key, column in LEGACY_RESOLVED_FIELDS.items()
        })
    for field in conflict_fields:
        source_field, _ = CONFLICT_VALUE_FIELDS.get(
            field,
            (field.removesuffix("_conflict"), field.removesuffix("_conflict").replace("_", " ").title()),
        )
        if (
            resolved is None
            or source_field not in resolved.index
            or pd.isna(resolved.get(source_field))
        ):
            resolved_values[source_field] = _json_value(feature.get(source_field))

    risk_field = {
        "maternal": "maternal_risk_score",
        "child": "child_risk_score",
        "chronic": "chronic_risk_score",
    }.get(str(feature.get("domain", "")).lower(), "maternal_risk_score")
    risk_score = _json_value(feature.get(risk_field))
    return {
        "patient_id": str(patient_id),
        "name": _json_value(conflict.get("name")),
        "domain": _json_value(conflict.get("domain")),
        "conflict_types": raw_conflicts,
        "district": _json_value(conflict.get("district")),
        "village": _json_value(conflict.get("village")),
        "sources": sources,
        "conflicting_values": conflicting_values,
        "resolved_values": resolved_values,
        "resolution_value_source": "resolved dataset" if resolved is not None else "feature dataset",
        "predicted_high_risk": int(_json_value(feature.get("predicted_high_risk")) or 0),
        "risk_score": risk_score,
        "risk_score_type": risk_field,
    }
