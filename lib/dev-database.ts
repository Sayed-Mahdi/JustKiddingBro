import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Database, Result, Statement } from "./database";

// Cloudflare D1's interface over a local SQLite file, so development runs the same queries and migrations.
type Value = string | number | null;
class LocalStatement {
  constructor(readonly store: DatabaseSync, readonly text: string, readonly values: Value[] = []) {}
  bind(...values: Value[]) { return new LocalStatement(this.store,this.text,values); }
  execute<T>(): Result<T> {
    const statement = this.store.prepare(this.text);
    // node:sqlite treats ?1 as a named parameter.
    const values = /\?\d/.test(this.text) ? [Object.fromEntries(this.values.map((value,index) => ["?"+(index+1),value]).filter(([name]) => new RegExp("\\"+name+"(?!\\d)").test(this.text)))] : this.values;
    const before = Number(this.store.prepare("SELECT total_changes() n").get()!.n);
    const results = statement.all(...values as Value[]).map(row => ({ ...row })) as T[];
    return { results,meta:{ changes:Number(this.store.prepare("SELECT total_changes() n").get()!.n)-before } };
  }
  async all<T>() { return this.execute<T>(); }
  async run() { return this.execute<Record<string,Value>>(); }
  async first<T>() { return this.execute<T>().results[0] ?? null; }
}

export function openDatabase(path = process.env.NOBIO_LOCAL_DB ?? ".nobio/d1.sqlite", migrations = "migrations"): Database & { store: DatabaseSync } {
  const file = resolve(path);
  mkdirSync(dirname(file),{ recursive:true,mode:0o700 });
  const store = new DatabaseSync(file);
  store.exec("PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS d1_migrations(name TEXT PRIMARY KEY)");
  const transaction = <T>(work: () => T): T => {
    store.exec("BEGIN IMMEDIATE");
    try { const value = work(); store.exec("COMMIT"); return value; } catch (error) { store.exec("ROLLBACK"); throw error; }
  };
  transaction(() => {
    for (const name of readdirSync(resolve(migrations)).filter(name => name.endsWith(".sql")).sort()) {
      if (store.prepare("SELECT 1 FROM d1_migrations WHERE name=?").get(name)) continue;
      store.exec(readFileSync(join(resolve(migrations),name),"utf8"));
      store.prepare("INSERT INTO d1_migrations(name) VALUES (?)").run(name);
    }
  });
  return {
    store,
    prepare:text => new LocalStatement(store,text) as Statement,
    batch:async <T>(statements: Statement[]) => transaction(() => (statements as unknown as LocalStatement[]).map(statement => statement.execute<T>())),
  };
}
