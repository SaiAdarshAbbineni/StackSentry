import { useState, useEffect } from "react";
const icons: Record<string, string> = {
  repositories: "M3 6h7l2 2h9v12H3z M3 10h18",
  overview: "M3 3h7v8H3z M14 3h7v5h-7z M3 15h7v6H3z M14 12h7v9h-7z",
  graph: "M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4M6 16v-4h12v4",
  dependencies: "M8 8l-5 5 5 5M16 8l5 5-5 5M14 4l-4 17",
  apis: "M3 6a9 3 0 1 0 18 0a9 3 0 1 0 -18 0M3 6v12a9 3 0 0 0 18 0V6M3 12a9 3 0 0 0 18 0",
  diagnostics: "M12 3 2 21h20z M12 10v4 M12 17v.2",
  runtime: "M2 12h5l3-8 4 16 3-8h5",
  impact: "M12 4a8 8 0 1 0 8 8M12 8a4 4 0 1 0 4 4M12 12l9-9 M17 3h4v4",
  changes:
    "M6 3v14M18 7c0 8-12 2-12 10M6 17a2 2 0 1 0 0 4a2 2 0 1 0 0-4M18 3a2 2 0 1 0 0 4a2 2 0 1 0 0-4",
  investigate: "M10 3a7 7 0 1 0 .1 0M15 15l6 6M7 10h6M10 7v6",
  remediation: "M3 17 14 6l4 4L7 21H3z M15 5l2-2 4 4-2 2",
  policies: "M12 3l8 3v6q0 6-8 9-8-3-8-9V6z M8 12l3 3 5-6",
  history: "M4 11a8 8 0 1 1 2 7M4 5v6h6M12 7v6l3 2",
  settings: "M3 6h6m4 0h8M3 18h10m4 0h4M9 4h4v4H9z M13 16h4v4h-4z",
};
export function Icon({ name }: { name: string }) {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}
export function Theme() {
  const [theme, set] = useState(() => {
    try {
      return localStorage.getItem("ss-theme") === "light"
        ? "light"
        : localStorage.getItem("ss-theme") === "dark"
          ? "dark"
          : "system";
    } catch {
      return "system";
    }
  });
  useEffect(() => {
    const pref = matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (pref.matches ? "dark" : "light") : theme;
    };
    update();
    pref.addEventListener("change", update);
    try {
      localStorage.setItem("ss-theme", theme);
    } catch {
      /* Session-only when storage is blocked. */
    }
    return () => pref.removeEventListener("change", update);
  }, [theme]);
  return (
    <label className="theme">
      Appearance
      <select value={theme} onChange={(e) => set(e.target.value)}>
        <option value="system">System</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}
