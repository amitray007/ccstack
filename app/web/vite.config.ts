import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

export default defineConfig({
  root: resolve(import.meta.dirname),
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(import.meta.dirname, "../server/dist-web"),
    emptyOutDir: true,
  },
  server: {
    proxy: {
      "/api": "http://localhost:4317",
    },
  },
});
