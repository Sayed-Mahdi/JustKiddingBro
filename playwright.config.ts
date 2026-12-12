import { defineConfig } from "@playwright/test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

// `npm test` uses the development server. `npm run test:worker` runs the same tests against the release build in the Workers runtime.
const worker = process.env.NOBIO_TEST_TARGET === "worker";
const database = process.env.NOBIO_TEST_DB ??= join(tmpdir(), "nobio-" + randomUUID(), "test.sqlite");

export default defineConfig({
  metadata: { database },
  testDir: "./tests",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3100" },
  webServer: [{
    command: "node tests/translation-provider.mjs",
    url: "http://127.0.0.1:3101",
  }, {
    command: worker ? "node tests/worker-server.mjs" : "npm run dev -- --port 3100",
    url: "http://127.0.0.1:3100",
    env: { NEXT_PUBLIC_COMMENTS:"on", NOBIO_DIST_DIR: ".next-test", CLOUDFLARE_ACCOUNT_ID:"", CLOUDFLARE_API_TOKEN:"", NOBIO_AZURE_TRANSLATOR_KEY:"", NOBIO_DEEPL_API_KEY:"", NOBIO_LOCAL_DB: database, NOBIO_TRANSLATION_URL: "http://127.0.0.1:3101/translate",
      NOBIO_PUBLIC_URL:"http://127.0.0.1:3100",NOBIO_PAGE_CACHE:"off",NOBIO_DEV_COUNTRY:"header",
      NOBIO_RECOVERY_TEST_MAIL_URL:"http://127.0.0.1:3101/mail",
      GOOGLE_CLIENT_ID:"fixture-client",GOOGLE_CLIENT_SECRET:"fixture-secret",NOBIO_GOOGLE_TEST_TOKEN_URL:"http://127.0.0.1:3101/google",
      APP_SECRET:"isolated-test-only-application-secret",
      STAFF_KEY:"ab".repeat(32),STAFF_TOTP_SECRET:"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",
      NOBIO_RECOVERY_MAIL_KEY:"",NOBIO_RECOVERY_MAIL_FROM:"" },
    timeout: 90000,
  }],
});
