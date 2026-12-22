import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import pkg from "./package.json";

// Vite config tuned for Tauri: fixed port, no screen clearing so Rust errors stay visible.
export default defineConfig({
  plugins: [react()],
  // The app version, for the "What's new" list shown once after each update.
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  build: {
    target: "es2021",
    sourcemap: false,
  },
});
