import { spawnSync } from "node:child_process"
import { defineConfig, devices } from "@playwright/test"

const uvAvailable = spawnSync("uv", ["--version"], { stdio: "ignore" }).status === 0
const uv = uvAvailable ? "uv" : "python -m uv"

export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [["line"], ["html", { open: "never" }]] : "list",
  use: { ...devices["Desktop Chrome"], baseURL: "https://localhost:8443", channel: process.env.PLAYWRIGHT_CHANNEL, ignoreHTTPSErrors: true },
  webServer: {
    command: uv + " run --locked --project apps/api python tests/e2e/serve_api.py",
    url: "https://localhost:8443/health",
    ignoreHTTPSErrors: true,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
})
