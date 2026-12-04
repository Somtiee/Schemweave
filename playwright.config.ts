import { defineConfig, devices } from "@playwright/test";

// A dedicated port keeps the production build under test apart from a developer's `next dev` on port 3000.
const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run build && npm run start -- -p ${PORT}`,
    // Playwright sets NODE_ENV=test for its own process and children. A production build must see production,
    // otherwise the proxy would treat the build as development and add 'unsafe-eval' to script-src.
    env: { NODE_ENV: "production" },
    port: PORT,
    // Never reuse a running server: a development server must not be mistaken for the production build under test.
    reuseExistingServer: false,
    // The build runs first. On a machine that is also running a development server it can take longer than five minutes.
    timeout: 600000,
  },
});
