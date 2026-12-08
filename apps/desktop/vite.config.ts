import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { fileIcons } from "./file-icons-plugin";

const host = process.env.TAURI_DEV_HOST;
// scripts/preview.ts --profile: React's profiling build, unminified, so a measurement sees each
// component's name and render time, and VITE_ZOMFY_PERF exposes the stores (src/dev/perf-hook.ts).
const profile = process.env.ZOMFY_PROFILE_BUILD === "1";

const desktopRoot = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig(({ command }) => ({
  plugins: [react(), tailwindcss(), fileIcons()],
  // The dev server tells the feedback tool which chat started it and where the sources are, so a
  // pin's source is written relative to the repository (docs/specs/dev-feedback-overlay.md).
  define:
    command === "serve"
      ? {
          "import.meta.env.VITE_ZOMFY_FEEDBACK_REPORT_TO": JSON.stringify(process.env.ZOMFY_FEEDBACK_REPORT_TO || process.env.ZOMFY_SESSION_ID || ""),
          "import.meta.env.VITE_ZOMFY_VITE_ROOT": JSON.stringify(desktopRoot),
          "import.meta.env.VITE_ZOMFY_REPO_ROOT": JSON.stringify(fileURLToPath(new URL("../..", import.meta.url))),
        }
      : {},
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
