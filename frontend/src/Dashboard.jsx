import { useEffect, useState } from "react";
import { api } from "./api";
import Files from "./Files";
import Cards from "./Cards";
const fmt = (d) => new Date(d).toLocaleString();

export default function Dashboard({ username, onLogout }) {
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

  return (
    <div className="page">
      <div className="header">
        <h1>EvidenceGuard</h1>
        <div>
          <span className="muted">Signed in as {username} </span>
          <button className="secondary" onClick={onLogout}>Logout</button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      <div className="card">
        <h3>Box status</h3>
        {latest ? (
          <>
            <div className={`status ${latest.state.toLowerCase()}`}>{latest.state}</div>
            <div className="muted">Device {latest.deviceId}, {fmt(latest.createdAt)}</div>
          </>
        ) : (
          <div className="muted">No box events yet.</div>
        )}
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
      <Cards onLogout={onLogout} />
      <Files onLogout={onLogout} />

      <p className="muted">Box and access tables refresh automatically every 5 seconds.</p>
    </div>
  );
}