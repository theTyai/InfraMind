import { defineConfig } from "vite";

declare const process: { env: Record<string, string | undefined> };
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { "/api": { target: process.env.VITE_API_PROXY || "http://localhost:5000", changeOrigin: true } }
  },
  build: {
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: { react: ["react", "react-dom", "react-router-dom"], flow: ["@xyflow/react", "@dagrejs/dagre"] }
      }
    }
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./test/setup.ts"],
    css: false
  }
});
