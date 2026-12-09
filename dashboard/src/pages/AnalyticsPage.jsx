import { useEffect, useState } from "react";
import api from "../api/client";
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

const panelStyle = {
  background: "#0f1623",
  border: "1px solid rgba(255,255,255,0.07)",
  borderRadius: 12,
  padding: 20,
};

function Metric({ label, value, note }) {
  return (
    <article style={panelStyle}>
      <p style={{ color: "#94a3b8", fontSize: 11, letterSpacing: 1 }}>{label}</p>
      <strong style={{ display: "block", color: "white", fontSize: 27, margin: "8px 0" }}>
        {value ?? "—"}
      </strong>
      <p style={{ color: "#64748b", fontSize: 12 }}>{note}</p>
    </article>
  );
}

export default function Analytics() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      api.get("/patients/summary"),
      api.get("/conflicts/breakdown"),
      api.get("/audit/stats"),
      api.get("/audit/trends", { params: { months: 12 } }),
      api.get("/patients/data-quality"),
    ]).then(responses => {
      if (!active) return;
      setData({
        patients: responses[0].data,
        conflicts: responses[1].data,
        audit: responses[2].data,
        trends: responses[3].data,
        quality: responses[4].data,
      });
    }).catch(() => {
      if (active) setError("Analytics data could not be loaded.");
    });
    return () => { active = false; };
  }, []);

  if (error) return <p role="alert" style={{ color: "#fca5a5", padding: 30 }}>{error}</p>;
  if (!data) return <p role="status" style={{ color: "#94a3b8", padding: 30 }}>Loading current data…</p>;

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <header>
        <h1 style={{ color: "white", fontSize: 22, marginBottom: 5 }}>Workload analytics</h1>
        <p style={{ color: "#94a3b8", fontSize: 13 }}>
          Current review workload, source-data quality, and recorded staff activity.
        </p>
      </header>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
        <Metric label="PATIENT RECORDS" value={data.patients.total_patients.toLocaleString()} note="Records in current view" />
        <Metric label="POTENTIAL INDICATORS" value={data.patients.high_risk_patients.toLocaleString()} note="Prototype screening; not diagnoses" />
        <Metric label="SCREENING NOT AVAILABLE" value={data.patients.risk_not_assessed_patients.toLocaleString()} note="Pending review or required information missing" />
        <Metric label="CONFLICTS AWAITING REVIEW" value={data.conflicts.active_conflicts.toLocaleString()} note="No staff decision in audit log" />
        <Metric
          label="SAVED AUDIT DECISIONS"
          value={data.audit.audit_records.toLocaleString()}
          note={`${data.audit.total_resolved} match current conflicts · ${data.audit.historical_records} historical`}
        />
        <Metric label="MISSING SOURCE-FIELD ROWS" value={data.quality.missing_source_field_rows.toLocaleString()} note="Structural check; verify in source system" />
      </div>
      <section style={panelStyle}>
        <h2 style={{ color: "white", fontSize: 15, marginBottom: 4 }}>Open cases by conflicting fields</h2>
        <p style={{ color: "#64748b", fontSize: 12, marginBottom: 14 }}>
          Number of distinct patients in the unresolved queue, grouped by the number of conflicting fields.
        </p>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={data.conflicts.by_field_count}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
            <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 12 }} />
            <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="count" name="Open records" fill="#60a5fa" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </section>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))", gap: 18 }}>
        <section style={panelStyle}>
          <h2 style={{ color: "white", fontSize: 15, marginBottom: 4 }}>Open cases by district</h2>
          <p style={{ color: "#64748b", fontSize: 12, marginBottom: 14 }}>
            Helps compare current review workload across districts.
          </p>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={data.conflicts.by_district} margin={{ bottom: 36 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis dataKey="label" angle={-25} textAnchor="end" interval={0}
                tick={{ fill: "#94a3b8", fontSize: 10 }} />
              <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="count" name="Open cases" fill="#f59e0b" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </section>
        <section style={panelStyle}>
          <h2 style={{ color: "white", fontSize: 15, marginBottom: 4 }}>Most common conflict fields</h2>
          <p style={{ color: "#64748b", fontSize: 12, marginBottom: 14 }}>
            Counts how often each field appears in an open patient record.
          </p>
          <ResponsiveContainer width="100%" height={280}>
            <BarChart data={data.conflicts.by_conflict_type} layout="vertical" margin={{ left: 12, right: 12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
              <XAxis type="number" allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 11 }} />
              <YAxis type="category" dataKey="label" width={125} tick={{ fill: "#94a3b8", fontSize: 10 }} />
              <Tooltip />
              <Bar dataKey="count" name="Open cases" fill="#c084fc" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </section>
      </div>
      <section style={panelStyle}>
        <h2 style={{ color: "white", fontSize: 15, marginBottom: 4 }}>Missing source fields</h2>
        <p style={{ color: "#64748b", fontSize: 12, marginBottom: 14 }}>
          Source rows with blank values in the fields checked by the data-quality review.
        </p>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={data.quality.missing_by_field}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
            <XAxis dataKey="field" interval={0} angle={-20} textAnchor="end" height={55}
              tick={{ fill: "#94a3b8", fontSize: 10 }} />
            <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="count" name="Rows missing value" fill="#fb7185" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </section>
      <section style={panelStyle}>
        <h2 style={{ color: "white", fontSize: 15, marginBottom: 4 }}>Recorded review activity by month</h2>
        <p style={{ color: "#64748b", fontSize: 12, marginBottom: 14 }}>{data.trends.note}</p>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={data.trends.months}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
            <XAxis dataKey="month" tick={{ fill: "#94a3b8", fontSize: 11 }} />
            <YAxis allowDecimals={false} tick={{ fill: "#94a3b8", fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="model_weighted_acceptances" name="Model-weighted accepted" stackId="review" fill="#60a5fa" />
            <Bar dataKey="manual_overrides" name="Manual overrides" stackId="review" fill="#c084fc" />
          </BarChart>
        </ResponsiveContainer>
      </section>
    </div>
  );
}
