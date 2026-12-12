import { createHash } from "node:crypto";
import { db, publicText } from "./local";
import type { Post } from "./model";
import type { Claim, Finished, TranslationItem } from "./server-translation";

// The SQLite counterpart of nobio_translation_batch, with the same states and budgets.
function store() {
  const sql = db();
  sql.exec(`
    DROP TABLE IF EXISTS translation_cache;
    CREATE TABLE IF NOT EXISTS translations (
      kind TEXT NOT NULL, item TEXT NOT NULL, target TEXT NOT NULL, hash TEXT NOT NULL, source TEXT, value TEXT,
      lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0, failures INTEGER NOT NULL DEFAULT 0, retry_at INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(kind,item,target)
    );
    CREATE TABLE IF NOT EXISTS translation_usage (period TEXT PRIMARY KEY, chars INTEGER NOT NULL);
    CREATE TRIGGER IF NOT EXISTS post_translations_stale AFTER UPDATE OF body ON posts WHEN old.body<>new.body
      BEGIN DELETE FROM translations WHERE kind='post' AND item=old.id; END;
    CREATE TRIGGER IF NOT EXISTS comment_translations_stale AFTER UPDATE OF body ON comments WHEN old.body<>new.body
      BEGIN DELETE FROM translations WHERE kind='comment' AND item=old.id; END;
  `);
  return sql;
}

const letters = /\p{L}/u;
const digest = (text: string) => createHash("sha256").update(text).digest("hex");

function transaction<T>(run: (sql: ReturnType<typeof db>) => T) {
  const sql = store();
  sql.exec("BEGIN IMMEDIATE");
  try {
    const result = run(sql);
    sql.exec("COMMIT");
    return result;
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
}

function periods(now: number) {
  const iso = new Date(now).toISOString();
  const date = new Date(now);
  return [
    { key:"month:"+iso.slice(0,7), cap:"perMonth" as const, ends:Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1) },
    { key:"day:"+iso.slice(0,10), cap:"perDay" as const, ends:(Math.floor(now/86400000)+1)*86400000 },
    { key:"minute:"+iso.slice(0,16), cap:"perMinute" as const, ends:(Math.floor(now/60000)+1)*60000 },
  ];
}

export function claimLocal(items: TranslationItem[], target: string, lease: string,
  budget: { perMinute: number; perDay: number; perMonth: number }): Claim[] {
  return transaction(sql => items.map(({ kind,id }) => {
    const now = Date.now();
    const content = publicText(kind,id);
    if (!content) return { kind,id,state:"missing" };
    const body = String(content.body);
    const language = typeof content.language === "string" ? content.language : null;
    if (language === target || !letters.test(body)) return { kind,id,state:"same",source:language ?? target };
    const hash = digest(body);
    const found = sql.prepare("SELECT * FROM translations WHERE kind=? AND item=? AND target=?").get(kind,id,target);
    const row = found?.hash === hash ? found : undefined;
    if (typeof row?.value === "string") return { kind,id,state:"done",value:row.value,source:String(row.source) };
    if (row && Number(row.lease_until)>now) return { kind,id,state:"pending" };
    if (row && Number(row.retry_at)>now) return { kind,id,state:"failed",retryAfter:Math.ceil((Number(row.retry_at)-now)/1000) };
    const amount = [...body].length;
    const windows = periods(now);
    const full = windows.find(({ key,cap }) =>
      Number(sql.prepare("SELECT chars FROM translation_usage WHERE period=?").get(key)?.chars ?? 0)+amount>budget[cap]);
    if (full) return { kind,id,state:"busy",retryAfter:Math.max(1,Math.ceil((full.ends-now)/1000)) };
    const spend = sql.prepare("INSERT INTO translation_usage VALUES (?,?) ON CONFLICT(period) DO UPDATE SET chars=chars+excluded.chars");
    for (const { key } of windows) spend.run(key,amount);
    sql.prepare(`INSERT INTO translations(kind,item,target,hash,lease,lease_until) VALUES (?,?,?,?,?,?)
      ON CONFLICT(kind,item,target) DO UPDATE SET lease=excluded.lease,lease_until=excluded.lease_until,value=NULL,source=NULL,
        failures=CASE WHEN hash=excluded.hash THEN failures ELSE 0 END,hash=excluded.hash`)
      .run(kind,id,target,hash,lease,now+12000);
    return { kind,id,state:"claimed",body,source:language };
  }));
}

export function finishLocal(items: Finished[], target: string, lease: string): Claim[] {
  return transaction(sql => items.flatMap((item): Claim[] => {
    const { kind,id } = item;
    const content = publicText(kind,id);
    if (!content) return [{ kind,id,state:"missing" }];
    const now = Date.now();
    if ("value" in item) {
      const saved = sql.prepare(`UPDATE translations SET value=?,source=?,lease=NULL,lease_until=0,failures=0,retry_at=0
        WHERE kind=? AND item=? AND target=? AND lease=? AND hash=?`)
        .run(item.value,item.source,kind,id,target,lease,digest(String(content.body)));
      if (saved.changes) sql.prepare(`UPDATE ${kind==="post" ? "posts" : "comments"} SET language=? WHERE id=? AND language IS NULL`).run(item.source,id);
    } else {
      const row = sql.prepare("SELECT failures FROM translations WHERE kind=? AND item=? AND target=? AND lease=?").get(kind,id,target,lease);
      if (!row) return [];
      const delay = Math.min(6*3600000,20000*4**Number(row.failures));
      sql.prepare("UPDATE translations SET lease=NULL,lease_until=0,failures=MIN(failures+1,10),retry_at=? WHERE kind=? AND item=? AND target=?")
        .run(now+delay,kind,id,target);
      if (item.refund) {
        for (const { key } of periods(now)) sql.prepare("UPDATE translation_usage SET chars=MAX(0,chars-?) WHERE period=?").run([...String(content.body)].length,key);
      }
    }
    return [];
  }));
}

export function withLocalTranslations(posts: Post[], target: string): Post[] {
  const find = store().prepare("SELECT value,source,target FROM translations WHERE kind=? AND item=? AND target=? AND value IS NOT NULL");
  const attach = <T extends { id: string }>(kind: string, item: T) => {
    const row = find.get(kind,item.id,target);
    return row ? { ...item,translation:{ value:String(row.value),source:String(row.source),target:String(row.target) } } : item;
  };
  return posts.map(post => ({ ...attach("post",post),comments:post.comments.map(comment => comment.removed ? comment : attach("comment",comment)) }));
}
