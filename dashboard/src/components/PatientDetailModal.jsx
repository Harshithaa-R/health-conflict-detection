import { useEffect, useState } from "react";
import api from "../api/client";
import { formatDate } from "../utils/formatDate";

const VALUE_LABELS = {
  haemoglobin_gdl: "Haemoglobin",
  systolic_bp: "Systolic blood pressure",
  diastolic_bp: "Diastolic blood pressure",
  blood_sugar_fasting: "Fasting blood sugar",
  weight_kg: "Weight",
  fundal_height_cm: "Fundal height",
  anc_visits_count: "ANC visits",
  weight_child_kg: "Child weight",
  height_cm: "Height",
  muac_cm: "MUAC",
  waz_score: "Weight-for-age score",
  haz_score: "Height-for-age score",
  haemoglobin_child: "Child haemoglobin",
  bmi: "BMI",
  hba1c: "HbA1c",
  creatinine: "Creatinine",
  immunization_score: "Immunization score",
  bcg_given: "BCG recorded",
  opv0_given: "OPV 0 recorded",
  opv1_given: "OPV 1 recorded",
  opv2_given: "OPV 2 recorded",
  opv3_given: "OPV 3 recorded",
  dpt1_given: "DPT 1 recorded",
  dpt2_given: "DPT 2 recorded",
  dpt3_given: "DPT 3 recorded",
  hepatitis_b_given: "Hepatitis B recorded",
  measles_given: "Measles recorded",
  mmr_given: "MMR recorded",
  pentavalent_given: "Pentavalent recorded",
  vitamin_a_given: "Vitamin A recorded",
  ifa_child_given: "Child IFA recorded",
  deworming_given: "Deworming recorded",
  developmental_milestone_met: "Developmental milestone recorded",
  fasting_blood_sugar: "Fasting glucose",
  postprandial_blood_sugar: "Postprandial glucose",
  bp_systolic_reading1: "Systolic blood pressure",
  bp_diastolic_reading1: "Diastolic blood pressure",
  missed_doses_count: "Missed doses",
  hiv_coinfection: "HIV coinfection",
  chronic_condition: "Chronic condition",
};

function display(value) {
  if (value === null || value === undefined || value === "") return "Not recorded";
  if (typeof value === "number") return Number.isInteger(value) ? value : value.toFixed(2);
  return String(value);
}

export default function PatientDetailModal({ patientId, onClose }) {
  const [patient, setPatient] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api.get(`/patients/${encodeURIComponent(patientId)}`)
      .then(response => { if (active) setPatient(response.data); })
      .catch(() => { if (active) setError("Patient details could not be loaded."); });
    const closeOnEscape = event => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      active = false;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [patientId, onClose]);

  return (
    <div role="presentation" onClick={onClose} style={{
      position: "fixed", inset: 0, zIndex: 150, display: "grid", placeItems: "center",
      padding: 16, background: "rgba(0,0,0,0.72)",
    }}>
      <section role="dialog" aria-modal="true" aria-labelledby="patient-detail-title"
        onClick={event => event.stopPropagation()} style={{
          width: "min(960px, 100%)", maxHeight: "90vh", overflowY: "auto",
          padding: 24, borderRadius: 14, color: "white", background: "#0f1623",
          border: "1px solid rgba(255,255,255,0.12)",
        }}>
        <header style={{ display: "flex", justifyContent: "space-between", gap: 12, marginBottom: 18 }}>
          <div>
            <h2 id="patient-detail-title" style={{ fontSize: 20, marginBottom: 5 }}>
              {patient?.name || "Patient details"}
            </h2>
            <p style={{ color: "#94a3b8", fontSize: 13 }}>
              {patientId} {patient && `· ${patient.domain} · ${patient.district} · ${patient.village}`}
            </p>
          </div>
          <button type="button" aria-label="Close patient details" onClick={onClose}
            style={{ height: 36, padding: "0 12px", color: "white", background: "#1e293b", border: 0, borderRadius: 7, cursor: "pointer" }}>
            Close
          </button>
        </header>
        {error && <p role="alert" style={{ color: "#fca5a5" }}>{error}</p>}
        {!patient && !error && <p role="status" style={{ color: "#94a3b8" }}>Loading patient record…</p>}
        {patient && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: 16 }}>
            <section style={{ padding: 16, borderRadius: 10, background: "#111c2c" }}>
              <h3 style={{ fontSize: 14, marginBottom: 10 }}>Health risk screening</h3>
              <p style={{ marginTop: 10, fontSize: 13, fontWeight: 700 }}>
                {patient.explainability.status === "pending_review"
                  ? "Review the conflicting values before screening"
                  : patient.explainability.status === "insufficient_data"
                    ? "Not assessed — required health information is missing"
                    : patient.explainability.status === "assessed"
                      ? patient.explainability.high_risk
                        ? "Potential health risks identified"
                        : "No health risk indicators identified"
                      : "Screening is unavailable"}
              </p>
              <p style={{ color: "#94a3b8", fontSize: 12, lineHeight: 1.5 }}>
                Screening indicators are for review and are not a diagnosis.
              </p>
              <ul style={{ paddingLeft: 18, marginTop: 10, color: "#fbbf24", fontSize: 12, lineHeight: 1.7 }}>
                {patient.explainability.signals.length
                  ? patient.explainability.signals.map(signal => (
                    <li key={signal.key}>{signal.label}</li>
                  ))
                  : patient.explainability.status === "assessed" && <li>No indicators identified.</li>}
              </ul>
              <div style={{ marginTop: 12 }}>
                <h4 style={{ color: "#93c5fd", fontSize: 12, marginBottom: 8 }}>
                  {patient.explainability.status === "pending_review"
                    ? "Values for review"
                    : "Reviewed values"}
                </h4>
                {Object.entries(patient.resolved_values || {}).map(([key, value]) => (
                  <p key={key} style={{ color: "#cbd5e1", fontSize: 12, marginTop: 4 }}>
                    {VALUE_LABELS[key] || key.replaceAll("_", " ")}: {display(value)}
                  </p>
                ))}
              </div>
            </section>

            <section style={{ padding: 16, borderRadius: 10, background: "#111c2c" }}>
              <h3 style={{ fontSize: 14, marginBottom: 10 }}>Source provenance ({patient.source_count})</h3>
              {patient.sources.length === 0 && <p style={{ color: "#94a3b8", fontSize: 13 }}>No source rows are available.</p>}
              {patient.sources.map((source, index) => (
                <article key={`${source.source_record_id || source.cadre}-${index}`} style={{
                  padding: "10px 0", borderTop: index ? "1px solid rgba(255,255,255,0.08)" : 0,
                  fontSize: 12, color: "#cbd5e1",
                }}>
                  <strong>{source.data_source || source.cadre || "Source"}</strong>
                  <span style={{ color: "#94a3b8" }}> · reliability weight {display(source.source_reliability)}</span>
                  <p style={{ color: "#94a3b8", marginTop: 4 }}>
                    Record {source.source_record_id || "not identified"} · visit {formatDate(source.visit_date)} · entered {formatDate(source.record_entry_date)}
                  </p>
                </article>
              ))}
            </section>

            <section style={{ padding: 16, borderRadius: 10, background: "#111c2c" }}>
              <h3 style={{ fontSize: 14, marginBottom: 10 }}>Available values by source</h3>
              {patient.sources.map((source, index) => (
                <article key={`${source.source_record_id || source.cadre}-values-${index}`} style={{ marginBottom: 12 }}>
                  <strong style={{ color: "#93c5fd", fontSize: 12 }}>{source.data_source || source.cadre}</strong>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 5, marginTop: 6 }}>
                    {Object.entries(VALUE_LABELS)
                      .filter(([field]) => source[field] !== null && source[field] !== undefined)
                      .map(([field, label]) => (
                        <span key={field} style={{ fontSize: 11, color: "#cbd5e1" }}>{label}: {display(source[field])}</span>
                      ))}
                  </div>
                </article>
              ))}
            </section>

            <section style={{ padding: 16, borderRadius: 10, background: "#111c2c" }}>
              <h3 style={{ fontSize: 14, marginBottom: 5 }}>Record activity</h3>
              <p style={{ color: "#94a3b8", fontSize: 11, lineHeight: 1.5, marginBottom: 10 }}>
                Source visit/entry dates and saved review decisions only. This is not a complete medical history.
              </p>
              {patient.timeline.length === 0 && <p style={{ color: "#94a3b8", fontSize: 13 }}>No dated source or review events are available.</p>}
              <ol style={{ paddingLeft: 20 }}>
                {patient.timeline.map((event, index) => (
                  <li key={`${event.date}-${event.event}-${index}`} style={{ color: "#cbd5e1", fontSize: 12, marginBottom: 10 }}>
                    <strong>{event.event}</strong> · {formatDate(event.date)}
                    <p style={{ color: "#94a3b8", marginTop: 3 }}>{event.source || "Source not recorded"} {event.source_record_id && `· ${event.source_record_id}`}</p>
                    {event.reason && <p style={{ color: "#c4b5fd", marginTop: 3 }}>{event.reason}</p>}
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
      </section>
    </div>
  );
}
