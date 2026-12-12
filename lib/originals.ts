import { db, sql } from "./database";
import { refreshEverything } from "./store";

// Moves every story that is due into the feed, dated when it was due. The fixed ids and the published mark keep each one single,
// however many requests arrive together and however often the schedule is loaded again. The owner has no token, so nobody can sign in as it.
export async function publishOriginals(now = Date.now()) {
  const next = async () => (await sql("SELECT MIN(due) due FROM original_posts WHERE published IS NULL").first<{ due: number | null }>())?.due ?? null;
  const first = await next();
  if (first === null || first>now) return first;
  await db().batch([
    sql(`INSERT OR IGNORE INTO posts(id,owner,body,created,language,inspired)
      SELECT id,'community-starters',body,due,language,inspired FROM original_posts WHERE published IS NULL AND due<=? ORDER BY due`,now),
    sql(`INSERT OR IGNORE INTO translations(kind,item,target,value,source)
      SELECT 'post',id,'en',english,language FROM original_posts WHERE english IS NOT NULL AND published IS NULL AND due<=?`,now),
    sql("UPDATE original_posts SET published=?1 WHERE published IS NULL AND due<=?1",now),
    refreshEverything(),
  ]);
  return next();
}

// Whoever opens the app next sets off what is due, so nobody sees the schedule running late. Once it is empty this costs one read every five minutes.
let nextCheck = 0;
export async function publishDue(now = Date.now()) {
  if (now<nextCheck) return;
  const next = await publishOriginals(now);
  nextCheck = Math.min(next ?? Infinity,now+300000);
}
