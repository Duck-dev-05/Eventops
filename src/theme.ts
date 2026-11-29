export const THEMES = [
  { id: "graphite", name: "Graphite", swatch: "#648bff" },
  { id: "midnight", name: "Midnight", swatch: "#8f7bff" },
  { id: "aurora", name: "Aurora", swatch: "#3fd6c4" },
  { id: "ember", name: "Ember", swatch: "#ff8a5b" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

const STORAGE_KEY = "eventops.theme";

export function getTheme(): ThemeId {
  const stored = localStorage.getItem(STORAGE_KEY);
  return THEMES.some((t) => t.id === stored) ? (stored as ThemeId) : "graphite";
}

export function applyTheme(id: ThemeId) {
  document.documentElement.dataset.theme = id;
  localStorage.setItem(STORAGE_KEY, id);
}
