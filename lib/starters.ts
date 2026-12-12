import { db, sql } from "./database";
import { refreshEverything } from "./store";

// Comments written by JustKiddingBro. The public label depends on this owner, which no visitor can have.
export const starterOwner = "community-starters";

// Moves everything that is due into the threads, dated when it was due. The fixed ids and the published mark keep each one single,
// however many requests arrive together and however often the schedule is loaded again.
export async function publishStarters(now = Date.now()) {
  const due = "s.published IS NULL AND s.due<=?1";
  const next = await sql("SELECT MIN(due) due FROM starter_comments WHERE published IS NULL").first<{ due: number | null }>();
  if (next?.due == null || next.due>now) return next?.due ?? null;
  await db().batch([
    sql(`INSERT OR IGNORE INTO comments(id,post,owner,parent,body,created,depth,country,language)
      SELECT s.id,s.post,?2,NULL,s.body,s.due,0,NULL,s.language FROM starter_comments s JOIN posts p ON p.id=s.post AND p.hidden=0 WHERE ${due}`,now,starterOwner),
    sql(`INSERT OR IGNORE INTO translations(kind,item,target,value,source)
      SELECT 'comment',s.id,'en',s.english,s.language FROM starter_comments s JOIN comments c ON c.id=s.id WHERE s.english IS NOT NULL AND ${due}`,now),
    sql("UPDATE starter_comments SET published=?1 WHERE published IS NULL AND due<=?1",now),
    refreshEverything(),
  ]);
  return (await sql("SELECT MIN(due) due FROM starter_comments WHERE published IS NULL").first<{ due: number | null }>())?.due ?? null;
}

// Whoever opens the app next sets off what is due, so nobody ever sees the schedule running late. Once it is empty this costs one read every five minutes.
let nextCheck = 0;
export async function publishDue(now = Date.now()) {
  if (now<nextCheck) return;
  const next = await publishStarters(now);
  nextCheck = Math.min(next ?? Infinity,now+300000);
}
