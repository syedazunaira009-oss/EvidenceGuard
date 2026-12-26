import { useEffect, useState, useCallback } from "react";
import { api } from "./api";

const fmt = (d) => new Date(d).toLocaleString();

export default function Files({ role, onLogout }) {
  const isAdmin = role === "admin";
  const [records, setRecords] = useState([]);
  const [logs, setLogs] = useState([]);
  const [regFile, setRegFile] = useState(null);
  const [verifyFiles, setVerifyFiles] = useState({});
  const [inputKey, setInputKey] = useState(0);
  const [verifyKey, setVerifyKey] = useState(0);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const fail = useCallback(
    (err) => {
      if (err.status === 401) onLogout();
      else setError(err.message);
    },
    [onLogout]
  );

  const load = useCallback(async () => {
    try {
      const [r, l] = await Promise.all([api("/api/files"), api("/api/files/logs")]);
      setRecords(r);
      setLogs(l);
    } catch (err) {
      fail(err);
    }
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRegister(e) {
    e.preventDefault();
    if (!regFile) return;
    setError("");
    setMessage("");
    try {
      const fd = new FormData();
      fd.append("file", regFile);
      const rec = await api("/api/files/register", { method: "POST", body: fd });
      setMessage(`Registered ${rec.originalName}`);
      setRegFile(null);
      setInputKey((k) => k + 1);
      load();
    } catch (err) {
      fail(err);
    }
  }

  async function handleVerify(id) {
    const file = verifyFiles[id];
    if (!file) return;
    setError("");
    setMessage("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const log = await api(`/api/files/${id}/verify`, { method: "POST", body: fd });
      setMessage(`Result for ${log.registeredName}: ${log.result}`);
      setVerifyFiles((v) => ({ ...v, [id]: null }));
      setVerifyKey((k) => k + 1);
      load();
    } catch (err) {
      fail(err);
    }
  }

  async function handleDelete(record) {
    const ok = window.confirm(
      `Delete the registered record for "${record.originalName}"?\n\n` +
        `Its reference hash will be removed, so this file can no longer be verified. ` +
        `Past verification logs will be kept.`
    );
    if (!ok) return;
    setError("");
    setMessage("");
    try {
      await api(`/api/files/${record._id}`, { method: "DELETE" });
      setMessage(`Deleted record for ${record.originalName}`);
      load();
    } catch (err) {
      fail(err);
    }
  }

  const cls = (r) =>
    r === "MATCH" ? "granted" : r === "CHANGED" ? "denied" : "muted";

  return (
    <>
      {isAdmin && (
        <div className="card">
          <h3>Register evidence file</h3>
          <form onSubmit={handleRegister}>
            <input
              key={inputKey}
              type="file"
              onChange={(e) => setRegFile(e.target.files[0] || null)}
            />
            <button type="submit" disabled={!regFile}>Register (calculate SHA-256)</button>
          </form>
          {message && <p><b>{message}</b></p>}
          {error && <p className="error">{error}</p>}
          <p className="muted">
            The file itself is not stored. Only its name, size and SHA-256 hash are saved.
          </p>
        </div>
      )}

      {!isAdmin && error && <p className="error">{error}</p>}

      <div className="card">
        <h3>Registered files</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>SHA-256</th>
                <th>Registered</th>
                {isAdmin && <th>Verify</th>}
                {isAdmin && <th>Action</th>}
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r._id}>
                  <td>{r.originalName}</td>
                  <td title={r.sha256}>{r.sha256.slice(0, 16)}...</td>
                  <td>{fmt(r.createdAt)}</td>
                  {isAdmin && (
                    <td>
                      <input
                        key={`${r._id}-${verifyKey}`}
                        type="file"
                        onChange={(e) =>
                          setVerifyFiles((v) => ({ ...v, [r._id]: e.target.files[0] || null }))
                        }
                      />
                      <button disabled={!verifyFiles[r._id]} onClick={() => handleVerify(r._id)}>
                        Verify
                      </button>
                    </td>
                  )}
                  {isAdmin && (
                    <td>
                      <button className="danger" onClick={() => handleDelete(r)}>
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h3>Verification log</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Time</th><th>Registered file</th><th>Checked file</th><th>Result</th></tr>
            </thead>
            <tbody>
              {logs.map((l) => (
                <tr key={l._id}>
                  <td>{fmt(l.createdAt)}</td>
                  <td>{l.registeredName}</td>
                  <td>{l.checkedName || "-"}</td>
                  <td className={cls(l.result)}>{l.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}