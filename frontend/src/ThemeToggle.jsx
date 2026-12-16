import { useState } from "react";

function readTheme() {
  try {
    return localStorage.getItem("theme") === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

// Apply the saved theme as soon as the app loads
document.documentElement.dataset.theme = readTheme();

export default function ThemeToggle({ className = "" }) {
  const [theme, setTheme] = useState(readTheme);

  function toggle() {
    const next = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      /* storage unavailable: theme still changes for this session */
    }
    setTheme(next);
  }

  return (
    <button type="button" className={`secondary ${className}`} onClick={toggle}>
      {theme === "dark" ? "Light mode" : "Dark mode"}
    </button>
  );
}