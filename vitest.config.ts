import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const alias = { "@": path.resolve(__dirname, "src") };

export default defineConfig({
  resolve: { alias },
  test: {
    exclude: ["tests/e2e/**", "node_modules/**", ".next/**"],
    projects: [
      {
        resolve: { alias },
        test: {
          name: "core",
          environment: "node",
          include: ["tests/core/**/*.test.ts", "tests/scripts/**/*.test.ts"],
          testTimeout: 30000,
        },
      },
      {
        resolve: { alias },
        test: {
          name: "storage",
          environment: "node",
          setupFiles: ["tests/storage/support/setup.ts"],
          include: ["tests/storage/**/*.test.ts"],
          testTimeout: 30000,
        },
      },
      {
        plugins: [react()],
        resolve: { alias },
        test: {
          name: "ui",
          environment: "jsdom",
          setupFiles: ["tests/ui/setup.ts"],
          include: ["tests/ui/**/*.test.ts", "tests/ui/**/*.test.tsx"],
          testTimeout: 30000,
        },
      },
    ],
  },
});
