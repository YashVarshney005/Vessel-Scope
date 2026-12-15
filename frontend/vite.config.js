import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    outDir: "../static",
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5173,
    proxy: {
      "/gradio_api": "http://127.0.0.1:7860",
      "/samples": "http://127.0.0.1:7860",
      "/health": "http://127.0.0.1:7860",
    },
  },
});
