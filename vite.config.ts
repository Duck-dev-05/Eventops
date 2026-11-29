import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react()],

  // Chromium 109 was the last Edge/WebView generation supported on Windows 7.
  // This only targets frontend syntax; Tauri and the installed WebView runtime
  // must still be compatible independently.
  build: {
    target: "chrome109",
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. Ignore Tauri's Rust sources and WebView2's profile, where Chromium
      // writes transient locked files while the app is running.
      ignored: ["**/src-tauri/**", "**/data/webview/**"],
    },
  },
}));
