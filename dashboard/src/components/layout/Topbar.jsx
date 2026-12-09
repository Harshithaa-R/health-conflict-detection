import React, { useState } from "react";
import api from "../../api/client";

const PAGE_TITLES = {
  dashboard:   "Supervisor Dashboard",
  conflicts:   "Conflict Queue",
  patients:    "All Patients",
  "data-quality": "Data Quality Review",
  reliability: "Source Reliability",
  analytics:   "Analytics Engine",
  audit:       "Audit Trail",
  admin:       "Administration",
};

export default function Topbar({ page, patientSummary, notifications = [], showNotifs, setShowNotifs, user, onLogout, onNavigate }) {
  const unread = notifications.filter(n => n.urgent).length;
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  const logOut = async () => {
    setLogoutError("");
    try {
      await onLogout();
    } catch {
      setLogoutError("Could not sign out. Check your connection and try again.");
    }
  };

  const changePassword = async event => {
    event.preventDefault();
    setPasswordError("");
    setPasswordBusy(true);
    try {
      await api.put("/auth/me/password", {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setShowPasswordForm(false);
      setCurrentPassword("");
      setNewPassword("");
      window.dispatchEvent(new Event("auth-expired"));
    } catch (error) {
      const detail = error.response?.data?.detail;
      setPasswordError(typeof detail === "string" ? detail : "Could not change the password. Try again.");
    } finally {
      setPasswordBusy(false);
    }
  };

  return (
    <div className="app-topbar" style={{
      height: 64,
      background: "#0d1117",
      borderBottom: "1px solid rgba(255,255,255,0.06)",
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "0 28px",
      position: "sticky",
      top: 0,
      zIndex: 10,
    }}>
      {/* Left: page title */}
      <span style={{ fontSize: 18, fontWeight: 700, color: "white", letterSpacing: "-0.3px" }}>
        {PAGE_TITLES[page] || "Dashboard"}
      </span>

      {/* Right: pipeline summary pills + bell */}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>

        {/* Pipeline summary — replaces useless search bar */}
        {patientSummary && (
          <div style={{ display: "flex", gap: 8 }}>
            <div style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 8, padding: "6px 14px",
              display: "flex", alignItems: "center", gap: 6,
            }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#3b82f6" }} />
              <span style={{ fontSize: 12, color: "#9ca3af" }}>
                <span style={{ color: "white", fontWeight: 600 }}>{patientSummary.total_patients.toLocaleString()}</span> patients
              </span>
            </div>
            <div style={{
              background: "rgba(239,68,68,0.08)",
              border: "1px solid rgba(239,68,68,0.2)",
              borderRadius: 8, padding: "6px 14px",
              display: "flex", alignItems: "center", gap: 6,
            }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#ef4444" }} />
              <span style={{ fontSize: 12, color: "#fca5a5" }}>
                <span style={{ fontWeight: 600 }}>{patientSummary.high_risk_patients.toLocaleString()}</span> post-review rule flags
              </span>
            </div>
            <div style={{
              background: "rgba(16,185,129,0.08)",
              border: "1px solid rgba(16,185,129,0.2)",
              borderRadius: 8, padding: "6px 14px",
              display: "flex", alignItems: "center", gap: 6,
            }}>
              <div style={{ width: 6, height: 6, borderRadius: "50%", background: "#10b981" }} />
              <span style={{ fontSize: 12, color: "#6ee7b7" }}>
                <span style={{ fontWeight: 600 }}>{patientSummary.district_count}</span> districts in loaded data
              </span>
            </div>
          </div>
        )}

        {/* Notification bell */}
        <div style={{ position: "relative" }}>
          <button
            type="button"
            aria-label={`${unread} notifications require attention`}
            onClick={e => { e.stopPropagation(); setShowNotifs(!showNotifs); }}
            style={{
              width: 36, height: 36, borderRadius: 8,
              background: showNotifs ? "rgba(59,130,246,0.15)" : "rgba(255,255,255,0.04)",
              border: `1px solid ${showNotifs ? "rgba(59,130,246,0.4)" : "rgba(255,255,255,0.08)"}`,
              display: "flex", alignItems: "center", justifyContent: "center",
              cursor: "pointer", position: "relative",
            }}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2">
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
              <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            </svg>
            {unread > 0 && (
              <span style={{
                position: "absolute", top: 6, right: 6,
                width: 8, height: 8, borderRadius: "50%",
                background: "#ef4444", border: "1.5px solid #0d1117",
              }} />
            )}
          </button>

          {showNotifs && (
            <div onClick={e => e.stopPropagation()} style={{
              position: "absolute", top: 44, right: 0,
              width: 360,
              background: "#0f1623",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 12,
              boxShadow: "0 20px 40px rgba(0,0,0,0.5)",
              zIndex: 100,
              overflow: "hidden",
            }}>
              <div style={{
                padding: "14px 16px",
                borderBottom: "1px solid rgba(255,255,255,0.06)",
                display: "flex", justifyContent: "space-between", alignItems: "center",
              }}>
                <span style={{ fontSize: 14, fontWeight: 700, color: "white" }}>Workload reminders</span>
                <span style={{
                  background: "rgba(239,68,68,0.15)", color: "#fca5a5",
                  fontSize: 10, fontWeight: 700,
                  padding: "2px 8px", borderRadius: 10, border: "1px solid rgba(239,68,68,0.2)",
                }}>
                  {unread} require attention
                </span>
              </div>

              {notifications.map(n => (
                <button key={n.id} type="button" onClick={() => {
                  if (n.page && onNavigate) onNavigate(n.page);
                  setShowNotifs(false);
                }} style={{
                  width: "100%", textAlign: "left", color: "inherit", cursor: n.page ? "pointer" : "default",
                  padding: "14px 16px",
                  borderBottom: "1px solid rgba(255,255,255,0.04)",
                  display: "flex", gap: 12,
                  background: n.urgent ? "rgba(239,68,68,0.03)" : "transparent",
                  border: "none", font: "inherit",
                }}>
                  <div style={{
                    width: 34, height: 34, borderRadius: 8, flexShrink: 0,
                    background: n.type === "pipeline"
                      ? "rgba(16,185,129,0.15)"
                      : n.type === "risk"
                      ? "rgba(245,158,11,0.15)"
                      : "rgba(239,68,68,0.15)",
                    display: "flex", alignItems: "center", justifyContent: "center",
                  }}>
                    {n.type === "conflict" && (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2">
                        <circle cx="12" cy="12" r="10"/>
                        <line x1="12" y1="8" x2="12" y2="12"/>
                        <line x1="12" y1="16" x2="12.01" y2="16"/>
                      </svg>
                    )}
                    {n.type === "pipeline" && (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#10b981" strokeWidth="2">
                        <polyline points="20 6 9 17 4 12"/>
                      </svg>
                    )}
                    {n.type === "risk" && (
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2">
                        <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/>
                        <line x1="12" y1="9" x2="12" y2="13"/>
                        <line x1="12" y1="17" x2="12.01" y2="17"/>
                      </svg>
                    )}
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 600, color: "white", marginBottom: 3 }}>{n.title}</div>
                    <div style={{ fontSize: 12, color: "#6b7280", lineHeight: "1.5" }}>{n.body}</div>
                  </div>
                </button>
              ))}

              <div style={{ padding: "10px 16px" }}>
                <p style={{ fontSize: 11, color: "#374151", margin: 0, textAlign: "center" }}>
                  Workload reminders use the currently loaded records and saved review log.
                </p>
              </div>
            </div>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginLeft: 4 }}>
          <span style={{ color: "#94a3b8", fontSize: 12, whiteSpace: "nowrap" }}>
            {user?.name} · <span style={{ textTransform: "capitalize" }}>{user?.role}</span>
          </span>
          <button
            type="button"
            onClick={() => { setPasswordError(""); setShowPasswordForm(true); }}
            style={{
              background: "transparent", border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 8, padding: "8px 11px", color: "#94a3b8",
              fontSize: 12, cursor: "pointer", whiteSpace: "nowrap",
            }}
          >
            Change password
          </button>
          <button
            type="button"
            onClick={logOut}
            style={{
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.1)",
              borderRadius: 8, padding: "8px 11px",
              color: "#cbd5e1", fontSize: 12, fontWeight: 600, cursor: "pointer",
            }}
          >
            Log out
          </button>
        </div>
      </div>
      {logoutError && (
        <div role="alert" style={{ position: "absolute", right: 28, top: 54, color: "#fca5a5", fontSize: 12 }}>
          {logoutError}
        </div>
      )}
      {showPasswordForm && (
        <div onClick={() => setShowPasswordForm(false)} style={{
          position: "fixed", inset: 0, zIndex: 200, display: "grid", placeItems: "center",
          background: "rgba(0,0,0,0.7)", padding: 20,
        }}>
          <form onSubmit={changePassword} onClick={event => event.stopPropagation()} style={{
            width: "100%", maxWidth: 400, padding: 24, borderRadius: 12,
            background: "#0f1623", border: "1px solid rgba(255,255,255,0.12)",
          }}>
            <h2 style={{ color: "white", fontSize: 18, marginBottom: 8 }}>Change password</h2>
            <p style={{ color: "#94a3b8", fontSize: 13, marginBottom: 20 }}>
              Use at least 12 characters. You will need to sign in again after the change.
            </p>
            <label htmlFor="current-password" style={{ display: "block", color: "#cbd5e1", fontSize: 12, marginBottom: 6 }}>
              Current password
            </label>
            <input id="current-password" type="password" autoComplete="current-password" required
              value={currentPassword} onChange={event => setCurrentPassword(event.target.value)}
              style={{ width: "100%", padding: 10, marginBottom: 14, color: "white", background: "#090d14", border: "1px solid #293548", borderRadius: 7 }} />
            <label htmlFor="new-password" style={{ display: "block", color: "#cbd5e1", fontSize: 12, marginBottom: 6 }}>
              New password
            </label>
            <input id="new-password" type="password" autoComplete="new-password" minLength={12} required
              value={newPassword} onChange={event => setNewPassword(event.target.value)}
              style={{ width: "100%", padding: 10, marginBottom: 14, color: "white", background: "#090d14", border: "1px solid #293548", borderRadius: 7 }} />
            {passwordError && <p role="alert" style={{ color: "#fca5a5", fontSize: 12, marginBottom: 12 }}>{passwordError}</p>}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" onClick={() => setShowPasswordForm(false)} style={{
                padding: "9px 13px", color: "#cbd5e1", background: "transparent",
                border: "1px solid rgba(255,255,255,0.12)", borderRadius: 7, cursor: "pointer",
              }}>Cancel</button>
              <button type="submit" disabled={passwordBusy} style={{
                padding: "9px 13px", color: "white", background: "#2563eb",
                border: 0, borderRadius: 7, cursor: passwordBusy ? "wait" : "pointer",
              }}>{passwordBusy ? "Updating…" : "Update password"}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}