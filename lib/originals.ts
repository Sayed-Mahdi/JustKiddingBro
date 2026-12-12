import { db, sql } from "./database";
import { refreshEverything } from "./store";

export const pauseAfter = 5;
// When the next post is due. Nothing is, once the queue is empty or paused.
export async function nextDue() {
  const row = await sql("SELECT MIN(due) due,MAX(failures) failures FROM original_posts WHERE published IS NULL").first<{ due: number | null; failures: number | null }>();
  return (row?.failures ?? 0)<pauseAfter ? row?.due ?? null : null;
}

// Moves every post that is due into the feed, dated when it was due. The fixed ids and the published mark keep each one single,
// however many requests arrive together and however often the schedule is loaded again. The owner has no token, so nobody can sign in as it.
export async function publishOriginals(now = Date.now()) {
  const first = await nextDue();
  if (first === null || first>now) return first;
  await db().batch([
    sql(`INSERT OR IGNORE INTO posts(id,owner,body,created,language,inspired)
      SELECT id,'community-starters',body,due,language,inspired FROM original_posts WHERE published IS NULL AND due<=? ORDER BY due`,now),
    sql(`INSERT OR IGNORE INTO translations(kind,item,target,value,source)
      SELECT 'post',id,'en',english,language FROM original_posts WHERE english IS NOT NULL AND published IS NULL AND due<=?`,now),
    sql("UPDATE original_posts SET published=?1 WHERE published IS NULL AND due<=?1",now),
    refreshEverything(),
  ]);
  return nextDue();
}

// For the server's own clock. It answers when to come back, and tries a failed post again after a minute.
export async function publishOnSchedule(now = Date.now()) {
  try { return await publishOriginals(now); } catch (error) {
    const reason = (error instanceof Error ? error.message : "failed").slice(0,200);
    console.error("[originals] failed",reason);
    try {
      await sql("UPDATE original_posts SET failures=failures+1,error=? WHERE id=(SELECT id FROM original_posts WHERE published IS NULL ORDER BY due LIMIT 1)",reason).run();
      if (await nextDue() === null) { console.error("[originals] paused"); return null; }
    } catch { /* The database itself is away. Nothing is lost, so try again. */ }
    return now+60000;
  }
}

// A safety net behind the clock: whoever opens the app sets off what is due. Once the queue is empty this costs one read every five minutes.
let nextCheck = 0;
export async function publishDue(now = Date.now()) {
  if (now<nextCheck) return;
  const next = await publishOriginals(now);
  nextCheck = Math.min(next ?? Infinity,now+300000);
}
