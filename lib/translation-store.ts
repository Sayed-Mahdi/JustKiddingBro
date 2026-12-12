import { db, RequestError, sql } from "./database";
import type { Post } from "./model";
import type { Claim, Finished, TranslationItem } from "./server-translation";

type Budget = { perMinute: number; perDay: number; perMonth: number };
const letters = /\p{L}/u;
const length = (text: string) => [...text].length;
// Each sentence may be sent twice, so twice the text is set aside before anything is sent.
const reserved = (text: string) => length(text)*2;

function periods(now: number) {
  const iso = new Date(now).toISOString();
  const date = new Date(now);
  return [
    { key:"month:"+iso.slice(0,7),cap:"perMonth" as const,ends:Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,1) },
    { key:"day:"+iso.slice(0,10),cap:"perDay" as const,ends:(Math.floor(now/86400000)+1)*86400000 },
    { key:"minute:"+iso.slice(0,16),cap:"perMinute" as const,ends:(Math.floor(now/60000)+1)*60000 },
  ];
}
const giveBack = (amount: number, now: number) => periods(now).map(({ key }) => sql("UPDATE translation_usage SET chars=MAX(0,chars-?) WHERE period=?",amount,key));

// Every parallel request draws on the same three counters. Returns the seconds to wait when one is full.
async function reserve(amount: number, budget: Budget, now: number) {
  const windows = periods(now);
  const results = await db().batch(windows.map(({ key,cap }) => sql(`INSERT INTO translation_usage(period,chars) SELECT ?1,?2 WHERE ?2<=?3
    ON CONFLICT(period) DO UPDATE SET chars=chars+?2 WHERE chars+?2<=?3 RETURNING chars`,key,amount,budget[cap])));
  const full = windows.filter((_,index) => !results[index].results.length);
  if (!full.length) return 0;
  const taken = windows.filter(window => !full.includes(window));
  if (taken.length) await db().batch(taken.map(({ key }) => sql("UPDATE translation_usage SET chars=MAX(0,chars-?) WHERE period=?",amount,key)));
  return Math.max(1,Math.ceil((Math.max(...full.map(window => window.ends))-now)/1000));
}

type Stored = { id: string; body: string; language: string | null; value: string | null; source: string | null; lease_until: number | null; retry_at: number | null };

export async function claimTranslations(items: TranslationItem[], target: string, lease: string, budget: Budget, admit: () => Promise<void>): Promise<Claim[]> {
  const now = Date.now();
  const ids = (kind: string) => JSON.stringify(items.filter(item => item.kind === kind).map(item => item.id));
  const columns = "t.value,t.source,t.lease_until,t.retry_at";
  const [posts,comments] = (await db().batch<Stored>([
    sql(`SELECT p.id,p.body,p.language,${columns} FROM json_each(?) j JOIN posts p ON p.id=j.value
      LEFT JOIN translations t ON t.kind='post' AND t.item=p.id AND t.target=? WHERE p.hidden=0`,ids("post"),target),
    sql(`SELECT c.id,c.body,c.language,${columns} FROM json_each(?) j JOIN comments c ON c.id=j.value JOIN posts p ON p.id=c.post
      LEFT JOIN translations t ON t.kind='comment' AND t.item=c.id AND t.target=? WHERE p.hidden=0 AND c.body<>''`,ids("comment"),target),
  ])).map(result => new Map(result.results.map(row => [row.id,row])));
  const claims = items.map(({ kind,id }): Claim => {
    const row = (kind === "post" ? posts : comments).get(id);
    if (!row) return { kind,id,state:"missing" };
    if (row.language === target || !letters.test(row.body)) return { kind,id,state:"same",source:row.language ?? target };
    if (row.value !== null) return { kind,id,state:"done",value:row.value,source:row.source! };
    if ((row.lease_until ?? 0)>now) return { kind,id,state:"pending" };
    if ((row.retry_at ?? 0)>now) return { kind,id,state:"failed",retryAfter:Math.ceil((row.retry_at!-now)/1000) };
    return { kind,id,state:"claimed",body:row.body,source:row.language };
  });
  const wanted = claims.filter(claim => claim.state === "claimed");
  if (!wanted.length) return claims;
  const busy = (retryAfter: number) => claims.map((claim): Claim => claim.state === "claimed" ? { kind:claim.kind,id:claim.id,state:"busy",retryAfter } : claim);
  try { await admit(); } catch (error) {
    if (error instanceof RequestError) return busy(60);
    throw error;
  }
  const wait = await reserve(wanted.reduce((total,claim) => total+reserved(claim.body),0),budget,now);
  if (wait) return busy(wait);
  const { results } = await sql(`INSERT INTO translations(kind,item,target,lease,lease_until)
      SELECT json_extract(value,'$.kind'),json_extract(value,'$.id'),?1,?2,?3 FROM json_each(?4) WHERE true
    ON CONFLICT(kind,item,target) DO UPDATE SET lease=excluded.lease,lease_until=excluded.lease_until
      WHERE translations.value IS NULL AND translations.lease_until<=?5 AND translations.retry_at<=?5 RETURNING kind,item`,
    target,lease,now+30000,JSON.stringify(wanted.map(({ kind,id }) => ({ kind,id }))),now).all<{ kind: string; item: string }>();
  const held = new Set(results.map(row => row.kind+":"+row.item));
  const lost = wanted.filter(claim => !held.has(claim.kind+":"+claim.id));
  if (lost.length) await db().batch(giveBack(lost.reduce((total,claim) => total+reserved(claim.body),0),now));
  return claims.map((claim): Claim => claim.state === "claimed" && !held.has(claim.kind+":"+claim.id) ? { kind:claim.kind,id:claim.id,state:"pending" } : claim);
}

// Returns the items that were edited, hidden or deleted while the provider was working.
export async function finishTranslations(items: Finished[], target: string, lease: string, bodies: string[], used: number): Promise<TranslationItem[]> {
  const now = Date.now();
  const unused = Math.max(0,bodies.reduce((total,body) => total+reserved(body),0)-used);
  const results = await db().batch([
    ...items.map(item => "value" in item
      ? sql(`UPDATE translations SET value=?,source=?,lease=NULL,lease_until=0,failures=0,retry_at=0 WHERE kind=? AND item=? AND target=? AND lease=? AND ${visible(item.kind)} RETURNING item`,
        item.value,item.source,item.kind,item.id,target,lease)
      : sql(`UPDATE translations SET lease=NULL,lease_until=0,retry_at=?+MIN(21600000,8000*(1<<(2*MIN(failures,8)))),failures=MIN(failures+1,10)
        WHERE kind=? AND item=? AND target=? AND lease=? AND ${visible(item.kind)} RETURNING item`,now,item.kind,item.id,target,lease)),
    ...(unused ? giveBack(unused,now) : []),
    ...items.flatMap(item => "value" in item ? [sql(`UPDATE ${item.kind === "post" ? "posts" : "comments"} SET language=? WHERE id=? AND language IS NULL`,item.source,item.id)] : []),
  ]);
  return items.filter((_,index) => !results[index].results.length).map(({ kind,id }) => ({ kind,id }));
}
const visible = (kind: "post" | "comment") => kind === "post" ? "EXISTS(SELECT 1 FROM posts WHERE id=translations.item AND hidden=0)"
  : "EXISTS(SELECT 1 FROM comments c JOIN posts p ON p.id=c.post WHERE c.id=translations.item AND c.body<>'' AND p.hidden=0)";

export async function withTranslations(posts: Post[], target: string | null): Promise<Post[]> {
  if (!target || !posts.length) return posts;
  const find = (kind: string, ids: string[]) => sql(`SELECT item,source,value FROM translations
    WHERE kind='${kind}' AND item IN (SELECT value FROM json_each(?)) AND target=? AND value IS NOT NULL`,JSON.stringify(ids),target);
  const foreign = (entry: { language?: string | null }) => entry.language !== target;
  const [forPosts,forComments] = (await db().batch<{ item: string; source: string; value: string }>([
    find("post",posts.filter(foreign).map(post => post.id)),
    find("comment",posts.flatMap(post => post.comments).filter(comment => !comment.removed && foreign(comment)).map(comment => comment.id)),
  ])).map(result => new Map(result.results.map(({ item,source,value }) => [item,{ value,source,target }])));
  return posts.map(post => ({ ...post,...(forPosts.has(post.id) ? { translation:forPosts.get(post.id) } : {}),
    comments:post.comments.map(comment => forComments.has(comment.id) ? { ...comment,translation:forComments.get(comment.id) } : comment) }));
}
