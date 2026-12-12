// Emergency hide and restore from a terminal. Everyday review happens at /staff.
// Usage: npm run moderate -- queue | hide <post-id> | restore <post-id> [--remote]
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { resolve } from "node:path";

const remote = process.argv.includes("--remote");
const [command, id] = process.argv.slice(2).filter(value => value !== "--remote");
if (!["queue", "hide", "restore"].includes(command) || (command !== "queue" && !/^[a-f0-9-]{36}$/.test(id ?? ""))) {
  console.error("Usage: npm run moderate -- queue | hide <post-id> | restore <post-id> [--remote]");
  process.exit(1);
}
const queue = "SELECT r.post,r.reason,COUNT(*) reports,p.hidden FROM reports r JOIN posts p ON p.id=r.post WHERE r.resolved IS NULL GROUP BY r.post,r.reason,p.hidden ORDER BY MAX(r.created) DESC LIMIT 50";
// The id was checked above, so it is safe to place in the statement. The history entry comes first and only when something will change.
const log = `INSERT INTO moderation_events(kind,item,decision,note,created,rule) SELECT 'post',id,'${command}','From the terminal.',${Date.now()},${command === "hide" ? "'Other'" : "NULL"} FROM posts WHERE id='${id}' AND body<>'' AND hidden=${command === "hide" ? 0 : 1}`;
const change = [`UPDATE posts SET hidden=${command === "hide" ? 1 : 0} WHERE id='${id}' AND body<>'' RETURNING id,hidden`,"DELETE FROM page_cache"];
if (remote) {
  const result = spawnSync("node",["scripts/wrangler.mjs","d1","execute","justkiddingbro","--remote","--command",command === "queue" ? queue : [log,...change].join(";")],{ stdio:"inherit" });
  process.exitCode = result.status ?? 1;
} else {
  const database = new DatabaseSync(resolve(process.env.NOBIO_LOCAL_DB ?? ".nobio/d1.sqlite"));
  database.exec("PRAGMA busy_timeout=3000");
  if (command === "queue") console.table(database.prepare(queue).all());
  else {
    database.exec(log);
    if (!database.prepare(change[0]).all().length) { console.error("Post unavailable."); process.exitCode = 1; }
    database.exec(change[1]);
  }
  database.close();
}
