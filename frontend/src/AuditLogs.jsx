import { useEffect, useState, useCallback } from "react";
import { api } from "./api";

const fmt = (d) => new Date(d).toLocaleString();

export default function AuditLogs({ onLogout }) {
  const [logs, setLogs] = useState([]);
  const [verifyResult, setVerifyResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const fail = useCallback(
    (err) => {
      if (err.status === 401) onLogout();
      else setError(err.message);
    },
    [onLogout]
  );

  const load = useCallback(async () => {
    try {
      setLogs(await api("/api/audit"));
      setError("");
    } catch (err) {
      fail(err);
    }
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleVerify() {
    setBusy(true);
    setError("");
    try {
      setVerifyResult(await api("/api/audit/verify"));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleExportCheckpoint() {
    setError("");
    try {
      const cp = await api("/api/audit/checkpoint");
      const blob = new Blob([JSON.stringify(cp, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `audit-checkpoint-seq-${cp.seq}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      fail(err);
    }
  }

  return (
    <>
      <div className="card">
        <h3>Tamper-evident audit log</h3>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <button onClick={handleVerify} disabled={busy}>
            {busy ? "Verifying..." : "Verify Log"}
          </button>
          <button className="secondary" onClick={handleExportCheckpoint}>
            Export Checkpoint
          </button>
          <button className="secondary" onClick={load}>
            Refresh
          </button>
        </div>
        {verifyResult && (
          <p className={verifyResult.valid ? "granted" : "denied"} style={{ marginTop: "0.75rem" }}>
            {verifyResult.valid
              ? `VALID — ${verifyResult.totalCount} entries verified (latest seq: ${verifyResult.latestSeq})`
              : `INVALID at seq ${verifyResult.brokenSeq} — ${verifyResult.reason}`}
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <p className="muted">
          Entries are append-only and chained with HMAC-SHA256. Save exported checkpoints outside the database to detect full chain rewrites.
        </p>
      </div>

      <div className="card">
        <h3>Audit entries</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Seq</th>
                <th>Time (server)</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Target</th>
                <th>Details</th>
                <th>Entry Hash</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l._id}>
                  <td>{l.seq}</td>
                  <td>{fmt(l.createdAt)}</td>
                  <td>
                    {l.actor}
                    {l.actorRole ? ` (${l.actorRole})` : ""}
                  </td>
                  <td>{l.action}</td>
                  <td>{l.target || "-"}</td>
                  <td>{l.details && Object.keys(l.details).length ? JSON.stringify(l.details) : "-"}</td>
                  <td title={l.entryHash}>{l.entryHash.slice(0, 14)}...</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
