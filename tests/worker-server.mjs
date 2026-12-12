// Serves the release build from the real Workers runtime with its own local D1 database. Nothing leaves this machine.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const database = process.env.NOBIO_LOCAL_DB;
const state = join(dirname(database),"state");
const config = resolve(".wrangler-test.json");
const source = JSON.parse(readFileSync("wrangler.jsonc","utf8").replace(/^\s*\/\/.*$/gm,""));
const pass = ["NOBIO_PUBLIC_URL","NOBIO_PAGE_CACHE","NOBIO_DEV_COUNTRY","NOBIO_TRANSLATION_URL","NOBIO_RECOVERY_TEST_MAIL_URL","GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","NOBIO_GOOGLE_TEST_TOKEN_URL","APP_SECRET","STAFF_KEY","STAFF_TOTP_SECRET"];
delete source.ai;
delete source.browser;
delete source.routes;
writeFileSync(config,JSON.stringify({ ...source,vars:Object.fromEntries(pass.map(name => [name,process.env[name] ?? ""])) }));
mkdirSync(state,{ recursive:true });
// Wrangler reads .env.local by itself, which would hand the tests real credentials.
const env = { ...process.env,CLOUDFLARE_API_TOKEN:"",CLOUDFLARE_ACCOUNT_ID:"",WRANGLER_SEND_METRICS:"false",CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV:"false",CI:"1" };
const migrated = spawnSync("npx",["wrangler","d1","migrations","apply","justkiddingbro","--local","-c",config,"--persist-to",state],{ env,stdio:["ignore","ignore","inherit"] });
if (migrated.status) process.exit(migrated.status);
const folder = join(state,"v3/d1/miniflare-D1DatabaseObject");
symlinkSync(join(folder,readdirSync(folder).find(name => name.endsWith(".sqlite") && name !== "metadata.sqlite")),database);
const server = spawn("npx",["wrangler","dev","-c",config,"--ip","127.0.0.1","--port","3100","--persist-to",state,"--show-interactive-dev-session=false"],{ env,stdio:"inherit" });
for (const signal of ["SIGINT","SIGTERM"]) process.on(signal,() => server.kill(signal));
server.on("exit",code => process.exit(code ?? 0));
