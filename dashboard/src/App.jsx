import { useState, useEffect, useCallback } from "react";
import Sidebar from "./components/layout/Sidebar";
import Topbar from "./components/layout/Topbar";
import LoginPage from "./components/LoginPage";
import Dashboard from "./pages/DashboardPage";
import Conflicts from "./pages/ConflictsPage";
import Patients from "./pages/Patients";
import Reliability from "./pages/ReliabilityPage";
import Analytics from "./pages/AnalyticsPage";
import Audit from "./pages/Audit";
import AdminPage from "./pages/AdminPage";
import DataQualityPage from "./pages/DataQualityPage";
import api from "./api/client";
import { formatDateTime } from "./utils/formatDate";

const SIDEBAR_W = 260;
const IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const ROLE_PAGES = {
  admin: ["dashboard", "conflicts", "patients", "data-quality", "reliability", "analytics", "audit", "admin"],
  clinician: ["dashboard", "conflicts", "patients", "data-quality", "reliability", "analytics", "audit"],
  analyst: ["dashboard", "conflicts", "patients", "data-quality", "reliability", "analytics", "audit"],
  chw: ["dashboard", "conflicts", "patients"],
};

function App() {
  const [page, setPage]             = useState("dashboard");
  const [sidebarOpen, setSidebar]   = useState(true);
  const [conflictCount, setCount]   = useState(null);
  const [patientSummary, setSummary] = useState(null);
  const [workload, setWorkload] = useState(null);
  const [showNotifs, setShowNotifs] = useState(false);
  const [user, setUser] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);
  const visiblePages = user ? (ROLE_PAGES[user.role] || ROLE_PAGES.chw) : [];

  const refreshDashboardData = useCallback(() => {
    if (!user) return Promise.resolve();
    return Promise.allSettled([
      api.get("/conflicts/count"),
      api.get("/patients/summary"),
      api.get("/patients/notifications"),
    ]).then(([countResponse, summaryResponse, workloadResponse]) => {
      if (countResponse.status === "fulfilled") setCount(countResponse.value.data.count);
      if (summaryResponse.status === "fulfilled") setSummary(summaryResponse.value.data);
      if (workloadResponse.status === "fulfilled") setWorkload(workloadResponse.value.data);
    });
  }, [user]);

  useEffect(() => {
    const expireSession = () => {
      setUser(null);
      setCount(null);
      setSummary(null);
      setWorkload(null);
      setPage("dashboard");
      setSessionExpired(true);
    };
    window.addEventListener("auth-expired", expireSession);
    api.get("/auth/me")
      .then(response => setUser(response.data))
      .catch(() => {})
      .finally(() => setAuthChecked(true));
    return () => window.removeEventListener("auth-expired", expireSession);
  }, []);

  useEffect(() => {
    const collapseForSmallScreen = () => setSidebar(window.innerWidth > 760);
    collapseForSmallScreen();
    window.addEventListener("resize", collapseForSmallScreen);
    return () => window.removeEventListener("resize", collapseForSmallScreen);
  }, []);

  useEffect(() => {
    if (!user) return undefined;
    let timer;
    const expireWhenIdle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        api.post("/auth/logout").catch(() => {}).finally(() => {
          setUser(null);
          setCount(null);
          setSummary(null);
          setWorkload(null);
          setPage("dashboard");
          setSessionExpired(true);
        });
      }, IDLE_TIMEOUT_MS);
    };
    const activityEvents = ["pointerdown", "keydown", "scroll", "touchstart"];
    activityEvents.forEach(event => window.addEventListener(event, expireWhenIdle));
    expireWhenIdle();
    return () => {
      window.clearTimeout(timer);
      activityEvents.forEach(event => window.removeEventListener(event, expireWhenIdle));
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    refreshDashboardData();
    const refreshTimer = window.setInterval(refreshDashboardData, 60_000);
    return () => window.clearInterval(refreshTimer);
  }, [user, refreshDashboardData]);

  useEffect(() => {
    if (user && !visiblePages.includes(page)) setPage("dashboard");
  }, [user, page, visiblePages]);

  const signOut = async () => {
    await api.post("/auth/logout");
    setUser(null);
    setCount(null);
    setSummary(null);
    setWorkload(null);
    setPage("dashboard");
  };

  if (!authChecked) {
    return <div role="status" style={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "#94a3b8", background: "#090d14" }}>
      Checking secure session…
    </div>;
  }
  if (!user) {
    return <LoginPage onLogin={account => { setSessionExpired(false); setUser(account); }} sessionExpired={sessionExpired} />;
  }

  const notifications = workload ? [
    ...(workload.outstanding_conflicts > 0 ? [{
      id: "review-queue", type: "conflict", title: "Conflicts awaiting review",
      body: `${workload.outstanding_conflicts.toLocaleString()} conflicts remain without a recorded staff decision.`,
      urgent: true, page: "conflicts",
    }] : []),
    ...(workload.high_risk_unreviewed > 0 ? [{
      id: "high-risk-review", type: "risk", title: "Baseline flags awaiting reconciliation",
      body: `${workload.high_risk_unreviewed.toLocaleString()} unresolved records carry a pre-review feature flag. This is not a post-resolution risk assessment; review the source records first.`,
      urgent: true, page: "conflicts",
    }] : []),
    ...(workload.recent_reviews?.length && ["admin", "clinician", "analyst"].includes(user.role) ? [{
      id: "recent-review", type: "pipeline", title: "Latest recorded review",
      body: `${workload.recent_reviews[0].resolution_method} · ${workload.recent_reviews[0].patient_id} · ${formatDateTime(workload.recent_reviews[0].resolved_at)}`,
      urgent: false, page: "audit",
    }] : []),
  ] : [];

  const sidebarWidth = sidebarOpen ? SIDEBAR_W : 64;

  const renderPage = () => {
    switch (page) {
      case "conflicts":   return <Conflicts
        canResolve={["admin", "clinician"].includes(user.role)}
        canExport={["admin", "clinician", "analyst"].includes(user.role)}
        onQueueChanged={refreshDashboardData}
      />;
      case "patients":    return <Patients canExport={["admin", "clinician", "analyst"].includes(user.role)} />;
      case "data-quality": return <DataQualityPage onOpenConflicts={() => setPage("conflicts")} />;
      case "reliability": return <Reliability />;
      case "analytics":   return <Analytics />;
      case "audit":       return <Audit />;
      case "admin":       return <AdminPage />;
      default:            return <Dashboard setPage={setPage} />;
    }
  };

  return (
    <div style={{ display: "flex", minHeight: "100vh", background: "#090d14" }}>
      <Sidebar
        setPage={setPage}
        activePage={page}
        open={sidebarOpen}
        setOpen={setSidebar}
        conflictCount={conflictCount}
        role={user.role}
        user={user}
        visiblePages={visiblePages}
      />
      <div style={{
        marginLeft: sidebarWidth,
        width: `calc(100vw - ${sidebarWidth}px)`,
        minHeight: "100vh",
        background: "#090d14",
        overflowX: "hidden",
        transition: "margin-left 0.25s ease, width 0.25s ease",
      }}>
        <Topbar
          page={page}
          patientSummary={patientSummary}
          notifications={notifications}
          showNotifs={showNotifs}
          setShowNotifs={setShowNotifs}
          user={user}
          onLogout={signOut}
          onNavigate={setPage}
        />
        <div className="app-content" style={{ padding: "28px" }} onClick={() => setShowNotifs(false)}>
          {renderPage()}
        </div>
      </div>
    </div>
  );
}

export default App;