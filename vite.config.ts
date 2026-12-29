import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// "npm run web" gives instant reload on :5173 and passes API calls to "npm run dev" on :8787.
const proxy = { target: "http://localhost:8787", changeOrigin: true, headers: { origin: "http://localhost:8787" } };
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": proxy, "/media": proxy } },
  build: { target: "es2022" },
  // The STEP reader gets its own folder, because scripts/headers.ts gives that folder its own rules.
  worker: { format: "es", rolldownOptions: { output: { entryFileNames: "step/[name]-[hash].js", chunkFileNames: "step/[name]-[hash].js" } } },
});
