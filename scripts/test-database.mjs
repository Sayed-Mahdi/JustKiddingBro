// Applies every migration to an in-process PostgreSQL and runs the isolation suite. Needs no Docker or network.
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const database=new PGlite({extensions:{pgcrypto}});
await database.exec(read("tests/postgres/auth-fixture.sql"));
for (const name of readdirSync(new URL("../supabase/migrations/",import.meta.url)).sort()) {
  await database.exec(read("supabase/migrations/"+name));
  console.log("applied",name);
}
for (const name of readdirSync(new URL("../tests/postgres/",import.meta.url)).filter(name=>name!=="auth-fixture.sql").sort()) {
  try { await database.exec(read("tests/postgres/"+name)); console.log("passed",name); }
  catch (error) { console.error("FAILED",name,"-",error.message,error.where ?? ""); process.exitCode=1; break; }
}
await database.close();
