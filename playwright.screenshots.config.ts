import { defineConfig, devices } from "@playwright/test";

// Captures the real screenshots stored in docs/screenshots. Run with `npm run screenshots`.
const PORT = 3100;

export default defineConfig({
  testDir: "tests/screenshots",
  timeout: 180000,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, reducedMotion: "reduce" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    env: { NODE_ENV: "production" },
    port: PORT,
    reuseExistingServer: false,
    timeout: 300000,
  },
});
