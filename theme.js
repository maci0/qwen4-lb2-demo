const THEME_STORAGE_KEY = "qwen4-lb2-theme";

// Applies the saved or preferred theme to <html data-theme> and wires #theme-toggle.
export function initThemeToggle() {
  const root = document.documentElement;
  const toggleBtn = document.getElementById("theme-toggle");
  const metaTheme = document.querySelector('meta[name="theme-color"]');

  const applyTheme = (theme) => {
    const resolved = theme === "light" ? "light" : "dark";
    root.setAttribute("data-theme", resolved);
    if (metaTheme) {
      metaTheme.setAttribute("content", resolved === "light" ? "#f5f7fb" : "#0b0e14");
    }
    if (toggleBtn) {
      const nextLabel = resolved === "dark" ? "Switch to light theme" : "Switch to dark theme";
      toggleBtn.setAttribute("aria-label", nextLabel);
      toggleBtn.setAttribute("title", nextLabel);
    }
  };

  let initial = window.matchMedia?.("(prefers-color-scheme: light)").matches ? "light" : "dark";
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") {
      initial = saved;
    }
  } catch {
    // Ignore storage access restrictions.
  }
  applyTheme(initial);

  if (toggleBtn) {
    toggleBtn.addEventListener("click", () => {
      const current = root.getAttribute("data-theme") === "light" ? "light" : "dark";
      const next = current === "dark" ? "light" : "dark";
      applyTheme(next);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage write errors.
      }
    });
  }
}
