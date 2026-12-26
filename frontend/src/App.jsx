import { useState, useCallback, useEffect } from "react";
import Login from "./Login";
import Dashboard from "./Dashboard";
import { api, getToken, clearToken } from "./api";

export default function App() {
  const [user, setUser] = useState(null);
  const [checking, setChecking] = useState(() => Boolean(getToken()));

  const handleLogout = useCallback(() => {
    clearToken();
    setUser(null);
  }, []);

  useEffect(() => {
    if (!getToken()) {
      setChecking(false);
      return;
    }
    let active = true;
    api("/api/auth/me")
      .then((data) => {
        if (active) setUser({ username: data.username, role: data.role });
      })
      .catch(() => {
        clearToken();
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (checking) {
    return <p className="muted" style={{ padding: "2rem" }}>Restoring session...</p>;
  }

  return user ? (
    <Dashboard user={user} onLogout={handleLogout} />
  ) : (
    <Login onLogin={setUser} />
  );
}
