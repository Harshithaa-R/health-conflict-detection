export const DOMAIN_SOURCE_FIELDS = {
  maternal: [
    ["haemoglobin_gdl", "Haemoglobin"],
    ["systolic_bp", "Systolic blood pressure"],
    ["diastolic_bp", "Diastolic blood pressure"],
    ["blood_sugar_fasting", "Fasting blood sugar"],
    ["weight_kg", "Weight"],
    ["fundal_height_cm", "Fundal height"],
    ["anc_visits_count", "ANC visits"],
  ],
  child: [
    ["weight_child_kg", "Child weight"],
    ["height_cm", "Child height"],
    ["muac_cm", "MUAC"],
    ["waz_score", "Weight-for-age score"],
    ["haz_score", "Height-for-age score"],
    ["haemoglobin_child", "Child haemoglobin"],
    ["bcg_given", "BCG"],
    ["opv0_given", "OPV 0"],
    ["opv1_given", "OPV 1"],
    ["opv2_given", "OPV 2"],
    ["opv3_given", "OPV 3"],
    ["dpt1_given", "DPT 1"],
    ["dpt2_given", "DPT 2"],
    ["dpt3_given", "DPT 3"],
    ["hepatitis_b_given", "Hepatitis B"],
    ["measles_given", "Measles"],
    ["mmr_given", "MMR"],
    ["pentavalent_given", "Pentavalent"],
  ],
  chronic: [
    ["hba1c", "HbA1c"],
    ["fasting_blood_sugar", "Fasting glucose"],
    ["postprandial_blood_sugar", "Postprandial glucose"],
    ["bp_systolic_reading1", "Systolic blood pressure"],
    ["bp_diastolic_reading1", "Diastolic blood pressure"],
    ["creatinine", "Creatinine"],
    ["bmi", "BMI"],
    ["missed_doses_count", "Missed doses"],
    ["hiv_coinfection", "HIV coinfection"],
    ["chronic_condition", "Chronic condition"],
  ],
};

export const FINAL_VALUE_LABELS = {
  ...Object.fromEntries(
    Object.values(DOMAIN_SOURCE_FIELDS).flat().map(([field, label]) => [field, label])
  ),
  immunization_score: "Immunization score",
  developmental_milestone_met: "Developmental milestone recorded",
};

export function formatPatientValue(field, value) {
  if (value === null || value === undefined || value === "") return "Not recorded";
  if (field.endsWith("_given") || field === "developmental_milestone_met" || field === "hiv_coinfection") {
    if (value === 1 || value === "1" || value === "yes") return "Yes";
    if (value === 0 || value === "0" || value === "no") return "No";
  }
  if (typeof value === "number") {
    return Number.isInteger(value) ? String(value) : Number(value.toFixed(2)).toString();
  }
  return String(value);
}
