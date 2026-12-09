import { useState } from "react";
import api from "../api/client";

export default function LoginPage({ onLogin, sessionExpired }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async event => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const response = await api.post("/auth/login", { email, password });
      onLogin(response.data.user);
    } catch (requestError) {
      setError(requestError.response?.status === 429
        ? "Too many sign-in attempts. Wait a little while before trying again."
        : "Sign-in failed. Check your email and password, then try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main style={{
      minHeight: "100vh",
      display: "grid",
      placeItems: "center",
      padding: 24,
      background: "radial-gradient(ellipse at top, #142239 0%, #090d14 58%)",
    }}>
      <form onSubmit={submit} style={{
        width: "100%",
        maxWidth: 420,
        padding: 36,
        background: "#0f1623",
        border: "1px solid rgba(255,255,255,0.09)",
        borderRadius: 16,
        boxShadow: "0 24px 70px rgba(0,0,0,0.35)",
      }}>
        <div style={{
          width: 42, height: 42, borderRadius: 12, marginBottom: 22,
          display: "grid", placeItems: "center",
          background: "linear-gradient(135deg,#3b82f6,#1d4ed8)",
          fontWeight: 800, fontSize: 19,
        }}>H</div>
        <h1 style={{ fontSize: 23, marginBottom: 8 }}>Sign in to HealthSync</h1>
        <p style={{ color: "#94a3b8", fontSize: 14, lineHeight: 1.6, marginBottom: 24 }}>
          Use your organization account to securely access health record review tools.
        </p>
        {sessionExpired && (
          <div role="status" style={{
            padding: 12, marginBottom: 16, borderRadius: 8,
            background: "rgba(245,158,11,0.1)", color: "#fbbf24", fontSize: 13,
          }}>
            Your session ended. Sign in again to continue.
          </div>
        )}
        {error && (
          <div role="alert" style={{
            padding: 12, marginBottom: 16, borderRadius: 8,
            background: "rgba(239,68,68,0.1)", color: "#fca5a5", fontSize: 13,
          }}>
            {error}
          </div>
        )}
        <label htmlFor="login-email" style={{ display: "block", color: "#cbd5e1", fontSize: 13, marginBottom: 7 }}>
          Email
        </label>
        <input
          id="login-email"
          name="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={event => setEmail(event.target.value)}
          style={{
            width: "100%", padding: "11px 12px", marginBottom: 18,
            background: "#090d14", color: "white", border: "1px solid #293548",
            borderRadius: 8, fontSize: 14,
          }}
        />
        <label htmlFor="login-password" style={{ display: "block", color: "#cbd5e1", fontSize: 13, marginBottom: 7 }}>
          Password
        </label>
        <input
          id="login-password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={event => setPassword(event.target.value)}
          style={{
            width: "100%", padding: "11px 12px", marginBottom: 22,
            background: "#090d14", color: "white", border: "1px solid #293548",
            borderRadius: 8, fontSize: 14,
          }}
        />
        <button type="submit" disabled={submitting} style={{
          width: "100%", padding: 12, border: 0, borderRadius: 8,
          background: submitting ? "#1e40af" : "#2563eb", color: "white",
          fontSize: 14, fontWeight: 700, cursor: submitting ? "wait" : "pointer",
        }}>
          {submitting ? "Signing in…" : "Sign in"}
        </button>
        <p style={{ color: "#64748b", fontSize: 12, lineHeight: 1.5, marginTop: 18, textAlign: "center" }}>
          Access is limited to authorized staff. Model scores are decision support and require human review.
        </p>
      </form>
    </main>
  );
}
