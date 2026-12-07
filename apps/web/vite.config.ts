import react from "@vitejs/plugin-react"
import { defineConfig } from "vitest/config"
import { publishStorefrontSearchPages } from "./src/storefrontSearchPages"

const apiTarget = process.env.API_PROXY_TARGET ?? "http://127.0.0.1:8000"
const proxy = { "/api": apiTarget, "/media": apiTarget }

export default defineConfig({
  plugins: [react(), publishStorefrontSearchPages()],
  server: { proxy },
  preview: { proxy },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
  },
})
