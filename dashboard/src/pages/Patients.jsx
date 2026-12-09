import React, { useEffect, useState, useCallback } from "react";
import api from "../api/client";
import PatientDetailModal from "../components/PatientDetailModal";

function RiskBadge({ status, isHighRisk }) {
  if (status === "pending_review") {
    return (
      <span style={{
        background: "rgba(148,163,184,0.1)", color: "#cbd5e1",
        border: "1px solid rgba(148,163,184,0.2)",
        fontSize: 10, fontWeight: 700,
        padding: "3px 9px", borderRadius: 20,
        display: "inline-flex", alignItems: "center", gap: 4,
      }}>
        Pending conflict review
      </span>
    );
  }
  if (status !== "assessed") {
    return (
      <span style={{
        background: "rgba(148,163,184,0.1)", color: "#cbd5e1",
        border: "1px solid rgba(148,163,184,0.2)",
        fontSize: 10, fontWeight: 700,
        padding: "3px 9px", borderRadius: 20,
      }}>
        Not assessed
      </span>
    );
  }
  if (isHighRisk) {
    return (
      <span style={{
        background: "rgba(239,68,68,0.15)", color: "#fca5a5",
        border: "1px solid rgba(239,68,68,0.3)",
        fontSize: 10, fontWeight: 700,
        padding: "3px 9px", borderRadius: 20,
        display: "inline-flex", alignItems: "center", gap: 4,
      }}>
        <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#ef4444", display: "inline-block" }} />
        Potential health risks identified
      </span>
    );
  }
  return (
    <span style={{
      background: "rgba(16,185,129,0.1)", color: "#6ee7b7",
      border: "1px solid rgba(16,185,129,0.2)",
      fontSize: 10, fontWeight: 700,
      padding: "3px 9px", borderRadius: 20,
      display: "inline-flex", alignItems: "center", gap: 4,
    }}>
      <span style={{ width: 5, height: 5, borderRadius: "50%", background: "#10b981", display: "inline-block" }} />
      No health risk indicators identified
    </span>
  );
}

const selectStyle = {
  background: "rgba(255,255,255,0.04)",
  border: "1px solid rgba(255,255,255,0.08)",
  borderRadius: 8, padding: "9px 12px",
  color: "#9ca3af", fontSize: 13, outline: "none", cursor: "pointer",
};

export default function Patients({ canExport = false }) {
  const [records,   setRecords]   = useState([]);
  const [total,     setTotal]     = useState(0);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState(false);
  const [districts, setDistricts] = useState([]);
  const [summary, setSummary] = useState(null);
  const [selectedPatient, setSelectedPatient] = useState(null);
  const [sortBy, setSortBy] = useState("patient_id");
  const [sortOrder, setSortOrder] = useState("asc");

  const [search,    setSearch]    = useState("");
  const [district,  setDistrict]  = useState("");
  const [riskLevel, setRiskLevel] = useState("");   // "" | "high" | "normal"
  const [page,      setPage]      = useState(1);
  const LIMIT = 50;

  const fetchData = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search)    params.set("search",     search);
    if (district)  params.set("district",   district);
    if (riskLevel) params.set("risk_level", riskLevel);
    params.set("sort_by", sortBy);
    params.set("sort_order", sortOrder);
    params.set("page",  page);
    params.set("limit", LIMIT);

    api.get(`/patients/?${params.toString()}`)
      .then(r => {
        setRecords(r.data.records || []);
        setTotal(r.data.total || 0);
        setLoading(false);
      })
      .catch(() => { setError(true); setLoading(false); });
  }, [search, district, riskLevel, page, sortBy, sortOrder]);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    api.get("/patients/districts").then(r => setDistricts(r.data)).catch(() => {});
    api.get("/patients/summary").then(r => setSummary(r.data)).catch(() => {});
  }, []);

  if (error) return (
    <div style={{ color: "#ef4444", padding: 60, textAlign: "center", fontSize: 14 }}>
      ⚠️ Failed to load patient data.
    </div>
  );

  const totalPages = Math.ceil(total / LIMIT);
  const closeDetails = useCallback(() => setSelectedPatient(null), []);

  return (
    <div>
      {selectedPatient && (
        <PatientDetailModal patientId={selectedPatient} onClose={closeDetails} />
      )}
      <header style={{ marginBottom: 18 }}>
        <h1 style={{ color: "white", fontSize: 22, marginBottom: 5 }}>All Patients</h1>
        <p style={{ color: "#94a3b8", fontSize: 13, lineHeight: 1.5 }}>
          Open a patient to see the screening indicators and final values behind the result. Indicators are not diagnoses; records awaiting conflict review are not screened.
        </p>
      </header>
      {/* Summary bar */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        {[
          { label: "All Patients",   val: summary?.total_patients, active: riskLevel === "",       key: ""       },
          { label: "Potential Indicators", val: summary?.high_risk_patients, active: riskLevel === "high", key: "high" },
          { label: "No Indicators", val: summary?.normal_patients, active: riskLevel === "normal", key: "normal" },
          { label: "Not Assessed", val: summary?.risk_not_assessed_patients, active: riskLevel === "unassessed", key: "unassessed" },
        ].map(f => (
          <button
            key={f.key}
            onClick={() => { setRiskLevel(f.key); setPage(1); }}
            style={{
              background: f.active ? "rgba(59,130,246,0.15)" : "rgba(255,255,255,0.04)",
              border: `1px solid ${f.active ? "rgba(59,130,246,0.4)" : "rgba(255,255,255,0.08)"}`,
              borderRadius: 8, padding: "8px 16px",
              color: f.active ? "#60a5fa" : "#6b7280",
              fontSize: 13, fontWeight: f.active ? 600 : 400,
              cursor: "pointer",
            }}
          >
            {f.label}{f.val != null ? ` · ${Number(f.val).toLocaleString()}` : ""}
          </button>
        ))}
      </div>

      {/* Search + filters */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
        <div style={{
          flex: 1,
          background: "rgba(255,255,255,0.04)",
          border: "1px solid rgba(255,255,255,0.08)",
          borderRadius: 8, padding: "9px 14px",
          display: "flex", alignItems: "center", gap: 8,
        }}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#4b5563" strokeWidth="2">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
          </svg>
          <input
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
            placeholder="Search by name, patient ID (W00001), district, or village…"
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

        <select value={district} onChange={e => { setDistrict(e.target.value); setPage(1); }} style={selectStyle}>
          <option value="">All Districts</option>
          {districts.map(d => <option key={d} value={d}>{d}</option>)}
        </select>

        <select value={riskLevel} onChange={e => { setRiskLevel(e.target.value); setPage(1); }} style={selectStyle}>
          <option value="">All Screening Results</option>
          <option value="high">Potential Indicators Only</option>
          <option value="normal">No Indicators Only</option>
          <option value="unassessed">Not Assessed Only</option>
        </select>
        <label style={{ display: "flex", alignItems: "center", gap: 7, color: "#94a3b8", fontSize: 12 }}>
          Sort
          <select aria-label="Sort patients" value={sortBy}
            onChange={event => { setSortBy(event.target.value); setPage(1); }} style={selectStyle}>
            <option value="patient_id">Patient ID</option>
            <option value="name">Name</option>
          </select>
        </label>
        <button type="button" onClick={() => setSortOrder(order => order === "asc" ? "desc" : "asc")}
          aria-label={`Current order ${sortOrder}, toggle sort order`}
          style={{ ...selectStyle, cursor: "pointer" }}>
          {sortOrder === "asc" ? "Ascending" : "Descending"}
        </button>
        {canExport && (
          <a href={`${api.defaults.baseURL}/patients/export.csv?${new URLSearchParams({
            ...(search ? { search } : {}),
            ...(district ? { district } : {}),
            ...(riskLevel ? { risk_level: riskLevel } : {}),
          })}`}
            style={{ ...selectStyle, color: "#93c5fd", textDecoration: "none", display: "inline-flex", alignItems: "center" }}>
            Export filtered CSV
          </a>
        )}
      </div>

      {/* Result count */}
      <div style={{ fontSize: 13, color: "#4b5563", marginBottom: 12 }}>
        Showing <span style={{ color: "#9ca3af" }}>{records.length}</span> of{" "}
        <span style={{ color: "white", fontWeight: 600 }}>{total.toLocaleString()}</span> patients
      </div>

      {/* Table */}
      <div style={{
        background: "#0f1623", borderRadius: 14,
        border: "1px solid rgba(255,255,255,0.07)", overflow: "hidden",
      }}>
        <div style={{ overflowX: "auto" }}>
        {/* Header */}
        <div style={{
          display: "grid",
          gridTemplateColumns: "1fr 1.5fr 1fr 1fr 1.5fr 0.8fr",
          minWidth: 760,
          padding: "11px 20px",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
          fontSize: 10, color: "#374151", letterSpacing: "1.5px", fontWeight: 600,
        }}>
          <span>PATIENT ID</span>
          <span>NAME</span>
          <span>DOMAIN</span>
          <span>DISTRICT</span>
          <span>HEALTH SCREENING</span>
          <span>DETAILS</span>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: "center", color: "#4b5563", fontSize: 13 }}>Loading…</div>
        ) : records.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "#4b5563", fontSize: 13 }}>
            No patients match your filters.
          </div>
        ) : (
          records.map((r, i) => {
            return (
              <div key={r.patient_id} style={{
                display: "grid",
                gridTemplateColumns: "1fr 1.5fr 1fr 1fr 1.5fr 0.8fr",
                minWidth: 760,
                padding: "12px 20px",
                borderBottom: i < records.length - 1 ? "1px solid rgba(255,255,255,0.03)" : "none",
                background: i % 2 === 0 ? "#0f1623" : "rgba(255,255,255,0.012)",
                alignItems: "center",
                cursor: "pointer",
              }}
                role="button"
                tabIndex={0}
                aria-label={`Open patient details for ${r.name || r.patient_id}`}
                onClick={() => setSelectedPatient(r.patient_id)}
                onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedPatient(r.patient_id);
                  }
                }}
                onMouseEnter={e => e.currentTarget.style.background = "rgba(59,130,246,0.04)"}
                onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? "#0f1623" : "rgba(255,255,255,0.012)"}
              >
                <span style={{ fontFamily: "monospace", color: "#9ca3af", fontSize: 12 }}>
                  {r.patient_id}
                </span>
                <span style={{ color: "#e2e8f0", fontSize: 13, fontWeight: 500 }}>
                  {r.name || "—"}
                </span>
                <span style={{ color: "#94a3b8", fontSize: 12, textTransform: "capitalize" }}>
                  {r.domain || "—"}
                </span>
                <span style={{ color: "#6b7280", fontSize: 12 }}>{r.district}</span>
                <span>
                  <RiskBadge
                    status={r.risk_assessment_status}
                    isHighRisk={r.predicted_high_risk === 1}
                  />
                </span>
                <span style={{ color: "#6b7280", fontSize: 12 }}>View details</span>
              </div>
            );
          })
        )}
        </div>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div style={{ display: "flex", justifyContent: "center", gap: 8, marginTop: 16, alignItems: "center" }}>
          <button disabled={page === 1} onClick={() => setPage(p => p - 1)}
            style={{
              background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 6, padding: "6px 14px",
              color: page === 1 ? "#374151" : "#9ca3af",
              fontSize: 12, cursor: page === 1 ? "not-allowed" : "pointer",
            }}>← Prev</button>
          <span style={{ fontSize: 13, color: "#4b5563" }}>
            Page {page} of {totalPages} · {total.toLocaleString()} total
          </span>
          <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)}
            style={{
              background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 6, padding: "6px 14px",
              color: page === totalPages ? "#374151" : "#9ca3af",
              fontSize: 12, cursor: page === totalPages ? "not-allowed" : "pointer",
            }}>Next →</button>
        </div>
      )}
    </div>
  );
}