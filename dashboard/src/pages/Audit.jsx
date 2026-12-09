import React, { useEffect, useState, useCallback } from "react";
import api from "../api/client";
import { formatDateTime } from "../utils/formatDate";

const CONFLICT_LABELS = {
  haemoglobin_conflict:    "Haemoglobin",
  blood_pressure_conflict: "Blood Pressure",
  blood_sugar_conflict:    "Blood Sugar",
  anc_visit_conflict:      "ANC Visits",
  weight_conflict:         "Body Weight",
  fundal_height_conflict:  "Fundal Height",
};

function humanise(raw) {
  if (!raw || raw === "no_conflict") return null;
  return raw.split(",")
    .map(s => CONFLICT_LABELS[s.trim()] || s.trim().replace(/_/g, " ").replace(/conflict/gi, "").trim())
    .join(", ");
}

export default function Audit() {
  const [records,   setRecords]   = useState([]);
  const [total,     setTotal]     = useState(0);
  const [stats,     setStats]     = useState(null);
  const [districts, setDistricts] = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState(false);
  const [reportMonth, setReportMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [monthlyReport, setMonthlyReport] = useState(null);

  const [search,   setSearch]   = useState("");
  const [district, setDistrict] = useState("");
  const [page,     setPage]     = useState(1);
  const LIMIT = 50;

  const fetchRecords = useCallback(() => {
    setLoading(true);
    const params = new URLSearchParams();
    if (search)   params.set("search",   search);
    if (district) params.set("district", district);
    params.set("page",  page);
    params.set("limit", LIMIT);

    api.get(`/audit/resolved?${params.toString()}`)
      .then(r => {
        setRecords(r.data.records || []);
        setTotal(r.data.total || 0);
        setLoading(false);
      })
      .catch(() => { setError(true); setLoading(false); });
  }, [search, district, page]);

  useEffect(() => {
    api.get("/audit/stats").then(r => setStats(r.data)).catch(() => {});
    api.get("/conflicts/districts").then(r => setDistricts(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    api.get("/audit/monthly", { params: { month: reportMonth } })
      .then(response => setMonthlyReport(response.data))
      .catch(() => setMonthlyReport(null));
  }, [reportMonth]);

  useEffect(() => { fetchRecords(); }, [fetchRecords]);

  if (error) return (
    <div style={{ color: "#ef4444", padding: 60, textAlign: "center", fontSize: 14 }}>
      ⚠️ Failed to load audit data.
    </div>
  );

  const totalPages   = Math.ceil(total / LIMIT);

  return (
    <div>
      {/* Review totals */}
      <div style={{
        background: "#0f1623", borderRadius: 14,
        border: "1px solid rgba(255,255,255,0.07)",
        padding: "20px 24px", marginBottom: 20,
      }}>
        <h2 style={{ color: "white", fontSize: 15, margin: "0 0 16px" }}>Review overview</h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))", gap: 16 }}>
          {[
            { label: "Current conflicts reviewed", val: stats?.total_resolved, color: "white" },
            { label: "Awaiting review", val: stats?.manual_pending, color: "#f59e0b" },
            { label: "Saved audit decisions", val: stats?.audit_records, color: "#cbd5e1" },
            { label: "Accepted proposed values", val: stats?.auto_resolved, color: "#60a5fa" },
            { label: "Manual corrections", val: stats?.manual_resolved, color: "#c084fc" },
          ].map(metric => (
            <div key={metric.label}>
              <div style={{ fontSize: 21, fontWeight: 700, color: metric.color }}>
                {metric.val?.toLocaleString() ?? "—"}
              </div>
              <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>{metric.label}</div>
            </div>
          ))}
        </div>
        {stats?.historical_records > 0 && (
          <p style={{ color: "#94a3b8", fontSize: 12, margin: "14px 0 0" }}>
            {stats.audit_records} decisions are saved in the audit log. {stats.total_resolved} match conflicts in the current dataset; {stats.historical_records} remain as historical records.
          </p>
        )}
      </div>

      {/* Resolved records table */}
      <div style={{
        display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12,
        background: "#0f1623", borderRadius: 10, padding: 14, marginBottom: 16,
        border: "1px solid rgba(255,255,255,0.07)",
      }}>
        <label htmlFor="audit-report-month" style={{ color: "#94a3b8", fontSize: 13 }}>Monthly review report</label>
        <input id="audit-report-month" type="month" value={reportMonth}
          onChange={event => setReportMonth(event.target.value)}
          style={{ color: "white", background: "#090d14", border: "1px solid #293548", padding: 8, borderRadius: 7 }} />
        <span style={{ color: "#cbd5e1", fontSize: 12 }}>
          {monthlyReport
            ? `${monthlyReport.reviewed_total} reviews · ${monthlyReport.manual_overrides} manual overrides · ${monthlyReport.model_weighted_acceptances} model-weighted acceptances`
            : "No report data for this month"}
        </span>
        <a href={`${api.defaults.baseURL}/audit/export.csv?from_date=${reportMonth}-01&to_date=${reportMonth}-${new Date(Number(reportMonth.slice(0, 4)), Number(reportMonth.slice(5, 7)), 0).getDate()}`}
          style={{ color: "#93c5fd", fontSize: 12, marginLeft: "auto" }}>
          Export monthly audit CSV
        </a>
        <button type="button" onClick={() => window.print()} style={{
          color: "#cbd5e1", background: "transparent", border: "1px solid #334155",
          padding: "8px 10px", borderRadius: 7, cursor: "pointer",
        }}>Print report</button>
      </div>
      <div style={{
        background: "#0f1623", borderRadius: 14,
        border: "1px solid rgba(255,255,255,0.07)", overflow: "hidden",
      }}>
        <div style={{
          padding: "18px 24px",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
        }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: "white", margin: "0 0 4px" }}>
            Supervisor Resolution Log
            <span style={{ fontSize: 12, color: "#4b5563", fontWeight: 400, marginLeft: 8 }}>
              {total.toLocaleString()} total
            </span>
          </h3>
          <p style={{ fontSize: 12, color: "#4b5563", margin: 0 }}>
            Human review decisions and their recorded reasons. Model-weighted values are decision support only; they are not clinical determinations.
          </p>
        </div>

        {/* Search + filter */}
        <div style={{
          padding: "14px 20px",
          borderBottom: "1px solid rgba(255,255,255,0.05)",
          display: "flex", gap: 10,
        }}>
          <div style={{
            flex: 1, background: "rgba(255,255,255,0.04)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 8, padding: "9px 14px",
            display: "flex", alignItems: "center", gap: 8,
          }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#4b5563" strokeWidth="2">
              <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            </svg>
            <input
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search by patient ID, name, district, or village…"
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
          <select
            value={district}
            onChange={e => { setDistrict(e.target.value); setPage(1); }}
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 8, padding: "9px 12px",
              color: "#9ca3af", fontSize: 13, outline: "none", cursor: "pointer",
            }}
          >
            <option value="">All Districts</option>
            {districts.map(d => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>

        {/* Table header */}
        <div style={{
          display: "grid",
          gridTemplateColumns: "1fr 1.1fr 0.8fr 1.2fr 1fr 1fr 1.5fr 1.3fr",
          padding: "10px 20px",
          borderBottom: "1px solid rgba(255,255,255,0.05)",
          fontSize: 10, color: "#374151", letterSpacing: "1.5px", fontWeight: 600,
        }}>
          <span>PATIENT ID</span>
          <span>NAME</span>
          <span>DISTRICT</span>
          <span>CONFLICT TYPE</span>
          <span>METHOD</span>
          <span>REASON / OVERRIDES</span>
          <span>RESOLVED BY</span>
          <span>TIMESTAMP</span>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: "center", color: "#4b5563", fontSize: 13 }}>Loading…</div>
        ) : records.length === 0 ? (
          <div style={{ padding: 40, textAlign: "center", color: "#4b5563", fontSize: 13 }}>
            No records match your search.
          </div>
        ) : (
          records.map((r, i) => {
            const conflictFields = humanise(r.conflict_types);
            const wasConflicted  = !!conflictFields;
            return (
              <div key={r.patient_id} style={{
                display: "grid",
                gridTemplateColumns: "1fr 1.1fr 0.8fr 1.2fr 1fr 1fr 1.5fr 1.3fr",
                padding: "12px 20px",
                borderBottom: i < records.length - 1 ? "1px solid rgba(255,255,255,0.03)" : "none",
                background: i % 2 === 0 ? "#0f1623" : "rgba(255,255,255,0.012)",
                alignItems: "center",
              }}
                onMouseEnter={e => e.currentTarget.style.background = "rgba(255,255,255,0.025)"}
                onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? "#0f1623" : "rgba(255,255,255,0.012)"}
              >
                <span style={{ fontFamily: "monospace", color: "#9ca3af", fontSize: 12 }}>
  {r.patient_id}
</span>

<span style={{ color: "#e2e8f0", fontSize: 13, fontWeight: 500 }}>
  {r.name}
</span>

<span style={{ color: "#6b7280", fontSize: 12 }}>
  {r.district}
</span>

<span style={{ color: "#f59e0b", fontSize: 12 }}>
  {humanise(r.conflict_types)}
</span>

<span style={{ color: "#60a5fa", fontSize: 12, fontWeight: 600 }}>
  {r.resolution_method}
</span>

<span title={r.reason || ""} style={{ color: "#9ca3af", fontSize: 11, lineHeight: 1.4 }}>
  {r.reason || "No reason recorded"}
  {r.manual_overrides && Object.keys(r.manual_overrides).length > 0 && (
    <span style={{ display: "block", color: "#c084fc", marginTop: 4 }}>
      {Object.entries(r.manual_overrides).map(([field, value]) => `${field}: ${value}`).join(", ")}
    </span>
  )}
</span>

<span style={{ color: "#e2e8f0", fontSize: 12 }}>
  {r.resolved_by}
</span>

<span style={{ color: "#9ca3af", fontSize: 12 }}>
  {formatDateTime(r.resolved_at)}
</span>
              </div>
            );
          })
        )}

        {totalPages > 1 && (
          <div style={{
            padding: "14px 20px",
            borderTop: "1px solid rgba(255,255,255,0.05)",
            display: "flex", justifyContent: "center", gap: 8, alignItems: "center",
          }}>
            <button disabled={page === 1} onClick={() => setPage(p => p - 1)}
              style={{
                background: "rgba(255,255,255,0.06)", border: "1px solid rgba(255,255,255,0.1)",
                borderRadius: 6, padding: "6px 14px",
                color: page === 1 ? "#374151" : "#9ca3af",
                fontSize: 12, cursor: page === 1 ? "not-allowed" : "pointer",
              }}>← Prev</button>
            <span style={{ fontSize: 13, color: "#4b5563" }}>
              Page {page} of {totalPages} · {total.toLocaleString()} records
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
    </div>
  );
}