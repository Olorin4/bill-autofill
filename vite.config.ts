import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  // The API's port comes from .env (or the shell), so the proxy follows it if PORT changes.
  const apiPort = loadEnv(mode, process.cwd(), "").PORT || "4200";
  return {
    root: "src/web",
    plugins: [react()],
    build: { outDir: "../../dist/web", emptyOutDir: true },
    // strictPort: if 4201 is taken, fail instead of quietly moving to another port.
    // "/api/" with the slash: a bare "/api" prefix also catches the page's own module /api.ts.
    server: { port: 4201, strictPort: true, proxy: { "/api/": `http://localhost:${apiPort}` } },
    test: { root: ".", include: ["tests/**/*.test.ts"] },
  };
});
