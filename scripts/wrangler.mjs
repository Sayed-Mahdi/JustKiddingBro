// Runs Wrangler with your `wrangler login` session. Wrangler would otherwise read the translation token from .env.local and use that.
import { spawnSync } from "node:child_process";

const env = { ...process.env };
for (const name of ["CLOUDFLARE_API_TOKEN","CLOUDFLARE_ACCOUNT_ID","CLOUDFLARE_API_KEY","CLOUDFLARE_EMAIL"]) delete env[name];
const result = spawnSync("npx",["wrangler",...process.argv.slice(2),"--env-file=/dev/null"],{ env,stdio:"inherit" });
process.exit(result.status ?? 1);
