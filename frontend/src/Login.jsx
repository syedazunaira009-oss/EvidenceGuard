import { useState } from "react";
import { api, setToken } from "./api";
import ThemeToggle from "./ThemeToggle";
export default function Login({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const data = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      setToken(data.token);
      onLogin({ username: data.username, role: data.role });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    
     <div className="auth">
      <ThemeToggle className="theme-float" />
      <div className="auth-side">
        <div className="hero">
          <div className="hero-mark">
            <span className="ring" />
            <span className="ring ring-2" />
            <span className="ring ring-3" />
            <div className="hero-logo">E</div>
          </div>
          <h1 className="hero-title">EvidenceGuard</h1>
          <p className="hero-sub">Academic prototype</p>
        </div>

        <div className="auth-text">
          <h2>Digital evidence integrity and physical access monitoring</h2>
        </div>
      </div>

      <div className="auth-panel">
        <form className="auth-form" onSubmit={handleSubmit}>
          <h2>Sign in</h2>
          <p className="muted">Sign in to your account</p>
          <label>Username</label>
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
          <label>Password</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p className="error">{error}</p>}
          <button type="submit" disabled={busy}>{busy ? "Signing in..." : "Sign in"}</button>
        </form>
      </div>
    </div>
  );
}