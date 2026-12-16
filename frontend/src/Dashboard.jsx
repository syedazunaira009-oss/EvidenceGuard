import { useEffect, useState } from "react";
import { api } from "./api";
import Cards from "./Cards";
import Files from "./Files";
import ThemeToggle from "./ThemeToggle";
const fmt = (d) => new Date(d).toLocaleString();

const PAGES = [
  { id: "overview", label: "Overview" },
  { id: "cards", label: "RFID Cards" },
  { id: "files", label: "Evidence Files" },
];

export default function Dashboard({ username, onLogout }) {
  const [page, setPage] = useState("overview");
  const [boxEvents, setBoxEvents] = useState([]);
  const [accessEvents, setAccessEvents] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const [box, access] = await Promise.all([
          api("/api/events/box"),
          api("/api/events/access"),
        ]);
        if (!active) return;
        setBoxEvents(box);
        setAccessEvents(access);
        setError("");
      } catch (err) {
        if (!active) return;
        if (err.status === 401) onLogout();
        else setError(err.message);
      }
    }
    load();
    const timer = setInterval(load, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [onLogout]);

  const latest = boxEvents[0];
  const granted = accessEvents.filter((e) => e.decision === "GRANTED").length;
  const denied = accessEvents.filter((e) => e.decision === "DENIED").length;
  const title = PAGES.find((p) => p.id === page).label;

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">E</div>
          <span>EvidenceGuard</span>
        </div>
        <div className="nav-label">Menu</div>
        <nav className="nav">
          {PAGES.map((p) => (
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
            <div className="avatar">{username.charAt(0).toUpperCase()}</div>
                        <span className="muted">{username}</span>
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

              <div className="card">
                <h3>Access decisions</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Time</th><th>Device</th><th>Card UID</th><th>Decision</th><th>Owner</th></tr>
                    </thead>
                    <tbody>
                      {accessEvents.map((e) => (
                        <tr key={e._id}>
                          <td>{fmt(e.createdAt)}</td>
                          <td>{e.deviceId}</td>
                          <td>{e.cardUid}</td>
                          <td className={e.decision.toLowerCase()}>{e.decision}</td>
                          <td>{e.ownerName || "-"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="card">
                <h3>Box events</h3>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr><th>Time</th><th>Device</th><th>State</th></tr>
                    </thead>
                    <tbody>
                      {boxEvents.map((e) => (
                        <tr key={e._id}>
                          <td>{fmt(e.createdAt)}</td>
                          <td>{e.deviceId}</td>
                          <td className={e.state.toLowerCase()}>{e.state}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <p className="muted">Box and access tables refresh automatically every 5 seconds.</p>
            </>
          )}

          {page === "cards" && <Cards onLogout={onLogout} />}
          {page === "files" && <Files onLogout={onLogout} />}
        </div>
      </div>
    </div>
  );
}