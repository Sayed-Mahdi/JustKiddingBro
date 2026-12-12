// Copies the pre-D1 development store into the new one. The original file is opened read-only and stays as a backup.
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../lib/dev-database.ts";

const source = ".nobio/development.sqlite", target = ".nobio/d1.sqlite";
if (!existsSync(source)) throw new Error("There is no earlier development store to copy.");
const old = new DatabaseSync(source,{ readOnly:true });
const { store } = openDatabase(target);
if (store.prepare("SELECT COUNT(*) n FROM sessions").get().n) throw new Error(target+" already has data, so nothing was copied.");
const columns = (database,table) => database.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name);
const tables = ["sessions","guest_tokens","recovery","recovery_email","recovery_email_tokens","posts","comments","likes","bookmarks","pulse_entries","reports","reply_reports","moderation_events","presence","translations","translation_usage"];
const counts = {};
store.exec("BEGIN IMMEDIATE; PRAGMA defer_foreign_keys=ON");
try {
  for (const table of tables) {
    const shared = columns(old,table).filter(name => columns(store,table).includes(name) && !(table === "posts" && ["laughs","reactions"].includes(name)));
    if (!shared.length) continue;
    const insert = store.prepare(`INSERT INTO ${table}(${shared}) VALUES (${shared.map(() => "?")})`);
    const rows = old.prepare(`SELECT ${shared} FROM ${table}`).all();
    for (const row of rows) insert.run(...shared.map(name => row[name]));
    counts[table] = rows.length;
  }
  const print = body => body.toLowerCase().replace(/[\s\p{P}]+/gu,"") || body;
  for (const table of ["posts","comments"]) {
    for (const { id,body } of store.prepare(`SELECT id,body FROM ${table} WHERE body<>''`).all()) store.prepare(`UPDATE ${table} SET fingerprint=? WHERE id=?`).run(print(body),id);
  }
  store.exec("COMMIT");
} catch (error) { store.exec("ROLLBACK"); throw error; }
console.log("Copied",counts);
