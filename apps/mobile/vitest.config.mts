import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Plain TypeScript only, no React Native modules, so tests run in Node.
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
