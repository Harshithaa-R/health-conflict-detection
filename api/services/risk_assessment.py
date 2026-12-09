import math

import pandas as pd

from src.risk_prediction.feature_builder import (
    build_child_features,
    build_chronic_features,
    build_maternal_features,
)


OVERRIDE_FEATURE_FIELDS = {
    "haemoglobin": "haemoglobin_gdl",
    "blood_pressure": "systolic_bp",
    "blood_sugar": "blood_sugar_fasting",
    "anc_visits": "anc_visits_count",
    "weight": "weight_kg",
    "fundal_height": "fundal_height_cm",
    "bmi": "bmi",
    "bp_diastolic": "bp_diastolic_reading1",
    "bp_systolic": "bp_systolic_reading1",
    "child_height": "height_cm",
    "child_weight": "weight_child_kg",
    "creatinine": "creatinine",
    "fasting_glucose": "fasting_blood_sugar",
    "haz": "haz_score",
    "hba1c": "hba1c",
    "missed_doses": "missed_doses_count",
    "muac": "muac_cm",
    "postprandial_glucose": "postprandial_blood_sugar",
    "waz": "waz_score",
}
for _field in (
    "bcg_given", "dpt1_given", "dpt2_given", "dpt3_given",
    "hepatitis_b_given", "measles_given", "mmr_given", "opv0_given",
    "opv1_given", "opv2_given", "opv3_given", "pentavalent_given",
):
    OVERRIDE_FEATURE_FIELDS[f"immunization_{_field}"] = _field

DOMAIN_RULES = {
    "maternal": {
        "score_field": "maternal_risk_score",
        "high_threshold": 3,
        "required_fields": (
            "haemoglobin_gdl", "systolic_bp", "blood_sugar_fasting",
            "weight_kg", "fundal_height_cm", "anc_visits_count",
        ),
        "builder": build_maternal_features,
    },
    "child": {
        "score_field": "child_risk_score",
        "high_threshold": 3,
        "required_fields": (
            "muac_cm", "waz_score", "haz_score", "haemoglobin_child",
            "bcg_given", "opv1_given", "dpt1_given", "measles_given",
            "pentavalent_given", "developmental_milestone_met",
        ),
        "builder": build_child_features,
    },
    "chronic": {
        "score_field": "chronic_risk_score",
        "high_threshold": 3,
        "required_fields": (
            "hba1c", "fasting_blood_sugar", "diabetes_medication_adherence",
            "bp_systolic_reading1", "hypertension_medication_adherence",
            "missed_doses_count", "hiv_coinfection", "chronic_condition",
            "creatinine", "bmi",
        ),
        "builder": build_chronic_features,
    },
}

SIGNAL_LABELS = {
    "severe_anaemia": "Severe anaemia indicator",
    "hypertension_risk": "Hypertension risk indicator",
    "diabetes_risk": "Diabetes risk indicator",
    "low_weight_risk": "Low weight indicator",
    "fundal_height_risk": "Fundal height indicator",
    "poor_anc_coverage": "Low ANC coverage indicator",
    "severe_acute_malnutrition": "Severe acute malnutrition indicator",
    "moderate_malnutrition": "Moderate malnutrition indicator",
    "stunting_risk": "Stunting risk indicator",
    "anaemia_child": "Child anaemia indicator",
    "incomplete_immunization": "Incomplete immunization indicator",
    "developmental_delay": "Developmental delay indicator",
    "uncontrolled_diabetes": "Uncontrolled diabetes indicator",
    "high_fasting_glucose": "High fasting glucose indicator",
    "poor_dm_adherence": "Diabetes medication adherence indicator",
    "severe_hypertension": "Severe hypertension indicator",
    "poor_htn_adherence": "Hypertension medication adherence indicator",
    "tb_default_risk": "TB treatment interruption risk indicator",
    "tb_hiv_comorbidity": "TB/HIV comorbidity indicator",
    "cardiometabolic_risk": "Cardiometabolic risk indicator",
    "renal_risk": "Renal risk indicator",
    "obesity_risk": "Obesity indicator",
}


def _normalise_override(value):
    if isinstance(value, str):
        normalized = value.strip().lower()
        if normalized == "yes":
            return 1
        if normalized == "no":
            return 0
        if normalized == "unknown":
            return None
    return value


def assess_final_record(
    feature,
    domain,
    resolved_values=None,
    overrides=None,
    pending_review=False,
):
    domain_key = str(domain or "").lower()
    rules = DOMAIN_RULES.get(domain_key)
    if rules is None:
        return {
            "status": "unsupported_domain",
            "score": None,
            "score_type": None,
            "flagged_high": None,
            "signals": [],
            "missing_inputs": [],
        }

    if pending_review:
        return {
            "status": "pending_review",
            "score": None,
            "score_type": rules["score_field"],
            "flagged_high": None,
            "signals": [],
            "missing_inputs": [],
            "note": "Reconcile the conflicting record before assessing resource-priority indicators.",
        }

    values = feature.to_dict() if hasattr(feature, "to_dict") else dict(feature)
    if resolved_values is not None:
        final_values = (
            resolved_values.to_dict()
            if hasattr(resolved_values, "to_dict")
            else dict(resolved_values)
        )
        values.update({
            field: value
            for field, value in final_values.items()
            if value is not None and not pd.isna(value)
        })
    for override_key, value in (overrides or {}).items():
        feature_field = OVERRIDE_FEATURE_FIELDS.get(override_key)
        if feature_field:
            values[feature_field] = _normalise_override(value)

    missing = [
        field for field in rules["required_fields"]
        if field not in values or pd.isna(values[field])
    ]
    if missing:
        return {
            "status": "insufficient_data",
            "score": None,
            "score_type": rules["score_field"],
            "flagged_high": None,
            "signals": [],
            "missing_inputs": missing,
            "note": "No score is shown because required inputs for this rule set are missing.",
        }

    if domain_key == "chronic":
        condition = values.get("chronic_condition")
        values["chronic_condition"] = (
            str(condition) if condition is not None and not pd.isna(condition) else None
        )

    scored = rules["builder"](pd.DataFrame([values])).iloc[0]
    score = float(scored[rules["score_field"]])
    if not math.isfinite(score):
        return {
            "status": "insufficient_data",
            "score": None,
            "score_type": rules["score_field"],
            "flagged_high": None,
            "signals": [],
            "missing_inputs": [],
            "note": "The rule set could not produce a finite score for this record.",
        }

    return {
        "status": "assessed",
        "score": int(score) if score.is_integer() else score,
        "score_type": rules["score_field"],
        "flagged_high": bool(scored["predicted_high_risk"]),
        "signals": [
            {"key": field, "label": label, "value": int(float(scored[field]))}
            for field, label in SIGNAL_LABELS.items()
            if field in scored.index
            and pd.notna(scored[field])
            and float(scored[field]) > 0
        ],
        "missing_inputs": [],
        "note": (
            "Rule-based decision support recalculated from final record values. "
            "This prototype uses synthetic data and is not clinically validated."
        ),
    }
