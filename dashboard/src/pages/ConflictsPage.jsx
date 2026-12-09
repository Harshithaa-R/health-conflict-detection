import React, { useEffect, useState, useCallback } from "react";
import api from "../api/client";
import {
  DOMAIN_SOURCE_FIELDS,
  FINAL_VALUE_LABELS,
  formatPatientValue,
} from "../utils/patientValues";
import { formatDateTime } from "../utils/formatDate";

const CONFLICT_LABELS = {
  haemoglobin_conflict:    "Haemoglobin Level",
  blood_pressure_conflict: "Blood Pressure",
  blood_sugar_conflict:    "Blood Sugar (Fasting)",
  anc_visit_conflict:      "ANC Visits",
  weight_conflict:         "Body Weight",
  fundal_height_conflict:  "Fundal Height",
};

const OVERRIDE_FIELDS = {
  haemoglobin_conflict: { key: "haemoglobin", label: "Haemoglobin (g/dL)", type: "number" },
  blood_pressure_conflict: { key: "blood_pressure", label: "Systolic blood pressure (mmHg)", type: "number" },
  blood_sugar_conflict: { key: "blood_sugar", label: "Fasting blood sugar (mg/dL)", type: "number" },
  anc_visit_conflict: { key: "anc_visits", label: "ANC visits", type: "number" },
  weight_conflict: { key: "weight", label: "Weight (kg)", type: "number" },
  fundal_height_conflict: { key: "fundal_height", label: "Fundal height (cm)", type: "number" },
  bmi_conflict: { key: "bmi", label: "BMI", type: "number" },
  bp_diastolic_conflict: { key: "bp_diastolic", label: "Diastolic blood pressure", type: "number" },
  bp_systolic_conflict: { key: "bp_systolic", label: "Systolic blood pressure", type: "number" },
  child_height_conflict: { key: "child_height", label: "Child height (cm)", type: "number" },
  child_weight_conflict: { key: "child_weight", label: "Child weight (kg)", type: "number" },
  creatinine_conflict: { key: "creatinine", label: "Creatinine", type: "number" },
  fasting_glucose_conflict: { key: "fasting_glucose", label: "Fasting glucose", type: "number" },
  haz_conflict: { key: "haz", label: "Height-for-age z-score", type: "number" },
  hba1c_conflict: { key: "hba1c", label: "HbA1c", type: "number" },
  missed_doses_conflict: { key: "missed_doses", label: "Missed doses", type: "number" },
  muac_conflict: { key: "muac", label: "Mid-upper arm circumference", type: "number" },
  postprandial_glucose_conflict: { key: "postprandial_glucose", label: "Postprandial glucose", type: "number" },
  waz_conflict: { key: "waz", label: "Weight-for-age z-score", type: "number" },
  immunization_conflict_bcg_given: { key: "immunization_bcg_given", label: "BCG recorded", type: "boolean" },
  immunization_conflict_dpt1_given: { key: "immunization_dpt1_given", label: "DPT 1 recorded", type: "boolean" },
  immunization_conflict_dpt2_given: { key: "immunization_dpt2_given", label: "DPT 2 recorded", type: "boolean" },
  immunization_conflict_dpt3_given: { key: "immunization_dpt3_given", label: "DPT 3 recorded", type: "boolean" },
  immunization_conflict_hepatitis_b_given: { key: "immunization_hepatitis_b_given", label: "Hepatitis B recorded", type: "boolean" },
  immunization_conflict_measles_given: { key: "immunization_measles_given", label: "Measles recorded", type: "boolean" },
  immunization_conflict_mmr_given: { key: "immunization_mmr_given", label: "MMR recorded", type: "boolean" },
  immunization_conflict_opv0_given: { key: "immunization_opv0_given", label: "OPV 0 recorded", type: "boolean" },
  immunization_conflict_opv1_given: { key: "immunization_opv1_given", label: "OPV 1 recorded", type: "boolean" },
  immunization_conflict_opv2_given: { key: "immunization_opv2_given", label: "OPV 2 recorded", type: "boolean" },
  immunization_conflict_opv3_given: { key: "immunization_opv3_given", label: "OPV 3 recorded", type: "boolean" },
  immunization_conflict_pentavalent_given: { key: "immunization_pentavalent_given", label: "Pentavalent recorded", type: "boolean" },
};

function humaniseConflicts(raw) {
  if (!raw || raw === "no_conflict") return "No Conflict";
  return raw.split(",")
    .map(s => CONFLICT_LABELS[s.trim()] || s.trim().replace(/_/g, " ").replace(/conflict/gi, "").trim())
    .join(", ");
}

function ConflictModal({ item, onClose, canResolve, onResolved }) {
  const [detail, setDetail]   = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailError, setDetailError] = useState("");
  const [decision, setDecision] = useState("accept_bayesian");
  const [reason, setReason] = useState("");
  const [overrideValues, setOverrideValues] = useState({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");

  const handleResolve = async event => {
    event.preventDefault();
    setSaving(true);
    setSaveError("");
    try {
      const overrides = Object.fromEntries(
        Object.entries(overrideValues)
          .filter(([, value]) => value !== "")
          .map(([field, value]) => [
            field,
            manualFields.find(candidate => candidate.key === field)?.type === "number"
              ? Number(value)
              : value,
          ])
      );
      await api.post(`/conflicts/resolve/${item.patient_id}`, {
        decision,
        ...(decision === "manual_override" ? { reason } : {}),
        overrides: decision === "manual_override" ? overrides : {},
      });
      await onResolved();
    } catch (error) {
      const message = error.response?.data?.detail;
      setSaveError(typeof message === "string" ? message : "Could not save this decision. Try again.");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!item) return;
    setLoading(true);
    setDetailError("");
    api.get(`/conflicts/${item.patient_id}`)
      .then(r => { setDetail(r.data); setLoading(false); })
      .catch(error => {
        setDetailError(error.response?.data?.detail || "Could not load patient source data. Please retry.");
        setLoading(false);
      });
  }, [item?.patient_id]);

  if (!item) return null;
  const conflictKeys = item.conflict_types && item.conflict_types !== "no_conflict"
    ? item.conflict_types.split(",").map(field => field.trim())
    : [];
  const allFields = conflictKeys.map(field => CONFLICT_LABELS[field] || field.replace(/_/g, " ").replace(/conflict/gi, "").trim());
  const manualFields = conflictKeys.map(field => OVERRIDE_FIELDS[field]).filter(Boolean);
  const sourceFields = DOMAIN_SOURCE_FIELDS[String(detail?.domain || "").toLowerCase()] || [];

  return (
    <div onClick={onClose} style={{
      position: "fixed", inset: 0,
      background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)",
      zIndex: 100, display: "flex", alignItems: "center", justifyContent: "center", padding: 20,
    }}>
      <div onClick={e => e.stopPropagation()} style={{
        background: "#0f1623", borderRadius: 16,
        border: "1px solid rgba(255,255,255,0.1)",
        width: "100%", maxWidth: 720, maxHeight: "85vh", overflowY: "auto", padding: 32,
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
          <div>
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <span style={{
                background: "rgba(255,255,255,0.08)", color: "#9ca3af",
                fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 6,
              }}>{item.num_conflicts} conflicting field{item.num_conflicts > 1 ? "s" : ""}</span>
            </div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: "white", margin: "0 0 4px" }}>{item.name}</h2>
            <p style={{ fontSize: 13, color: "#6b7280", margin: 0 }}>
              <span style={{ fontFamily: "monospace", color: "#9ca3af" }}>{item.patient_id}</span>
              {" · "}{item.district}{" · "}{item.village}
            </p>
          </div>
          <button onClick={onClose} style={{ background: "transparent", border: "none", cursor: "pointer", color: "#4b5563" }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        {allFields.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "12px 0 20px" }}>
            {allFields.map(f => (
              <span key={f} style={{
                background: "rgba(239,68,68,0.1)", color: "#fca5a5",
                fontSize: 11, fontWeight: 600,
                padding: "3px 10px", borderRadius: 20, border: "1px solid rgba(239,68,68,0.2)",
              }}>{f}</span>
            ))}
          </div>
        )}
        {loading ? (
          <div style={{ color: "#4b5563", textAlign: "center", padding: "32px 0" }}>Loading source data…</div>
        ) : detail?.sources ? (
          <>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#9ca3af", marginBottom: 10 }}>
              Values reported by each source
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2,1fr)", gap: 10, marginBottom: 20 }}>
              {detail.sources.map(s => (
                <div key={s.source_record_id || s.cadre} style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 10, padding: 16,
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10, alignItems: "center" }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: "white" }}>{s.cadre}</span>
                    <span style={{
                      background: "#1d4ed8", color: "#93c5fd",
                      fontSize: 10, fontWeight: 600,
                      padding: "2px 8px", borderRadius: 20,
                    }}>Weight: {s.reliability == null ? "—" : `${(s.reliability * 100).toFixed(0)}%`}</span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                    {sourceFields.map(([field, label]) => (
                      <div key={field} style={{ display: "flex", justifyContent: "space-between", gap: 12 }}>
                        <span style={{ fontSize: 11, color: "#64748b" }}>{label}</span>
                        <span style={{ fontSize: 12, fontWeight: 600, color: "white" }}>
                          {formatPatientValue(field, s.values?.[field])}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {detail.review_decision && (
              <div style={{
                background: "rgba(192,132,252,0.07)",
                border: "1px solid rgba(192,132,252,0.2)",
                borderRadius: 10, padding: 14, marginBottom: 16,
              }}>
                <div style={{ color: "#c084fc", fontWeight: 700, fontSize: 12, marginBottom: 8 }}>
                  Human review · {detail.review_decision.resolution_method}
                </div>
                {Object.keys(detail.review_decision.manual_overrides || {}).length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                    {Object.entries(detail.review_decision.manual_overrides).map(([field, value]) => (
                      <span key={field} style={{
                        background: "rgba(255,255,255,0.05)", borderRadius: 6,
                        padding: "6px 9px", color: "#e9d5ff", fontSize: 12,
                      }}>
                        {field.replaceAll("_", " ")}: {value}
                      </span>
                    ))}
                  </div>
                )}
                {detail.review_decision.reason && (
                  <p style={{ color: "#cbd5e1", fontSize: 12, lineHeight: 1.5, margin: 0 }}>
                    {detail.review_decision.reason}
                  </p>
                )}
                <p style={{ color: "#64748b", fontSize: 11, margin: "8px 0 0" }}>
                  Recorded by {detail.review_decision.resolved_by} · {formatDateTime(detail.review_decision.resolved_at)}
                </p>
              </div>
            )}

            {Object.entries(detail.resolved_values || {}).some(([field, value]) =>
              FINAL_VALUE_LABELS[field] && value != null
            ) && <div style={{
              background: "rgba(255,255,255,0.03)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 10, padding: 16, marginBottom: 16,
            }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "#cbd5e1", marginBottom: 10 }}>
                {detail.risk_assessment?.status === "pending_review" ? "Values for review" : "Reviewed values"}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
                {Object.entries(detail.resolved_values || {})
                  .filter(([field, value]) => FINAL_VALUE_LABELS[field] && value != null)
                  .map(([field, value]) => (
                    <div key={field} style={{ background: "rgba(255,255,255,0.04)", borderRadius: 8, padding: 10 }}>
                      <div style={{ fontSize: 10, color: "#64748b", marginBottom: 4 }}>{FINAL_VALUE_LABELS[field]}</div>
                      <div style={{ fontSize: 14, fontWeight: 700, color: "white" }}>{formatPatientValue(field, value)}</div>
                    </div>
                  ))}
              </div>
            </div>}

            <div style={{
              background: detail.risk_assessment?.status === "assessed"
                ? (detail.risk_assessment.flagged_high ? "rgba(239,68,68,0.08)" : "rgba(16,185,129,0.08)")
                : "rgba(148,163,184,0.06)",
              border: `1px solid ${detail.risk_assessment?.status === "assessed"
                ? (detail.risk_assessment.flagged_high ? "rgba(239,68,68,0.2)" : "rgba(16,185,129,0.2)")
                : "rgba(148,163,184,0.18)"}`,
              borderRadius: 10, padding: 14,
              display: "flex", justifyContent: "space-between", alignItems: "center",
            }}>
              <div>
                <div style={{ fontSize: 11, color: "#94a3b8", marginBottom: 4 }}>
                  HEALTH RISK SCREENING
                </div>
                <div style={{ fontSize: 14, fontWeight: 700, color: "#e2e8f0" }}>
                  {detail.risk_assessment?.status === "pending_review"
                    ? "Review the conflicting values before screening"
                    : detail.risk_assessment?.status === "insufficient_data"
                      ? "Not assessed — required health information is missing"
                      : detail.risk_assessment?.flagged_high
                        ? "Potential health risks identified"
                        : "No health risk indicators identified"}
                </div>
              </div>
            </div>
            {detail.risk_assessment?.signals?.length > 0 && (
              <ul style={{ margin: "8px 0 16px", paddingLeft: 20, color: "#fbbf24", fontSize: 12, lineHeight: 1.6 }}>
                {detail.risk_assessment.signals.map(signal => (
                  <li key={signal.key}>{signal.label}</li>
                ))}
              </ul>
            )}
            <p style={{ color: "#64748b", fontSize: 11, lineHeight: 1.5, marginTop: 8 }}>
              Screening indicators support review and are not a diagnosis.
            </p>
            {canResolve && (
              <form onSubmit={handleResolve} style={{
                marginTop: 20, paddingTop: 18,
                borderTop: "1px solid rgba(255,255,255,0.08)",
              }}>
                <h3 style={{ color: "white", fontSize: 14, marginBottom: 10 }}>
                  Record review decision
                </h3>
                <label htmlFor="review-decision" style={{ display: "block", color: "#9ca3af", fontSize: 12, marginBottom: 6 }}>
                  Decision
                </label>
                <select
                  id="review-decision"
                  value={decision}
                  onChange={event => setDecision(event.target.value)}
                  style={{
                    width: "100%", padding: 10, marginBottom: 14,
                    color: "white", background: "#090d14",
                    border: "1px solid rgba(255,255,255,0.12)", borderRadius: 7,
                  }}
                >
                  <option value="accept_bayesian">Accept proposed values</option>
                  <option value="manual_override" disabled={manualFields.length === 0}>
                    Enter manually reviewed values
                  </option>
                </select>
                <p style={{ color: "#94a3b8", fontSize: 12, lineHeight: 1.5, marginBottom: 14 }}>
                  Choose manual correction only when you have verified the value against a source record.
                </p>
                {decision === "manual_override" && (
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12, marginBottom: 14 }}>
                    {manualFields.map(({ key, label, type }) => (
                        <label key={key} style={{ color: "#9ca3af", fontSize: 12 }}>
                          {label}
                          {type === "boolean" ? (
                            <select
                              value={overrideValues[key] || ""}
                              onChange={event => setOverrideValues(values => ({
                                ...values,
                                [key]: event.target.value,
                              }))}
                              style={{
                                display: "block", width: "100%", padding: 9, marginTop: 5,
                                color: "white", background: "#090d14",
                                border: "1px solid rgba(255,255,255,0.12)", borderRadius: 7,
                              }}
                            >
                              <option value="">Select value</option>
                              <option value="yes">Yes</option>
                              <option value="no">No</option>
                              <option value="unknown">Unknown</option>
                            </select>
                          ) : (
                            <input
                              type="number"
                              step="any"
                              value={overrideValues[key] || ""}
                              onChange={event => setOverrideValues(values => ({
                                ...values,
                                [key]: event.target.value,
                              }))}
                              style={{
                                display: "block", width: "100%", padding: 9, marginTop: 5,
                                color: "white", background: "#090d14",
                                border: "1px solid rgba(255,255,255,0.12)", borderRadius: 7,
                              }}
                            />
                          )}
                        </label>
                    ))}
                  </div>
                )}
                {decision === "manual_override" && (
                  <>
                    <label htmlFor="review-reason" style={{ display: "block", color: "#9ca3af", fontSize: 12, marginBottom: 6 }}>
                      Reason for correction (required)
                    </label>
                    <textarea
                      id="review-reason"
                      minLength={10}
                      maxLength={1000}
                      required
                      value={reason}
                      onChange={event => setReason(event.target.value)}
                      placeholder="Enter the source used to verify this correction"
                      rows={3}
                      style={{
                        width: "100%", resize: "vertical", padding: 10, marginBottom: 10,
                        color: "white", background: "#090d14",
                        border: "1px solid rgba(255,255,255,0.12)", borderRadius: 7,
                      }}
                    />
                  </>
                )}
                {saveError && <p role="alert" style={{ color: "#fca5a5", fontSize: 12, marginBottom: 10 }}>{saveError}</p>}
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <button
                    type="submit"
                    disabled={saving || (decision === "manual_override" && reason.trim().length < 10)}
                    style={{
                      background: saving ? "#1e40af" : "#2563eb",
                      color: "white", border: "none", borderRadius: 8,
                      padding: "10px 18px", fontSize: 13, fontWeight: 600,
                      cursor: saving ? "wait" : "pointer",
                    }}
                  >
                    {saving ? "Saving decision…" : "Save review decision"}
                  </button>
                </div>
              </form>
            )}
          </>
        ) : (
          <div role="alert" style={{ color: "#ef4444", fontSize: 13 }}>
            {detailError || "Could not load source data."}
          </div>
        )}
      </div>
    </div>
  );
}

export default function Conflicts({ canResolve = false, canExport = false, onQueueChanged = () => Promise.resolve() }) {
  const [records,    setRecords]    = useState([]);
  const [total,      setTotal]      = useState(0);
  const [loading,    setLoading]    = useState(true);
  const [error,      setError]      = useState(false);
  const [selected,   setSelected]   = useState(null);
  const [showFilter, setShowFilter] = useState(false);
  const [districts,  setDistricts]  = useState([]);
  const [conflictTypes, setConflictTypes] = useState([]);

  // Filter state
  const [search,       setSearch]       = useState("");
  const [district,     setDistrict]     = useState("");
  const [conflictType, setConflictType] = useState("");
  const [hasConflict,  setHasConflict]  = useState("true"); // default: show conflicts only
  const [highRiskOnly, setHighRiskOnly] = useState(false);
  const [page,         setPage]         = useState(1);
  const LIMIT = 50;

  const fetchData = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search)       params.set("search",       search);
    if (district)     params.set("district",     district);
    if (conflictType) params.set("conflict_type", conflictType);
    if (hasConflict !== "") params.set("has_conflict", hasConflict);
    if (highRiskOnly) params.set("high_risk_only", "true");
    params.set("page",  page);
    params.set("limit", LIMIT);

    api.get(`/conflicts/?${params.toString()}`)
      .then(r => {
        setRecords(r.data.records || []);
        setTotal(r.data.total || 0);
        setLoading(false);
      })
      .catch(() => { setError(true); setLoading(false); });
  }, [search, district, conflictType, hasConflict, highRiskOnly, page]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    api.get("/conflicts/districts").then(r => setDistricts(r.data)).catch(() => {});
    api.get("/conflicts/conflict-types").then(r => setConflictTypes(r.data)).catch(() => {});
  }, []);
  useEffect(() => {
  const targetPatient =
    localStorage.getItem("selectedConflictPatient");

  if (!targetPatient) return;

  const patient = records.find(
    r => r.patient_id === targetPatient
  );

  if (patient) {
    setSelected(patient);
    localStorage.removeItem(
      "selectedConflictPatient"
    );
  }
}, [records]);
  const selectStyle = {
    background: "rgba(255,255,255,0.04)",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: 8, padding: "8px 12px",
    color: "#9ca3af", fontSize: 13, cursor: "pointer", outline: "none",
    width: "100%",
  };

  if (error) return (
    <div style={{ color: "#ef4444", padding: 60, textAlign: "center", fontSize: 14 }}>
      ⚠️ Failed to load conflicts. Is the backend running?
    </div>
  );

  const totalPages = Math.ceil(total / LIMIT);

  return (
    <>
      {selected && (
        <ConflictModal
          item={selected}
          onClose={() => setSelected(null)}
          canResolve={canResolve}
          onResolved={async () => {
            setSelected(null);
            fetchData();
            await onQueueChanged();
          }}
        />
      )}

      <div>
        {/* Header */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: 20 }}>
          <div>
            <p style={{ fontSize: 12, color: "#4b5563", margin: "0 0 6px" }}>
              Multi-source data conflicts · Karnataka maternal records
            </p>
            <div style={{ fontSize: 13, color: "#9ca3af" }}>
              Showing <strong style={{ color: "white" }}>{records.length}</strong> of{" "}
              <strong style={{ color: "white" }}>{total}</strong> records
            </div>
            {canExport && (
              <a href={`${api.defaults.baseURL}/conflicts/export.csv?${new URLSearchParams({
                ...(search ? { search } : {}),
                ...(district ? { district } : {}),
                ...(conflictType ? { conflict_type: conflictType } : {}),
              })}`}
                style={{ color: "#93c5fd", fontSize: 12, textDecoration: "none", marginRight: 10 }}>
                Export queue CSV
              </a>
            )}
          </div>
          <button
            onClick={() => setShowFilter(!showFilter)}
            style={{
              background: showFilter ? "rgba(59,130,246,0.15)" : "rgba(255,255,255,0.06)",
              border: `1px solid ${showFilter ? "rgba(59,130,246,0.4)" : "rgba(255,255,255,0.1)"}`,
              borderRadius: 8, padding: "8px 14px",
              color: showFilter ? "#60a5fa" : "#9ca3af",
              fontSize: 13, fontWeight: 600, cursor: "pointer",
              display: "flex", alignItems: "center", gap: 6,
            }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>
            </svg>
            Filters
          </button>
        </div>

        {/* Search bar */}
        <div style={{
          background: "rgba(255,255,255,0.04)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: 8, padding: "10px 16px",
          display: "flex", alignItems: "center", gap: 10,
          marginBottom: 12,
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4b5563" strokeWidth="2">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search by patient name, ID (W00001), district, or village…"
            style={{
              background: "transparent", border: "none", outline: "none",
              color: "#e2e8f0", fontSize: 13, width: "100%",
            }}
          />
          {search && (
            <button onClick={() => { setSearch(""); setPage(1); }}
              style={{ background: "transparent", border: "none", cursor: "pointer", color: "#4b5563" }}>✕</button>
          )}
        </div>

        {/* Filter panel */}
        {showFilter && (
          <div style={{
            background: "#0f1623",
            border: "1px solid rgba(255,255,255,0.07)",
            borderRadius: 10, padding: 20, marginBottom: 16,
          }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14 }}>
              {/* District */}
              <div>
                <div style={{ fontSize: 10, color: "#4b5563", letterSpacing: "1px", fontWeight: 600, marginBottom: 6 }}>DISTRICT</div>
                <select value={district} onChange={e => { setDistrict(e.target.value); setPage(1); }} style={selectStyle}>
                  <option value="">All Districts</option>
                  {districts.map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <label style={{ display: "flex", alignItems: "center", gap: 8, color: "#cbd5e1", fontSize: 13, marginTop: 14 }}>
                <input type="checkbox" checked={highRiskOnly}
                  onChange={event => { setHighRiskOnly(event.target.checked); setPage(1); }} />
                Include only records currently flagged high risk by the model (decision support)
              </label>

              {/* Conflict type */}
              <div>
                <div style={{ fontSize: 10, color: "#4b5563", letterSpacing: "1px", fontWeight: 600, marginBottom: 6 }}>CONFLICT TYPE</div>
                <select value={conflictType} onChange={e => { setConflictType(e.target.value); setPage(1); }} style={selectStyle}>
                  <option value="">All Types</option>
                  {conflictTypes.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
                </select>
              </div>

              {/* Has conflict */}
              <div>
                <div style={{ fontSize: 10, color: "#4b5563", letterSpacing: "1px", fontWeight: 600, marginBottom: 6 }}>RECORD STATUS</div>
                <select value={hasConflict} onChange={e => { setHasConflict(e.target.value); setPage(1); }} style={selectStyle}>
                  <option value="">All Records</option>
                  <option value="true">With Conflicts Only</option>
                  <option value="false">Clean Records Only</option>
                </select>
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <button
                onClick={() => { setSearch(""); setDistrict(""); setConflictType(""); setHasConflict("true"); setPage(1); }}
                style={{
                  background: "transparent", border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 6, padding: "6px 14px",
                  color: "#6b7280", fontSize: 12, cursor: "pointer",
                }}
              >
                Reset Filters
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div style={{
          background: "#0f1623", borderRadius: 14,
          border: "1px solid rgba(255,255,255,0.07)", overflow: "hidden",
        }}>
          <div style={{
            display: "grid", gridTemplateColumns: "1.2fr 1.5fr 1fr 2fr 1fr 0.8fr",
            padding: "12px 20px", borderBottom: "1px solid rgba(255,255,255,0.06)",
            fontSize: 10, color: "#374151", letterSpacing: "1.5px", fontWeight: 600,
          }}>
            <span>PATIENT ID</span>
            <span>NAME</span>
            <span>DISTRICT</span>
            <span>CONFLICTS</span>
            <span>STATUS</span>
            <span>ACTION</span>
          </div>

          {loading ? (
            <div style={{ padding: 40, textAlign: "center", color: "#4b5563", fontSize: 13 }}>Loading…</div>
          ) : records.length === 0 ? (
            <div style={{ padding: 40, textAlign: "center", color: "#4b5563", fontSize: 13 }}>
              No records match your filters.
            </div>
          ) : (
            records.map((item, i) => {
              const isConflict = item.has_conflict;
              return (
                <div key={item.patient_id} style={{
                  display: "grid", gridTemplateColumns: "1.2fr 1.5fr 1fr 2fr 1fr 0.8fr",
                  padding: "13px 20px",
                  borderBottom: i < records.length - 1 ? "1px solid rgba(255,255,255,0.03)" : "none",
                  background: i % 2 === 0 ? "#0f1623" : "rgba(255,255,255,0.012)",
                  alignItems: "center",
                }}
                  onMouseEnter={e => e.currentTarget.style.background = "rgba(59,130,246,0.05)"}
                  onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? "#0f1623" : "rgba(255,255,255,0.012)"}
                >
                  <span style={{ color: "#9ca3af", fontSize: 12, fontFamily: "monospace" }}>{item.patient_id}</span>
                  <span style={{ color: "#e2e8f0", fontSize: 13, fontWeight: 500 }}>{item.name}</span>
                  <span style={{ color: "#6b7280", fontSize: 12 }}>{item.district}</span>
                  <span style={{ color: "#6b7280", fontSize: 12 }}>
                    {item.conflict_label || humaniseConflicts(item.conflict_types)}
                  </span>
                  <span>
                    {isConflict
                      ? <span style={{ color: "#f59e0b", fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
                          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#f59e0b", display: "inline-block" }} />
                          Review
                        </span>
                      : <span style={{ color: "#10b981", fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
                          <span style={{ width: 6, height: 6, borderRadius: "50%", background: "#10b981", display: "inline-block" }} />
                          Clean
                        </span>
                    }
                  </span>
                  <span>
                    {isConflict && (
                      <button
                        onClick={() => setSelected(item)}
                        style={{
                          background: "rgba(29,78,216,0.2)", color: "#60a5fa",
                          border: "1px solid rgba(59,130,246,0.3)",
                          borderRadius: 6, padding: "5px 12px",
                          fontSize: 12, fontWeight: 600, cursor: "pointer",
                        }}
                      >
                        {canResolve ? "Resolve" : "Review"}
                      </button>
                    )}
                  </span>
                </div>
              );
            })
          )}
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 16, alignItems: "center" }}>
            <button
              disabled={page === 1}
              onClick={() => setPage(p => p - 1)}
              style={{
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 6, padding: "6px 14px", color: page === 1 ? "#374151" : "#9ca3af",
                fontSize: 12, cursor: page === 1 ? "not-allowed" : "pointer",
              }}
            >← Prev</button>
            <span style={{ fontSize: 13, color: "#4b5563" }}>
              Page {page} of {totalPages} · {total} total
            </span>
            <button
              disabled={page === totalPages}
              onClick={() => setPage(p => p + 1)}
              style={{
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 6, padding: "6px 14px", color: page === totalPages ? "#374151" : "#9ca3af",
                fontSize: 12, cursor: page === totalPages ? "not-allowed" : "pointer",
              }}
            >Next →</button>
          </div>
        )}
      </div>
    </>
  );
}