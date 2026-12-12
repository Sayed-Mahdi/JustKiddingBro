// Creates the production secrets and stores them in Cloudflare. Run it yourself in a private terminal: it shows the staff sign-in once.
// Usage: npm run secrets:setup
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";

const existing = spawnSync("npx",["wrangler","secret","list","--format","json"],{ encoding:"utf8" });
if (existing.status === 0 && existing.stdout.includes("APP_SECRET") && !process.argv.includes("--replace")) {
  console.error("Production secrets already exist. Replacing APP_SECRET would unlink every recovery email. Use --replace only if you mean it.");
  process.exit(1);
}
const prompt = createInterface({ input:process.stdin,output:process.stdout });
const turnstile = (await prompt.question("Turnstile secret key: ")).trim();
prompt.close();
if (!/^0x[\w-]{20,}$/.test(turnstile)) { console.error("That does not look like a Turnstile secret key."); process.exit(1); }
const staff = randomBytes(32).toString("hex");
const totp = [...randomBytes(32)].map(byte => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[byte%32]).join("");
const saved = spawnSync("npx",["wrangler","secret","bulk"],{ input:JSON.stringify({ APP_SECRET:randomBytes(32).toString("hex"),STAFF_KEY:staff,STAFF_TOTP_SECRET:totp,TURNSTILE_SECRET_KEY:turnstile }),stdio:["pipe","inherit","inherit"] });
if (saved.status) process.exit(saved.status);
console.log(`\nSave these in a password manager now. They are not shown again.\n\nStaff key (for /staff):\n  ${staff}\n\nAuthenticator app, "enter a setup key", time based:\n  ${totp}\n`);
