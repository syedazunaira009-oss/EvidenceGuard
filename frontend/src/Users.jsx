import { useEffect, useState, useCallback } from "react";
import { api } from "./api";

const fmt = (d) => new Date(d).toLocaleString();

export default function Users({ currentUser, onLogout }) {
  const [users, setUsers] = useState([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("viewer");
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
      setUsers(await api("/api/users"));
    } catch (err) {
      fail(err);
    }
  }, [fail]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleCreate(e) {
    e.preventDefault();
    setError("");
    setMessage("");
    try {
      const created = await api("/api/users", {
        method: "POST",
        body: JSON.stringify({
          username: username.trim(),
          password,
          role,
        }),
      });
      setMessage(`Created user ${created.username} (${created.role})`);
      setUsername("");
      setPassword("");
      setRole("viewer");
      load();
    } catch (err) {
      fail(err);
    }
  }

  async function toggleRole(u) {
    setError("");
    setMessage("");
    const nextRole = u.role === "admin" ? "viewer" : "admin";
    try {
      await api(`/api/users/${u._id}/role`, {
        method: "PATCH",
        body: JSON.stringify({ role: nextRole }),
      });
      setMessage(`Updated ${u.username} to ${nextRole}`);
      load();
    } catch (err) {
      fail(err);
    }
  }

  async function handleUnlock(u) {
    setError("");
    setMessage("");
    try {
      await api(`/api/users/${u._id}/unlock`, { method: "POST" });
      setMessage(`Unlocked ${u.username}`);
      load();
    } catch (err) {
      fail(err);
    }
  }

  return (
    <>
      <div className="card">
        <h3>Create user</h3>
        <form onSubmit={handleCreate}>
          <input
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <input
            type="password"
            placeholder="Password (min 8 chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <select value={role} onChange={(e) => setRole(e.target.value)}>
            <option value="viewer">viewer</option>
            <option value="admin">admin</option>
          </select>
          <button type="submit" disabled={!username.trim() || password.length < 8}>
            Create user
          </button>
        </form>
        {message && <p><b>{message}</b></p>}
        {error && <p className="error">{error}</p>}
      </div>

      <div className="card">
        <h3>Users</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Username</th>
                <th>Role</th>
                <th>Lock status</th>
                <th>Created</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => {
                const isSelf = u.username === currentUser.username;
                const isLocked = Boolean(u.lockedUntil);
                return (
                  <tr key={u._id}>
                    <td>{u.username}</td>
                    <td>{u.role}</td>
                    <td className={isLocked ? "denied" : "granted"}>
                      {isLocked ? "locked" : "active"}
                    </td>
                    <td>{fmt(u.createdAt)}</td>
                    <td>
                      <button
                        className="secondary"
                        disabled={isSelf}
                        onClick={() => toggleRole(u)}
                      >
                        {u.role === "admin" ? "Set viewer" : "Set admin"}
                      </button>{" "}
                      {isLocked && (
                        <button onClick={() => handleUnlock(u)}>Unlock</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
