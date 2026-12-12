import { defineConfig } from "@playwright/test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

const database = join(tmpdir(), "nobio-" + randomUUID(), "test.sqlite");

export default defineConfig({
  metadata: { database },
  testDir: "./tests",
  workers: 1,
  use: { baseURL: "http://127.0.0.1:3100" },
  webServer: [{
    command: "node tests/translation-provider.mjs",
    url: "http://127.0.0.1:3101",
  }, {
    command: "npm run dev -- --port 3100",
    url: "http://127.0.0.1:3100",
    env: { NOBIO_DIST_DIR: ".next-test", NOBIO_LOCAL_STAFF:"1", CLOUDFLARE_ACCOUNT_ID:"", CLOUDFLARE_API_TOKEN:"", NOBIO_AZURE_TRANSLATOR_KEY:"", NOBIO_DEEPL_API_KEY:"", NOBIO_LOCAL_DB: database, NOBIO_TRANSLATION_URL: "http://127.0.0.1:3101/translate",
      NOBIO_BACKEND:"sqlite",NOBIO_PUBLIC_URL:"http://127.0.0.1:3100",
      NOBIO_RECOVERY_TEST_MAIL_URL:"http://127.0.0.1:3101/mail",
      NOBIO_RECOVERY_EMAIL_SECRET:"isolated-test-only-email-digest-secret",
      NOBIO_RECOVERY_MAIL_KEY:"",NOBIO_RECOVERY_MAIL_FROM:"" },
    timeout: 60000,
  }],
});
