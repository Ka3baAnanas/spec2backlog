import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

// The proxy is for local Vite development; Docker Compose routes API requests through Nginx.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "BACKEND_");
  const backend = process.env.BACKEND_URL || env.BACKEND_URL || "http://127.0.0.1:8000";

  return {
    plugins: [react()],
    server: {
      watch: { usePolling: true, interval: 500 },
      proxy: {
        "/api": backend,
      },
    },
  };
});
