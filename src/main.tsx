import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/theme.css";
import App from "./App";
import "./styles/legacy-webview.css";
import { applyTheme, getTheme } from "./theme";

applyTheme(getTheme());

// Older Windows WebViews (including the last Windows 7-era WebView2) lack
// color-mix(). Opt into the flatter, higher-contrast compatibility styling.
if (!CSS.supports("color", "color-mix(in srgb, black, white)")) {
  document.documentElement.classList.add("legacy-webview");
}

// Stop the webview from opening a file dropped outside a drop zone. Drop zones handle their own drops in React.
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
