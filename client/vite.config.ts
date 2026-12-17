import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  envDir: resolve(dirname(fileURLToPath(import.meta.url)), ".."),
  plugins: [react()],
  server: { port: 5173 },
});
