import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// COOP/COEP headers let the relayer SDK's WASM use multiple threads
// (SharedArrayBuffer). Without them the SDK still works, just slower.
const crossOriginIsolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react()],
  server: {
    headers: crossOriginIsolation,
  },
  preview: {
    headers: crossOriginIsolation,
  },
  optimizeDeps: {
    // The relayer SDK ships WASM + worker glue; let Vite serve it as-is in dev.
    exclude: ["@zama-fhe/relayer-sdk"],
  },
  build: {
    target: "es2022",
  },
});
