import { useState, useCallback } from "react";
import Login from "./Login";
import Dashboard from "./Dashboard";
import { getToken, clearToken } from "./api";

export default function App() {
  const [username, setUsername] = useState(getToken() ? "admin" : null);

  const handleLogout = useCallback(() => {
    clearToken();
    setUsername(null);
  }, []);

  return username ? (
    <Dashboard username={username} onLogout={handleLogout} />
  ) : (
    <Login onLogin={setUsername} />
  );
}