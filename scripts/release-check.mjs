// Stops a release that is missing something a public site needs.
import { existsSync, readFileSync } from "node:fs";
import { operator } from "../lib/legal.ts";

const { vars } = JSON.parse(readFileSync("wrangler.jsonc","utf8").replace(/^\s*\/\/.*$/gm,""));
const problems = [
  ...Object.entries(operator).filter(([,value]) => !value).map(([name]) => `lib/legal.ts: fill in "${name}"`),
  ...(/^0x[\w-]{10,}$/.test(vars.TURNSTILE_SITE_KEY) ? [] : ["wrangler.jsonc: set TURNSTILE_SITE_KEY to the real site key"]),
  ...(/^https:\/\/[^/]+$/.test(vars.NOBIO_PUBLIC_URL) ? [] : ["wrangler.jsonc: NOBIO_PUBLIC_URL must be the https address"]),
  ...(existsSync("public/og.png") ? [] : ["public/og.png is missing"]),
];
if (problems.length) { console.error("Not ready to release:\n- "+problems.join("\n- ")); process.exit(1); }
console.log("Release settings look complete.");
