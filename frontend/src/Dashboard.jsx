import { useEffect, useState, useCallback } from "react";
import { io } from "socket.io-client";
import { API_URL, api, getToken } from "./api";
import Cards from "./Cards";
import Files from "./Files";
import Users from "./Users";
import AuditLogs from "./AuditLogs";
import ThemeToggle from "./ThemeToggle";

const fmt = (d) => new Date(d).toLocaleString();

const BASE_PAGES = [
  { id: "overview", label: "Overview" },
  { id: "cards", label: "RFID Cards" },
  { id: "files", label: "Evidence Files" },
];

function mergeEvents(existing, incoming) {
  const byId = new Map();
  for (const item of [...incoming, ...existing]) {
    if (item && item._id && !byId.has(item._id)) {
      byId.set(item._id, item);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
    .slice(0, 50);
}

export default function Dashboard({ user, onLogout }) {
  const isAdmin = user.role === "admin";
  const pages = isAdmin
    ? [
        ...BASE_PAGES,
        { id: "users", label: "Users" },
        { id: "audit", label: "Audit Logs" },
      ]
    : BASE_PAGES;
  const [page, setPage] = useState("overview");
  const [boxEvents, setBoxEvents] = useState([]);
  const [accessEvents, setAccessEvents] = useState([]);
  const [syncAlerts, setSyncAlerts] = useState({ logs: [], gaps: [] });
  const [error, setError] = useState("");

  const loadAll = useCallback(async () => {
    const [box, access, sync] = await Promise.all([
      api("/api/events/box"),
      api("/api/events/access"),
      api("/api/events/sync-logs"),
    ]);
    return { box, access, sync };
  }, []);

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        const { box, access, sync } = await loadAll();
        if (!active) return;
        setBoxEvents((prev) => mergeEvents(prev, box));
        setAccessEvents((prev) => mergeEvents(prev, access));
        setSyncAlerts(sync || { logs: [], gaps: [] });
        setError("");
      } catch (err) {
        if (!active) return;
        if (err.status === 401) onLogout();
        else setError(err.message);
      }
    }

    load();
    const timer = setInterval(load, 5000);

    const socket = io(API_URL, {
      auth: (cb) => cb({ token: getToken() }),
    });

    socket.on("box:new", (ev) => {
      if (!active) return;
      setBoxEvents((prev) => mergeEvents(prev, [ev]));
      if (ev.source === "offline-sync") {
        api("/api/events/sync-logs")
          .then((sync) => active && setSyncAlerts(sync || { logs: [], gaps: [] }))
          .catch(() => {});
      }
    });

    socket.on("access:new", (ev) => {
      if (!active) return;
      setAccessEvents((prev) => mergeEvents(prev, [ev]));
      if (ev.source === "offline-sync") {
        api("/api/events/sync-logs")
          .then((sync) => active && setSyncAlerts(sync || { logs: [], gaps: [] }))
          .catch(() => {});
      }
    });

    socket.on("auth_expired", () => {
      socket.disconnect();
      if (active) onLogout();
    });

    socket.on("connect_error", (err) => {
      if (
        err &&
        (err.message === "Login required" ||
          err.message === "Invalid or expired token")
      ) {
        socket.disconnect();
        if (active) onLogout();
      }
    });

    return () => {
      active = false;
      clearInterval(timer);
      socket.disconnect();
    };
  }, [loadAll, onLogout]);

  const latest = boxEvents[0];
  const granted = accessEvents.filter((e) => e.decision === "GRANTED").length;
  const denied = accessEvents.filter((e) => e.decision === "DENIED").length;
  const title = (pages.find((p) => p.id === page) || pages[0]).label;

  const alertLogs = (syncAlerts.logs || []).filter(
    (l) => l.droppedCount > 0 || l.invalidCount > 0 || l.errorCount > 0
  );
  const hasSyncAlerts =
    (syncAlerts.gaps && syncAlerts.gaps.length > 0) || alertLogs.length > 0;

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">E</div>
          <span>EvidenceGuard</span>
        </div>
        <div className="nav-label">Menu</div>
        <nav className="nav">
          {pages.map((p) => (
            <button
              key={p.id}
              className={`nav-item ${page === p.id ? "active" : ""}`}
              onClick={() => setPage(p.id)}
            >
              {p.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">Academic prototype</div>
      </aside>

      <div className="main">
        <header className="topbar">
          <h1>{title}</h1>
          <div className="user">
            <div className="avatar">{user.username.charAt(0).toUpperCase()}</div>
            <span className="muted">{user.username} ({user.role})</span>
            <ThemeToggle />
            <button className="secondary" onClick={onLogout}>Logout</button>
          </div>
        </header>

        <div className="content">
          {error && <p className="error">{error}</p>}

          {page === "overview" && (
            <>
              <div className="stats">
                <div className="stat">
                  <div className="stat-label">Box status</div>
                  <div className={`stat-value ${latest ? latest.state.toLowerCase() : ""}`}>
                    {latest ? latest.state : "-"}
                  </div>
                  <div className="stat-sub">
                    {latest ? `${latest.deviceId}, ${fmt(latest.createdAt)}` : "No box events yet"}
                  </div>
                </div>
                <div className="stat">
                  <div className="stat-label">Access granted</div>
                  <div className="stat-value granted">{granted}</div>
                  <div className="stat-sub">Recent events</div>
                </div>
                <div className="stat">
                  <div className="stat-label">Access denied</div>
                  <div className="stat-value denied">{denied}</div>
                  <div className="stat-sub">Recent events</div>
                </div>
                <div className="stat">
                  <div className="stat-label">Box events</div>
                  <div className="stat-value">{boxEvents.length}</div>
                  <div className="stat-sub">Recent events</div>
                </div>
              </div>

              {hasSyncAlerts && (
                <div className="card">
                  <h3>Sync alerts</h3>
                  {syncAlerts.gaps.map((g) => (
                    <p key={`${g.deviceId}-${g.bootId}`} className="error">
                      {g.deviceId} (boot {g.bootId}): missing seq{" "}
                      {g.ranges
                        .map((r) => (r.fromSeq === r.toSeq ? `${r.fromSeq}` : `${r.fromSeq}-${r.toSeq}`))
                        .join(", ")}
                    </p>
                  ))}
                  {alertLogs.slice(0, 5).map((l) => (
                    <p key={l._id} className="muted">
                      {fmt(l.createdAt)} — {l.deviceId} (boot {l.bootId}):{" "}
                      {l.droppedCount > 0 ? `dropped=${l.droppedCount} ` : ""}
                      {l.invalidCount > 0 ? `invalid=${l.invalidCount} ` : ""}
                      {l.errorCount > 0 ? `error=${l.errorCount}` : ""}
                    </p>
                  ))}
                </div>
              )}

              <div className="card">
                <h3>Access decisions</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Time (server)</th><th>Device</th><th>Card UID</th><th>Decision</th><th>Owner</th><th>Source</th></tr>
                    </thead>
                    <tbody>
                      {accessEvents.map((e) => (
                        <tr key={e._id}>
                          <td>
                            {fmt(e.createdAt)}
                            {e.deviceReportedAt && (
                              <div className="muted">
                                Device time (untrusted): {fmt(e.deviceReportedAt)}
                              </div>
                            )}
                          </td>
                          <td>{e.deviceId}</td>
                          <td>{e.cardUid}</td>
                          <td className={e.decision.toLowerCase()}>{e.decision}</td>
                          <td>{e.ownerName || "-"}</td>
                          <td>{e.source || "live"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="muted">
                  Offline-synced access decisions are evaluated against the RFID card list at sync time, not at tap time.
                </p>
              </div>

              <div className="card">
                <h3>Box events</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Time (server)</th><th>Device</th><th>State</th><th>Source</th></tr>
                    </thead>
                    <tbody>
                      {boxEvents.map((e) => (
                        <tr key={e._id}>
                          <td>
                            {fmt(e.createdAt)}
                            {e.deviceReportedAt && (
                              <div className="muted">
                                Device time (untrusted): {fmt(e.deviceReportedAt)}
                              </div>
                            )}
                          </td>
                          <td>{e.deviceId}</td>
                          <td className={e.state.toLowerCase()}>{e.state}</td>
                          <td>{e.source || "live"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <p className="muted">Overview updates in real time via sockets, with a 5-second refresh fallback.</p>
            </>
          )}

          {page === "cards" && <Cards role={user.role} onLogout={onLogout} />}
          {page === "files" && <Files role={user.role} onLogout={onLogout} />}
          {page === "users" && isAdmin && <Users currentUser={user} onLogout={onLogout} />}
          {page === "audit" && isAdmin && <AuditLogs onLogout={onLogout} />}
        </div>
      </div>
    </div>
  );
}
