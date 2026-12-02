import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { fileIcons } from "./file-icons-plugin";
import { devFeedback } from "./feedback-plugin";

const host = process.env.TAURI_DEV_HOST;
// scripts/preview.ts --profile: React's profiling build, unminified, so a measurement sees each
// component's name and render time, and VITE_ZOMFY_PERF exposes the stores (src/dev/perf-hook.ts).
const profile = process.env.ZOMFY_PROFILE_BUILD === "1";

export default defineConfig(() => ({
  plugins: [react(), tailwindcss(), fileIcons(), devFeedback()],
  // `@/` matches Orca's renderer alias so ported components keep their imports.
  resolve: {
    alias: [
      { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) },
      ...(profile ? [{ find: /^react-dom\/client$/, replacement: "react-dom/profiling" }] : []),
    ],
  },
  ...(profile ? { build: { minify: false } } : {}),
  clearScreen: false,
  server: {
    // scripts/preview.ts runs extra copies side by side on their own ports.
    port: Number(process.env.HARNESS_VITE_PORT ?? 1420),
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
}));
