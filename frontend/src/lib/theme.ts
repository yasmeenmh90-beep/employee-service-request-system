export type Theme = "light" | "dark";
const KEY = "esr.theme";

/** The theme currently shown: an explicit choice if made, otherwise the OS preference. */
export function currentTheme(): Theme {
  const t = document.documentElement.dataset.theme;
  if (t === "light" || t === "dark") return t;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export const THEME_EVENT = "esr-theme";

export function setTheme(t: Theme): void {
  document.documentElement.dataset.theme = t;
  window.dispatchEvent(new CustomEvent(THEME_EVENT));
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* storage unavailable: choice lasts for this page only */
  }
}
