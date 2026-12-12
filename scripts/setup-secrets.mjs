// Creates the Turnstile widget and production secrets in a private file outside the repository. Prints no secret.
// `npm run deploy` uploads the file. Running this again keeps existing values.
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { secretsFile } from "./release-check.mjs";

const domain = "justkiddingbro.com";
const secrets = existsSync(secretsFile) ? JSON.parse(readFileSync(secretsFile,"utf8")) : {};
const save = () => {
  mkdirSync(dirname(secretsFile),{ recursive:true,mode:0o700 });
  writeFileSync(secretsFile,JSON.stringify(secrets,null,2)+"\n",{ mode:0o600 });
};
secrets.APP_SECRET ??= randomBytes(32).toString("hex");
secrets.STAFF_KEY ??= randomBytes(32).toString("hex");
secrets.STAFF_TOTP_SECRET ??= [...randomBytes(32)].map(byte => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[byte%32]).join("");
save();

if (!secrets.TURNSTILE_SECRET_KEY) {
  const made = spawnSync("node",["scripts/wrangler.mjs","turnstile","widget","create","JustKiddingBro","--domain",domain,"--mode","managed","--json"],{ encoding:"utf8",env:{ ...process.env,WRANGLER_HIDE_BANNER:"true" } });
  const json = made.stdout.slice(made.stdout.indexOf("{"),made.stdout.lastIndexOf("}")+1);
  let widget;
  try { widget = JSON.parse(json); widget = widget.result ?? widget; } catch {}
  if (made.status || !widget?.secret || !widget.sitekey) { console.error("The Turnstile widget was not created. "+(made.stderr.match(/\[code: \d+\]/)?.[0] ?? "No usable answer from Cloudflare.")); process.exit(1); }
  secrets.TURNSTILE_SECRET_KEY = widget.secret;
  save();
  const config = readFileSync("wrangler.jsonc","utf8");
  writeFileSync("wrangler.jsonc",config.replace(/"TURNSTILE_SITE_KEY": "[^"]*"/,() => `"TURNSTILE_SITE_KEY": "${widget.sitekey}"`));
  console.log("Created the Turnstile widget and saved its public site key in wrangler.jsonc.");
}
console.log("Production secrets are ready in "+secretsFile+" (readable only by you).");
