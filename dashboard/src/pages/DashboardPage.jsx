import React, { useEffect, useState } from "react";
import api from "../api/client";
import {
  DOMAIN_SOURCE_FIELDS,
  FINAL_VALUE_LABELS,
  formatPatientValue,
} from "../utils/patientValues";
import {
  PieChart, Pie, Cell, ResponsiveContainer, Tooltip,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
} from "recharts";

const card = {
  background: "#0f1623",
  borderRadius: 12,
  border: "1px solid rgba(255,255,255,0.07)",
  color: "white",
};

function KpiCard({ label, value, sub, color }) {
  return (
    <div style={{ ...card, padding: 24 }}>
      <div style={{ fontSize: 10, color: "#4b5563", letterSpacing: "1.5px", marginBottom: 12, fontWeight: 600 }}>
        {label}
      </div>
      <div style={{ fontSize: 36, fontWeight: 800, color: color || "white", lineHeight: 1, marginBottom: 8 }}>
        {value ?? <span style={{ fontSize: 20, color: "#1f2937" }}>—</span>}
      </div>
      {sub && <div style={{ fontSize: 12, color: "#4b5563" }}>{sub}</div>}
    </div>
  );
}

// Maps raw conflict_types string to a single short human label
const CONFLICT_LABELS = {
  haemoglobin_conflict:    "Haemoglobin Level",
  blood_pressure_conflict: "Blood Pressure",
  blood_sugar_conflict:    "Blood Sugar",
  anc_visit_conflict:      "ANC Visits",
  weight_conflict:         "Body Weight",
  fundal_height_conflict:  "Fundal Height",
};

function primaryConflict(types) {
  if (!types || types === "no_conflict") return "No Conflict";
  const first = types.split(",")[0].trim();
  return CONFLICT_LABELS[first] || first.replace(/_/g, " ").replace(/\bconflict\b/gi, "").trim();
}

function ConflictCard({ item, onClick }) {
  return (
    <div
      onClick={() => onClick(item)}
      style={{
        background: "#0f1623",
        border: "1px solid rgba(255,255,255,0.07)",
        borderRadius: 12, padding: 20,
        cursor: "pointer",
        transition: "border-color 0.2s, transform 0.15s",
        width: "100%",
      }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = "rgba(59,130,246,0.4)"; e.currentTarget.style.transform = "translateY(-2px)"; }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(255,255,255,0.07)"; e.currentTarget.style.transform = "translateY(0)"; }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <span style={{ fontSize: 12, color: "#4b5563", fontWeight: 600 }}>{item.patient_id}</span>
          <span style={{
            background: "rgba(96,165,250,0.15)", color: "#93c5fd",
            fontSize: 10, fontWeight: 700,
            padding: "2px 8px", borderRadius: 4,
          }}>{item.num_conflicts} fields</span>
        </div>
      </div>

      <div style={{ fontSize: 15, fontWeight: 700, color: "white", marginBottom: 4 }}>{item.name}</div>
      <div style={{ fontSize: 12, color: "#4b5563", marginBottom: 12 }}>
        {item.district} · {item.village}
      </div>

      <div style={{
        background: "rgba(255,255,255,0.03)",
        border: "1px solid rgba(255,255,255,0.06)",
        borderRadius: 8, padding: 10,
      }}>
        <div style={{ fontSize: 10, color: "#4b5563", letterSpacing: "1px", marginBottom: 4 }}>CONFLICTING FIELDS</div>
        <div style={{ fontSize: 13, fontWeight: 600, color: "white" }}>
          {primaryConflict(item.conflict_types)}
          {item.num_conflicts > 1 && (
            <span style={{ fontSize: 11, color: "#4b5563", fontWeight: 400 }}>
              {" "}+{item.num_conflicts - 1} more
            </span>
          )}
        </div>
        <div style={{ fontSize: 11, color: "#4b5563", marginTop: 3 }}>
          Across ASHA · ANM · PHC · Anganwadi
        </div>
      </div>
    </div>
  );
}

/* ── Conflict Detail Modal — calls real /conflicts/{patient_id} ── */
function ConflictModal({ item, onClose, setPage }) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [detailError, setDetailError] = useState("");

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
  }, [item]);

  if (!item) return null;

  const allFields = item.conflict_types && item.conflict_types !== "no_conflict"
    ? item.conflict_types.split(",").map(f => {
        const key = f.trim();
        return CONFLICT_LABELS[key] || key.replace(/_/g, " ").replace(/conflict/gi, "").trim();
      })
    : [];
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
        width: "100%", maxWidth: 720,
        maxHeight: "85vh", overflowY: "auto", padding: 32,
      }}>
        {/* Header */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 6 }}>
          <div>
            <div style={{ display: "flex", gap: 8, marginBottom: 8 }}>
              <span style={{
                background: "rgba(255,255,255,0.08)", color: "#9ca3af",
                fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 6,
              }}>
                {item.num_conflicts} conflicting field{item.num_conflicts > 1 ? "s" : ""}
              </span>
            </div>
            <h2 style={{ fontSize: 20, fontWeight: 800, color: "white", margin: "0 0 4px" }}>
              {item.name}
            </h2>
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

        {/* Conflicting fields list */}
        {allFields.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 20, marginTop: 12 }}>
            {allFields.map(f => (
              <span key={f} style={{
                background: "rgba(239,68,68,0.1)", color: "#fca5a5",
                fontSize: 11, fontWeight: 600,
                padding: "3px 10px", borderRadius: 20, border: "1px solid rgba(239,68,68,0.2)",
              }}>{f}</span>
            ))}
          </div>
        )}
        {/* Source values from the loaded records */}
        {loading ? (
          <div style={{ color: "#4b5563", textAlign: "center", padding: "24px 0" }}>Loading source data…</div>
        ) : detail?.sources ? (
          <>
            <div style={{ fontSize: 13, fontWeight: 600, color: "#9ca3af", marginBottom: 10 }}>
              Values reported by each source
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(2, 1fr)", gap: 10, marginBottom: 20 }}>
              {detail.sources.map(s => (
                <div key={s.source_record_id || s.cadre} style={{
                  background: "rgba(255,255,255,0.04)",
                  border: "1px solid rgba(255,255,255,0.08)",
                  borderRadius: 10, padding: 16,
                }}>
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 10 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: "white" }}>{s.cadre}</span>
                    <span style={{
                      background: "#1d4ed8", color: "#93c5fd",
                      fontSize: 10, fontWeight: 600,
                      padding: "2px 8px", borderRadius: 20,
                    }}>
                      Weight: {s.reliability == null ? "—" : `${(s.reliability * 100).toFixed(0)}%`}
                    </span>
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {sourceFields.map(([field, label]) => (
                      <div key={field}>
                        <div style={{ fontSize: 10, color: "#64748b", marginBottom: 2 }}>{label}</div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "white" }}>
                          {formatPatientValue(field, s.values?.[field])}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {Object.entries(detail.resolved_values || {}).some(([field, value]) =>
              FINAL_VALUE_LABELS[field] && value != null
            ) && (
              <div style={{
                background: "rgba(255,255,255,0.03)",
                border: "1px solid rgba(255,255,255,0.08)",
                borderRadius: 10, padding: 14, marginBottom: 16,
              }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#cbd5e1", marginBottom: 10 }}>
                  {detail.risk_assessment?.status === "pending_review" ? "Values for review" : "Reviewed values"}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}>
                  {Object.entries(detail.resolved_values || {})
                    .filter(([field, value]) => FINAL_VALUE_LABELS[field] && value != null)
                    .map(([field, value]) => (
                      <div key={field} style={{ background: "rgba(255,255,255,0.04)", borderRadius: 7, padding: 9 }}>
                        <div style={{ fontSize: 10, color: "#64748b", marginBottom: 3 }}>{FINAL_VALUE_LABELS[field]}</div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "white" }}>{formatPatientValue(field, value)}</div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            <div style={{
              background: detail.risk_assessment?.status === "assessed"
                ? (detail.risk_assessment.flagged_high ? "rgba(239,68,68,0.08)" : "rgba(16,185,129,0.08)")
                : "rgba(148,163,184,0.06)",
              border: `1px solid ${detail.risk_assessment?.status === "assessed"
                ? (detail.risk_assessment.flagged_high ? "rgba(239,68,68,0.2)" : "rgba(16,185,129,0.2)")
                : "rgba(148,163,184,0.18)"}`,
              borderRadius: 10, padding: 14, marginBottom: 20,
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
            <p style={{ color: "#64748b", fontSize: 11, lineHeight: 1.5, marginTop: 8 }}>
              Screening indicators are for review and are not a diagnosis.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
              <button
                type="button"
                onClick={() => {
                  localStorage.setItem("selectedConflictPatient", item.patient_id);
                  setPage("conflicts");
                }}
                style={{ padding: "8px 12px", color: "white", background: "#1d4ed8", border: 0, borderRadius: 7, cursor: "pointer" }}
              >
                Open in Conflict Queue
              </button>
            </div>

          </>
        ) : (
          <div role="alert" style={{ color: "#ef4444", fontSize: 13 }}>
            {detailError || "Could not load source data for this patient."}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Source Reliability sidebar panel ── */
const SOURCE_META = {
  PHC:       { name: "PHC HMIS",         color: "#3b82f6" },
  ANM:       { name: "ANM Records",      color: "#10b981" },
  ASHA:      { name: "ASHA Records",     color: "#f59e0b" },
  ANGANWADI: { name: "Anganwadi ICDS",   color: "#a78bfa" },
};

/* ── Main Dashboard ── */
export default function Dashboard({ setPage }) {
  const [patients,     setPatients]    = useState(null);
  const [conflictSum,  setConflictSum] = useState(null);
  const [topConflicts, setTopConflicts] = useState([]);
  const [reliability,  setReliability] = useState([]);
  const [selected,     setSelected]    = useState(null);
  const [error,        setError]       = useState(false);

  useEffect(() => {
    Promise.all([
      api.get("/patients/summary"),
      api.get("/conflicts/summary"),
      api.get("/conflicts/?has_conflict=true&limit=6&page=1"),
      api.get("/reliability/"),
    ])
      .then(([p, c, cl, r]) => {
        setPatients(p.data);
        setConflictSum(c.data);
        setTopConflicts(cl.data.records || []);
        setReliability(r.data.sort((a, b) => b.source_reliability - a.source_reliability));
      })
      .catch(() => setError(true));
  }, []);

  if (error) return (
    <div style={{ color: "#ef4444", padding: 60, textAlign: "center", fontSize: 14 }}>
      ⚠️ Could not connect to backend. Make sure the FastAPI server is running on port 8000.
    </div>
  );

  const conflictRate = conflictSum && patients
    ? ((conflictSum.patients_with_conflicts / conflictSum.patients_analysed) * 100).toFixed(1)
    : null;

  const pieData = [
    { name: "High rule flag", value: patients?.high_risk_patients || 0 },
    { name: "No high rule flag", value: patients?.normal_patients || 0 },
    { name: "Not assessed", value: patients?.risk_not_assessed_patients || 0 },
  ];

  const barData = [
    { name: "Analysed",   value: conflictSum?.patients_analysed       || 0 },
    { name: "Conflicts",  value: conflictSum?.patients_with_conflicts  || 0 },
    { name: "High rule flag", value: patients?.high_risk_patients || 0 },
  ];

  return (
    <>
      {selected && <ConflictModal item={selected} onClose={() => setSelected(null)} setPage={setPage} />}

      <div style={{ width: "100%" }}>
        {/* KPI row — all real backend values */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 14, marginBottom: 24 }}>
          <KpiCard
            label="TOTAL PATIENTS"
            value={patients?.total_patients}
            color="#3b82f6"
          />
          <KpiCard
  label="RESOLVED CONFLICTS"
  value={conflictSum?.resolved_conflicts}
  color="#10b981"
  sub="Supervisor approved"
/>
          <KpiCard
            label="PATIENTS WITH CONFLICTS"
            value={conflictSum?.patients_with_conflicts}
            color="#f59e0b"
            sub="At least 1 field disagreement"
          />
          <KpiCard
            label="CONFLICT RATE"
            value={conflictRate ? `${conflictRate}%` : null}
            color="#ef4444"
            sub="Of analysed patients"
          />
        </div>

        {/* Risk flags are shown only for assessed final records. */}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 14, marginBottom: 24 }}>
          <KpiCard
            label="POTENTIAL INDICATORS"
            value={patients?.high_risk_patients}
            color="#ef4444"
            sub="Prototype screening; not a diagnosis"
          />
          <KpiCard
            label="NO INDICATORS IDENTIFIED"
            value={patients?.normal_patients}
            color="#10b981"
            sub="Does not establish absence of disease"
          />
          <KpiCard
            label="SCREENING NOT AVAILABLE"
            value={patients?.risk_not_assessed_patients}
            color="#94a3b8"
            sub="Pending review or required data missing"
          />
        </div>

        {/* Conflict Queue + Source Reliability */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 300px", gap: 20, marginBottom: 24 }}>

          {/* Priority Conflict Queue — vertical, real data */}
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
              <div>
                <h2 style={{ fontSize: 17, fontWeight: 700, color: "white", margin: "0 0 3px" }}>
                  Priority Conflict Queue
                  <span style={{
                    background: "rgba(255,255,255,0.08)", color: "#9ca3af",
                    fontSize: 12, padding: "2px 10px", borderRadius: 20, marginLeft: 10,
                  }}>
                    {conflictSum?.patients_with_conflicts ?? "—"} cases
                  </span>
                </h2>
                <p style={{ fontSize: 12, color: "#4b5563", margin: 0 }}>
                  Showing top 6 · Karnataka · Click any card to review
                </p>
              </div>
              <button
                onClick={() => setPage && setPage("conflicts")}
                style={{
                  background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)",
                  borderRadius: 8, padding: "7px 14px",
                  color: "#9ca3af", fontSize: 12, fontWeight: 600, cursor: "pointer",
                }}
              >
                View All →
              </button>
            </div>

            {/* Vertical scroll list */}
            <div style={{
              display: "flex", flexDirection: "column", gap: 10,
              maxHeight: 480, overflowY: "auto",
              paddingRight: 4,
            }}>
              {topConflicts.length === 0 ? (
                <div style={{ color: "#4b5563", padding: 24, textAlign: "center" }}>Loading…</div>
              ) : (
                topConflicts.map((item, i) => (
                  <ConflictCard key={item.patient_id} item={item} index={i} onClick={setSelected} />
                ))
              )}
            </div>
          </div>

          {/* Source Reliability panel */}
          <div style={{ ...card, padding: 24 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "white", marginBottom: 4 }}>Source Weights</div>
            <p style={{ fontSize: 11, color: "#4b5563", margin: "0 0 20px" }}>
              Mean assigned model weight; not measured accuracy
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {reliability.map(r => {
                const meta = SOURCE_META[r.cadre] || { name: r.cadre, color: "#3b82f6" };
                const pct  = (r.source_reliability * 100).toFixed(1);
                return (
                  <div key={r.cadre}>
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontSize: 13, color: "white", fontWeight: 600 }}>{meta.name}</span>
                      </div>
                      <span style={{ fontSize: 13, color: meta.color, fontWeight: 700 }}>{pct}%</span>
                    </div>
                    <div style={{ height: 5, background: "rgba(255,255,255,0.06)", borderRadius: 3, overflow: "hidden", marginBottom: 4 }}>
                      <div style={{
                        height: "100%", width: `${pct}%`,
                        background: meta.color, borderRadius: 3,
                        transition: "width 0.6s ease",
                      }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Charts */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div style={{ ...card, padding: 24 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: "#e2e8f0", marginBottom: 4 }}>Post-review risk-indicator flags</div>
            <p style={{ fontSize: 11, color: "#4b5563", margin: "0 0 16px" }}>
              {patients?.high_risk_patients} high rule flags · {patients?.normal_patients} no high flag · {patients?.risk_not_assessed_patients} not assessed
            </p>
            <ResponsiveContainer width="100%" height={200}>
              <PieChart>
                <Pie data={pieData} dataKey="value" outerRadius={75} innerRadius={40}
                  label={({ name, percent }) => `${(percent * 100).toFixed(0)}%`} labelLine={false}>
                  <Cell fill="#ef4444" /><Cell fill="#10b981" /><Cell fill="#94a3b8" />
                </Pie>
                <Tooltip contentStyle={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 8, color: "white", fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div style={{ display: "flex", gap: 16, justifyContent: "center" }}>
              {[
                { l: "High rule flag", c: "#ef4444" },
                { l: "No high flag", c: "#10b981" },
                { l: "Not assessed", c: "#94a3b8" },
              ].map(x => (
                <div key={x.l} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#6b7280" }}>
                  <div style={{ width: 8, height: 8, borderRadius: "50%", background: x.c }} />{x.l}
                </div>
              ))}
            </div>
          </div>

          <div style={{ ...card, padding: 24 }}>
            <div style={{ fontSize: 14, fontWeight: 600, color: "#e2e8f0", marginBottom: 4 }}>Dataset snapshot</div>
            <p style={{ fontSize: 11, color: "#4b5563", margin: "0 0 16px" }}>
              {conflictSum?.patients_analysed} analysed · {conflictSum?.patients_with_conflicts} with conflicts · {patients?.high_risk_patients} post-review high rule flags
            </p>
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={barData} barSize={40}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                <XAxis dataKey="name" tick={{ fill: "#4b5563", fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: "#4b5563", fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ background: "#1e293b", border: "1px solid #334155", borderRadius: 8, color: "white", fontSize: 12 }} />
                <Bar dataKey="value" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </>
  );
}