import { defineConfig } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "chatapp-e2e-"));
const baseURL = "http://127.0.0.1:5173";

export default defineConfig({
  testDir: "./tests",
  globalTeardown: "./tests/cleanup.ts",
  use: { baseURL, browserName: "chromium" },
  webServer: {
    command: "bash ../scripts/demo.sh --skip-install",
    env: { CHAT_HISTORY_FILE: join(directory, "history.json") },
    url: baseURL,
    timeout: 90_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
  },
  metadata: { directory },
});
