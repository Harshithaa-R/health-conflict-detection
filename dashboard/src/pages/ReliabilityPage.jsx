import { useEffect, useState } from "react";
import api from "../api/client";
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

export default function Reliability() {
  const [data, setData] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api.get("/reliability/")
      .then(response => setData(response.data.sort((a, b) => b.source_reliability - a.source_reliability)))
      .catch(() => setError("Source weights could not be loaded."));
  }, []);

  if (error) return <p role="alert" style={{ color: "#fca5a5", padding: 30 }}>{error}</p>;

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <header>
        <h1 style={{ color: "white", fontSize: 22, marginBottom: 5 }}>Source weighting</h1>
        <p style={{ color: "#94a3b8", fontSize: 13 }}>
          Mean source-reliability weights recorded in the loaded dataset, grouped by cadre. These are model inputs—not measured accuracy, quality rankings, or clinical validation.
        </p>
      </header>
      {data.length === 0 && !error
        ? <p role="status" style={{ color: "#94a3b8" }}>Loading source weights…</p>
        : <>
          <section aria-label="Mean source weight by cadre" style={{
            background: "#0f1623", border: "1px solid rgba(255,255,255,0.07)",
            borderRadius: 12, padding: 20,
          }}>
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={data} margin={{ top: 8, right: 12, bottom: 8, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                <XAxis dataKey="cadre" tick={{ fill: "#94a3b8", fontSize: 12 }} />
                <YAxis domain={[0, 1]} tickFormatter={value => `${Math.round(value * 100)}%`} tick={{ fill: "#94a3b8", fontSize: 12 }} />
                <Tooltip formatter={value => [`${(value * 100).toFixed(1)}%`, "Mean assigned weight"]} />
                <Bar dataKey="source_reliability" name="Mean assigned weight" fill="#60a5fa" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </section>
          <div style={{ overflowX: "auto", background: "#0f1623", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 12 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", color: "#cbd5e1", fontSize: 13, minWidth: 420 }}>
              <thead><tr style={{ textAlign: "left", color: "#94a3b8" }}>
                <th scope="col" style={{ padding: 14 }}>Source cadre</th>
                <th scope="col" style={{ padding: 14 }}>Mean assigned weight</th>
                <th scope="col" style={{ padding: 14 }}>Records</th>
              </tr></thead>
              <tbody>{data.map(item => (
                <tr key={item.cadre} style={{ borderTop: "1px solid rgba(255,255,255,0.07)" }}>
                  <th scope="row" style={{ padding: 14, textAlign: "left", fontWeight: 600 }}>{item.cadre}</th>
                  <td style={{ padding: 14 }}>{(item.source_reliability * 100).toFixed(1)}%</td>
                  <td style={{ padding: 14 }}>{item.records.toLocaleString()}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </>}
    </div>
  );
}
