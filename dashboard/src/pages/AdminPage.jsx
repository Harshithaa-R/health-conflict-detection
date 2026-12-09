import { useCallback, useEffect, useState } from "react";
import api from "../api/client";

const panelStyle = {
  background: "#0f1623",
  border: "1px solid rgba(255,255,255,0.08)",
  borderRadius: 12,
  padding: 20,
};
const inputStyle = {
  padding: 9, color: "white", background: "#090d14",
  border: "1px solid #293548", borderRadius: 7,
};
const roles = ["admin", "clinician", "analyst", "chw"];

export default function AdminPage() {
  const [users, setUsers] = useState([]);
  const [references, setReferences] = useState(null);
  const [events, setEvents] = useState([]);
  const [form, setForm] = useState({ email: "", name: "", role: "clinician", password: "" });
  const [passwords, setPasswords] = useState({});
  const [edits, setEdits] = useState({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [userResponse, referenceResponse, auditResponse] = await Promise.all([
        api.get("/auth/users"),
        api.get("/admin/reference-data"),
        api.get("/auth/admin-audit"),
      ]);
      setUsers(userResponse.data);
      setReferences(referenceResponse.data);
      setEvents(auditResponse.data);
    } catch {
      setError("Administration data could not be loaded.");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const runAction = async action => {
    setError("");
    setMessage("");
    try {
      await action();
      setMessage("Changes saved.");
      await load();
    } catch (requestError) {
      setError(requestError.response?.data?.detail || "Could not save this change.");
    }
  };

  const createUser = event => {
    event.preventDefault();
    runAction(async () => {
      await api.post("/auth/users", form);
      setForm({ email: "", name: "", role: "clinician", password: "" });
    });
  };

  return (
    <div style={{ display: "grid", gap: 18 }}>
      <header>
        <h1 style={{ fontSize: 22, color: "white", marginBottom: 5 }}>Administration</h1>
        <p style={{ color: "#94a3b8", fontSize: 13 }}>
          Manage staff accounts and access. To add another administrator, create a staff account with the Admin role and give them a temporary password to change after sign-in.
        </p>
      </header>
      {message && <p role="status" style={{ color: "#6ee7b7" }}>{message}</p>}
      {error && <p role="alert" style={{ color: "#fca5a5" }}>{error}</p>}

      <section style={panelStyle}>
        <h2 style={{ color: "white", fontSize: 16, marginBottom: 12 }}>Create staff account</h2>
        <form onSubmit={createUser} style={{ display: "flex", flexWrap: "wrap", gap: 9 }}>
          <input required type="email" placeholder="Staff email" aria-label="Staff email"
            value={form.email} onChange={event => setForm({ ...form, email: event.target.value })} style={inputStyle} />
          <input required maxLength={120} placeholder="Display name" aria-label="Display name"
            value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} style={inputStyle} />
          <select aria-label="Staff role" value={form.role}
            onChange={event => setForm({ ...form, role: event.target.value })} style={inputStyle}>
            {roles.map(role => <option key={role} value={role}>{role === "admin" ? "Admin" : role}</option>)}
          </select>
          <input required minLength={12} maxLength={128} type="password" autoComplete="new-password"
            placeholder="Temporary password (12+ chars)" aria-label="Temporary password"
            value={form.password} onChange={event => setForm({ ...form, password: event.target.value })} style={inputStyle} />
          <button type="submit" style={{ padding: "9px 14px", color: "white", background: "#2563eb", border: 0, borderRadius: 7, cursor: "pointer" }}>
            Create account
          </button>
        </form>
      </section>

      <section style={panelStyle}>
        <h2 style={{ color: "white", fontSize: 16, marginBottom: 12 }}>Staff accounts ({users.length})</h2>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 700, color: "#cbd5e1", fontSize: 13 }}>
            <thead><tr style={{ textAlign: "left", color: "#64748b" }}>
              <th style={{ padding: 8 }}>Email</th><th>Name</th><th>Role</th><th>Update account</th><th>Reset password</th>
            </tr></thead>
            <tbody>{users.map(user => (
              <tr key={user.email} style={{ borderTop: "1px solid rgba(255,255,255,0.07)" }}>
                <td style={{ padding: 9 }}>{user.email}</td>
                <td>{user.name}</td>
                <td style={{ textTransform: "capitalize" }}>{user.role}</td>
                <td>
                  <details>
                    <summary style={{ color: "#93c5fd", cursor: "pointer" }}>Edit role/name</summary>
                    <form onSubmit={event => {
                      event.preventDefault();
                      const edit = edits[user.email] || { name: user.name, role: user.role };
                      runAction(() => api.put(`/auth/users/${encodeURIComponent(user.email)}`, edit));
                    }} style={{ display: "grid", gap: 6, padding: 8 }}>
                      <input required aria-label={`Display name for ${user.email}`}
                        value={(edits[user.email] || { name: user.name }).name}
                        onChange={event => setEdits(current => ({
                          ...current,
                          [user.email]: { ...(current[user.email] || { name: user.name, role: user.role }), name: event.target.value },
                        }))} style={inputStyle} />
                      <select aria-label={`Role for ${user.email}`}
                        value={(edits[user.email] || { role: user.role }).role}
                        onChange={event => setEdits(current => ({
                          ...current,
                          [user.email]: { ...(current[user.email] || { name: user.name, role: user.role }), role: event.target.value },
                        }))} style={inputStyle}>
                        {roles.map(role => <option key={role} value={role}>{role}</option>)}
                      </select>
                      <button type="submit" style={{ color: "white", background: "#2563eb", border: 0, padding: 7, borderRadius: 6, cursor: "pointer" }}>Save account</button>
                    </form>
                  </details>
                </td>
                <td>
                  <form onSubmit={event => {
                    event.preventDefault();
                    const password = passwords[user.email] || "";
                    runAction(async () => {
                      await api.put(`/auth/users/${encodeURIComponent(user.email)}/password`, { new_password: password });
                      setPasswords(values => ({ ...values, [user.email]: "" }));
                    });
                  }} style={{ display: "flex", gap: 6 }}>
                    <input type="password" minLength={12} maxLength={128} required autoComplete="new-password"
                      aria-label={`New password for ${user.email}`} placeholder="New password"
                      value={passwords[user.email] || ""}
                      onChange={event => setPasswords(values => ({ ...values, [user.email]: event.target.value }))}
                      style={{ ...inputStyle, width: 145 }} />
                    <button type="submit" style={{ color: "#c4b5fd", background: "transparent", border: 0, cursor: "pointer" }}>Reset</button>
                  </form>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      </section>

      <section style={panelStyle}>
        <h2 style={{ color: "white", fontSize: 16, marginBottom: 8 }}>Loaded reference data</h2>
        <p style={{ color: "#94a3b8", fontSize: 12, marginBottom: 12 }}>
          Read-only snapshot from current source records; this is not a master directory.
          Clinic, village, and CHW provisioning require an authoritative directory integration.
        </p>
        <p style={{ color: "#cbd5e1", fontSize: 13, marginBottom: 8 }}>
          Source cadres: {references?.cadres.join(", ") || "Loading…"}
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {references?.districts.map(location => (
            <span key={location.district} style={{ padding: "7px 10px", borderRadius: 7, color: "#cbd5e1", background: "#111c2c", fontSize: 12 }}>
              {location.district} · {location.villages} villages · {location.patients} patient records
            </span>
          ))}
        </div>
      </section>

      <section style={panelStyle}>
        <h2 style={{ color: "white", fontSize: 16, marginBottom: 10 }}>Recent access-administration changes</h2>
        {events.length === 0 && <p style={{ color: "#94a3b8", fontSize: 13 }}>No account changes recorded yet.</p>}
        {events.map((event, index) => (
          <p key={`${event.created_at}-${index}`} style={{ color: "#cbd5e1", fontSize: 12, padding: "7px 0", borderTop: "1px solid rgba(255,255,255,0.06)" }}>
            {event.created_at} · {event.actor_email} · {event.action.replaceAll("_", " ")} · {event.target_email}
          </p>
        ))}
      </section>
    </div>
  );
}
