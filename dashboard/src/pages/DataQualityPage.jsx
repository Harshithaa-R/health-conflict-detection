import { useCallback, useEffect, useState } from "react";
import api from "../api/client";

const cardStyle = {
  padding: 18, borderRadius: 10, background: "#0f1623",
  border: "1px solid rgba(255,255,255,0.08)",
};

export default function DataQualityPage({ onOpenConflicts }) {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    api.get("/patients/data-quality")
      .then(response => { setReport(response.data); setError(""); })
      .catch(() => setError("Data-quality checks could not be loaded."));
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <header>
        <h1 style={{ color: "white", fontSize: 22, marginBottom: 5 }}>Data quality review</h1>
        <p style={{ color: "#94a3b8", fontSize: 13 }}>
          Structural checks over currently loaded source rows. Flags are prompts to verify, not confirmed errors.
        </p>
      </header>
      {error && <p role="alert" style={{ color: "#fca5a5" }}>{error}</p>}
      {!report && !error && <p role="status" style={{ color: "#94a3b8" }}>Checking loaded source data…</p>}
      {report && (
        <>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
            <div style={cardStyle}>
              <p style={{ color: "#94a3b8", fontSize: 12 }}>Source rows with one or more missing tracked fields</p>
              <strong style={{ display: "block", color: "white", fontSize: 24, marginTop: 6 }}>
                {report.missing_source_field_rows.toLocaleString()}
              </strong>
            </div>
            <div style={cardStyle}>
              <p style={{ color: "#94a3b8", fontSize: 12 }}>Rows with repeated source record IDs</p>
              <strong style={{ display: "block", color: "white", fontSize: 24, marginTop: 6 }}>
                {report.duplicate_source_record_rows.toLocaleString()}
              </strong>
            </div>
            <button type="button" onClick={onOpenConflicts}
              style={{ ...cardStyle, color: "#93c5fd", cursor: "pointer", textAlign: "left" }}>
              Open conflict review queue
            </button>
          </div>
          <p style={{ color: "#94a3b8", fontSize: 12, lineHeight: 1.6 }}>{report.note}</p>
          <section style={{ ...cardStyle, overflowX: "auto" }}>
            <h2 style={{ color: "white", fontSize: 15, marginBottom: 12 }}>Missing source values (first 100 rows)</h2>
            <table style={{ width: "100%", minWidth: 620, borderCollapse: "collapse", color: "#cbd5e1", fontSize: 12 }}>
              <thead><tr style={{ textAlign: "left", color: "#64748b" }}>
                <th style={{ padding: 8 }}>Patient</th><th>Source</th><th>Source record ID</th><th>Missing fields</th>
              </tr></thead>
              <tbody>{report.missing_fields.map((item, index) => (
                <tr key={`${item.source_record_id}-${index}`} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                  <td style={{ padding: 8, fontFamily: "monospace" }}>{item.patient_id}</td>
                  <td>{item.source || "Not recorded"}</td>
                  <td>{item.source_record_id || "Not recorded"}</td>
                  <td>{item.missing_fields.join(", ")}</td>
                </tr>
              ))}</tbody>
            </table>
            {report.missing_source_field_rows > report.missing_fields.length && (
              <p style={{ color: "#64748b", fontSize: 11, marginTop: 10 }}>Showing first 100 flagged rows.</p>
            )}
          </section>
          <section style={{ ...cardStyle, overflowX: "auto" }}>
            <h2 style={{ color: "white", fontSize: 15, marginBottom: 12 }}>Repeated source identifiers (first 100 rows)</h2>
            <table style={{ width: "100%", minWidth: 560, borderCollapse: "collapse", color: "#cbd5e1", fontSize: 12 }}>
              <thead><tr style={{ textAlign: "left", color: "#64748b" }}>
                <th style={{ padding: 8 }}>Patient</th><th>Source</th><th>Cadre</th><th>Source record ID</th>
              </tr></thead>
              <tbody>{report.duplicate_source_records.map((item, index) => (
                <tr key={`${item.source_record_id}-${item.patient_id}-${index}`} style={{ borderTop: "1px solid rgba(255,255,255,0.06)" }}>
                  <td style={{ padding: 8 }}>{item.patient_id}</td><td>{item.data_source}</td><td>{item.cadre}</td><td>{item.source_record_id}</td>
                </tr>
              ))}</tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
