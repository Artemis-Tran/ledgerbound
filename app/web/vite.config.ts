import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

// The UI is built into web/dist, which the app server serves. `npm run dev` proxies the API to a running server.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true },
  // The server takes a request only from its own page, so it must see the address that the browser sees.
  server: { proxy: { "/api": { target: "http://127.0.0.1:4317", changeOrigin: false } } },
});
