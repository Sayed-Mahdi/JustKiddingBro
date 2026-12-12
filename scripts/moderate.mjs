import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

const [command, id] = process.argv.slice(2);
if (!["queue", "hide", "restore"].includes(command) || (command !== "queue" && !/^[a-f0-9-]{36}$/.test(id ?? ""))) {
  console.error("Usage: npm run moderate -- queue | hide <post-id> | restore <post-id>");
  process.exit(1);
}
const database = new DatabaseSync(resolve(process.env.NOBIO_LOCAL_DB ?? ".nobio/development.sqlite"));
database.exec("PRAGMA busy_timeout=3000");
if (command === "queue") {
  console.table(database.prepare(`SELECT r.post,r.reason,COUNT(*) reports,p.hidden
    FROM reports r JOIN posts p ON p.id=r.post GROUP BY r.post,r.reason,p.hidden ORDER BY MAX(r.created) DESC`).all());
} else {
  const result = database.prepare("UPDATE posts SET hidden=? WHERE id=? AND body<>''").run(command === "hide" ? 1 : 0, id);
  if (result.changes === 0) {
    console.error("Post unavailable.");
    process.exitCode = 1;
  }
}
database.close();
