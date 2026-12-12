import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { challengePrefix, reportReasons } from "./brand";
import { eligibleReactionSql, isReaction, pulseWindows, type Reaction } from "./comedy";
import { db, RequestError, sql, type Row, type Statement } from "./database";
import type { Activity, Comment, CountryPrivacy, Post, Snapshot } from "./model";
import { appeal, decisions, flagStatement, mayPublish, ownDecisions, type Kind } from "./moderation";
import { withTranslations } from "./translation-store";
import { day, isCountry, isLanguage, presenceBucket, type WorldActivity } from "./world";

const secretPattern = /^[a-f0-9]{64}$/;
const newSecret = () => randomBytes(32).toString("hex");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
export const guestLifetime = 365*day;

/* Shared pages. One reader per interval pays for the query and everyone else reads a single row. */

async function cached<T>(key: string, seconds: number | ((value: T) => number), build: () => Promise<T>): Promise<T> {
  if (process.env.NOBIO_PAGE_CACHE === "off") return build();
  const now = Date.now();
  const row = await sql("SELECT made,body FROM page_cache WHERE key=?",key).first<{ made: number; body: string }>();
  if (row) {
    const saved = JSON.parse(row.body) as T;
    if (now-row.made<(typeof seconds === "number" ? seconds : seconds(saved))*1000) return saved;
  }
  const value = await build();
  await sql("INSERT INTO page_cache VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET made=excluded.made,body=excluded.body",key,now,JSON.stringify(value)).run();
  return value;
}
export const refreshFeeds = () => sql("DELETE FROM page_cache WHERE key>='feed:' AND key<'feed:T'");
export const refreshEverything = () => sql("DELETE FROM page_cache");

/* Guests */

export async function viewer(token?: string) {
  if (!token || !secretPattern.test(token)) return null;
  const id = digest(token);
  const now = Date.now();
  const session = await sql(`SELECT id FROM sessions WHERE id=? AND expires>?
    UNION ALL SELECT owner FROM guest_tokens WHERE token=? AND expires>? LIMIT 1`,id,now,id,now).first<{ id: string }>();
  return session?.id ?? null;
}

export async function renewGuest(token: string | undefined, now = Date.now()) {
  if (!token || !secretPattern.test(token)) return false;
  const id = digest(token);
  const limits = [now+guestLifetime,id,now,now+guestLifetime-day] as const;
  const updated = await db().batch([
    sql("UPDATE sessions SET expires=? WHERE id=? AND expires>? AND expires<=? RETURNING id",...limits),
    sql("UPDATE guest_tokens SET expires=? WHERE token=? AND expires>? AND expires<=? RETURNING token",...limits),
  ]);
  return updated.some(result => result.results.length>0);
}

export async function guest() {
  const token = newSecret();
  const id = digest(token);
  const now = Date.now();
  await db().batch([
    sql("INSERT INTO sessions(id,expires) VALUES (?,?)",id,now+guestLifetime),
    sql("INSERT INTO presence(owner,joined,seen,country) VALUES (?,?,?,NULL)",id,now,now),
    sql("INSERT OR IGNORE INTO presence_buckets(bucket,owner) VALUES (?,?)",Math.floor(now/presenceBucket)*presenceBucket,id),
  ]);
  return { id,token };
}

export async function consumeQuota(scope: string, limit: number, seconds = 60) {
  const now = Date.now();
  const allowed = await sql(`INSERT INTO quotas(scope,expires,count) VALUES (?,?,1) ON CONFLICT(scope) DO UPDATE SET
      count=CASE WHEN quotas.expires<=? THEN 1 ELSE quotas.count+1 END,expires=CASE WHEN quotas.expires<=? THEN excluded.expires ELSE quotas.expires END
    WHERE quotas.expires<=? OR quotas.count<? RETURNING count`,scope,now+seconds*1000,now,now,now,limit).first();
  if (!allowed) throw new RequestError("Too many requests. Try again in a minute.",429);
}

/* Reading */

const challenges = [
  "Describe your job badly.",
  "Finish the sentence: My biggest financial mistake was…",
  "Give the worst possible dating advice.",
  "Describe adulthood in five words.",
  "What’s the most useless talent you have?",
  "Write a motivational quote that motivates absolutely nobody.",
  "Explain your sleep schedule without using the word disaster.",
];
export function dailyChallenge(now = Date.now()) {
  return { id:challengePrefix+new Date(now).toISOString().slice(0,10),body:challenges[Math.floor(now/day)%challenges.length] };
}

type BarePost = Omit<Post,"comments">;
const postColumns = "p.id,p.body,p.created,p.edited,p.question AS challenge,p.country,p.language,p.laughs,p.reactions";
const listed = "IN (SELECT value FROM json_each(?))";
const list = (ids: Iterable<string>) => JSON.stringify([...ids]);

async function withThreads(posts: BarePost[], language: string | null): Promise<Post[]> {
  if (!posts.length) return [];
  const { results } = await sql(`SELECT id,post,parent,body,created,depth,country,language FROM (
      SELECT *,ROW_NUMBER() OVER (PARTITION BY post ORDER BY created,id) place FROM comments WHERE post ${listed}
    ) WHERE place<=200 ORDER BY post,created,id`,list(posts.map(post => post.id))).all<Omit<Comment,"removed"> & { post: string }>();
  const threads = Map.groupBy(results,comment => comment.post);
  return withTranslations(posts.map(post => ({ ...post,comments:(threads.get(post.id) ?? []).map(({ id,parent,body,created,depth,country,language }): Comment =>
    body ? { id,parent,body,created,depth,country,language } : { id,parent,body:"Reply removed.",created,depth,country:null,language:null,removed:true }) })),language);
}

export async function feedPage(kind: "Latest" | "Trending" | "Challenge", offset: number, asOf: number, language: string | null) {
  const build = async () => {
    const limit = 13;
    const query = kind === "Trending"
      ? sql(`SELECT ${postColumns} FROM (SELECT post,COUNT(*) score FROM likes WHERE active=1 AND first>? AND first<=? AND kind IN (${eligibleReactionSql}) GROUP BY post) r
          JOIN posts p ON p.id=r.post WHERE p.hidden=0 ORDER BY r.score DESC,p.created DESC,p.id LIMIT ? OFFSET ?`,asOf-day,asOf,limit,offset)
      : kind === "Challenge"
        ? sql(`SELECT ${postColumns} FROM posts p WHERE p.question=? AND p.hidden=0 AND p.created<=? ORDER BY p.created DESC,p.id LIMIT ? OFFSET ?`,dailyChallenge().id,asOf,limit,offset)
        : sql(`SELECT ${postColumns} FROM posts p WHERE p.hidden=0 AND p.created<=? ORDER BY p.created DESC,p.id LIMIT ? OFFSET ?`,asOf,limit,offset);
    const { results } = await query.all<BarePost>();
    return { posts:await withThreads(results.slice(0,12),language),next:results.length>12 ? offset+12 : null };
  };
  // Everyone opening the app asks for the same first page.
  return offset === 0 && Date.now()-asOf<120000 ? cached(["feed",kind,language ?? "-"].join(":"),kind === "Trending" ? 300 : 60,build) : build();
}

export async function randomJoke() {
  const pick = "SELECT id FROM posts WHERE +hidden=0 AND rowid>=? ORDER BY rowid LIMIT 1";
  const last = (await sql("SELECT MAX(rowid) last FROM posts").first<{ last: number | null }>())?.last ?? 0;
  const joke = await sql(pick,1+Math.floor(Math.random()*last)).first<{ id: string }>() ?? await sql(pick,0).first<{ id: string }>();
  return joke?.id ?? null;
}

async function pulse(now: number): Promise<Snapshot["pulse"]> {
  const recent = (span: number) => sql(`SELECT p.id,r.score FROM (SELECT post,COUNT(*) score FROM likes WHERE active=1 AND first>? AND first<=? AND kind IN (${eligibleReactionSql}) GROUP BY post) r
    JOIN posts p ON p.id=r.post WHERE p.hidden=0 ORDER BY r.score DESC,p.created DESC,p.id LIMIT 5`,now-span,now);
  const [daily,weekly,always] = (await db().batch<{ id: string; score: number }>([recent(pulseWindows.Daily),recent(pulseWindows.Weekly),
    sql("SELECT id,laughs score FROM posts WHERE hidden=0 AND laughs>0 ORDER BY laughs DESC,created DESC,id LIMIT 5")])).map(result => result.results);
  const ranked = list(new Set([...daily,...weekly,...always].map(entry => entry.id)));
  if (ranked !== "[]") {
    // The first time a joke ranks, its author hears about it.
    await sql(`INSERT OR IGNORE INTO pulse_entries(post,created) SELECT value,? FROM json_each(?)
      WHERE value NOT IN (SELECT post FROM pulse_entries WHERE post ${listed})`,now,ranked,ranked).run();
  }
  return { Daily:daily,Weekly:weekly,"All time":always };
}

const publicPage = (language: string | null) => cached("pulse:"+(language ?? "-"),180,async () => {
  const rankings = await pulse(Date.now());
  const ids = list(new Set(Object.values(rankings).flat().map(entry => entry.id)));
  const { results } = await sql(`SELECT ${postColumns} FROM posts p WHERE p.id ${listed} AND p.hidden=0`,ids).all<BarePost>();
  return { pulse:rankings,posts:await withThreads(results,language) };
});

export async function snapshot(owner: string | null, focus: string | null, language: string | null): Promise<Omit<Snapshot,"recovery" | "detectedCountry">> {
  const shared = await publicPage(language);
  const queries: Record<string,Statement> = owner ? {
    mine:sql("SELECT id FROM posts WHERE owner=? AND hidden=0 ORDER BY created DESC LIMIT 100",owner),
    reacted:sql("SELECT l.post id,l.kind FROM likes l JOIN posts p ON p.id=l.post WHERE l.owner=? AND l.active=1 AND p.hidden=0 ORDER BY l.first DESC LIMIT 300",owner),
    saved:sql("SELECT b.post id FROM bookmarks b JOIN posts p ON p.id=b.post WHERE b.owner=? AND p.hidden=0 LIMIT 100",owner),
    comments:sql(`SELECT c.id,c.post,c.body,c.created FROM comments c JOIN posts p ON c.post=p.id
      WHERE c.owner=? AND p.hidden=0 AND c.body<>'' ORDER BY c.created DESC LIMIT 100`,owner),
    received:sql("SELECT id,reactions count FROM posts WHERE owner=? AND hidden=0 AND reactions>0 ORDER BY reactions DESC,id LIMIT 100",owner),
    appearances:sql(`SELECT 'pulse-'||e.post id,e.post,'Your joke entered The Pulse.' body,e.created FROM posts p JOIN pulse_entries e ON e.post=p.id
      WHERE p.owner=? AND p.hidden=0 ORDER BY e.created DESC LIMIT 50`,owner),
    replies:sql(`SELECT * FROM (
        SELECT c.id,c.post,'Someone replied to your joke.' body,c.created FROM posts p JOIN comments c ON c.post=p.id
          WHERE p.owner=? AND p.hidden=0 AND c.parent IS NULL AND c.owner<>? AND c.body<>''
        UNION ALL SELECT c.id,c.post,'Someone replied in your thread.',c.created FROM comments mine JOIN comments c ON c.parent=mine.id JOIN posts p ON p.id=c.post
          WHERE mine.owner=? AND p.hidden=0 AND c.owner<>? AND c.body<>''
      ) ORDER BY created DESC LIMIT 50`,owner,owner,owner,owner),
    settings:sql("SELECT disclose,aggregate FROM guest_settings WHERE owner=?",owner),
    decisions:ownDecisions(owner),
  } : {};
  const names = Object.keys(queries);
  const answers = names.length ? await db().batch(Object.values(queries)) : [];
  const rows = <T,>(name: string) => (answers[names.indexOf(name)]?.results ?? []) as T[];
  const ids = (name: string) => rows<{ id: string }>(name).map(row => row.id);
  const myReactions = Object.fromEntries(rows<{ id: string; kind: Reaction }>("reacted").map(row => [row.id,row.kind]));
  const mine = ids("mine"), laughed = Object.keys(myReactions), saved = ids("saved");
  const have = new Set(shared.posts.map(post => post.id));
  // A guest's own actions show at once, so their posts come from the tables and replace the shared copy.
  const wanted = new Set([...(focus ? [focus] : []),...mine.slice(0,40),...laughed.slice(0,40),...saved.slice(0,40)]);
  const own = wanted.size ? await withThreads((await sql(`SELECT ${postColumns} FROM posts p WHERE p.id ${listed} AND p.hidden=0`,list(wanted)).all<BarePost>()).results,language) : [];
  const fresh = new Map(own.map(post => [post.id,post]));
  const appearances = rows<Activity>("appearances");
  const settings = rows<{ disclose: number | null; aggregate: number }>("settings")[0];
  return {
    posts:[...shared.posts.map(post => fresh.get(post.id) ?? post).filter(post => !wanted.has(post.id) || fresh.has(post.id)),...own.filter(post => !have.has(post.id))],
    pulse:shared.pulse,mine,laughed,saved,myReactions,challenge:dailyChallenge(),appearances,session:!!owner,
    comments:rows<Activity>("comments"),received:rows<{ id: string; count: number }>("received"),
    decisions:decisions(rows("decisions")),
    notifications:[...appearances.map(item => ({ ...item,body:"The internet thinks you’re funny. Your joke just entered The Pulse." })),...rows<Activity>("replies")]
      .sort((a,b) => b.created-a.created),
    countryPrivacy:{ disclose:settings?.disclose === 1,aggregate:settings?.aggregate === 1,decided:settings?.disclose != null },
  };
}

export function publicText(kind: "post" | "comment", id: string) {
  return (kind === "post" ? sql("SELECT body,language,country FROM posts WHERE id=? AND hidden=0",id)
    : sql("SELECT c.body,c.language FROM comments c JOIN posts p ON c.post=p.id WHERE c.id=? AND p.hidden=0 AND c.body<>''",id))
    .first<{ body: string; language: string | null; country?: string | null }>();
}

/* Writing. Every statement names the owner, so one guest can never change another guest's rows. */

function content(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.trim().length>max) throw new RequestError(`Enter 1–${max} characters.`);
  return value.trim();
}
const fingerprint = (body: string) => body.toLowerCase().replace(/[\s\p{P}]+/gu,"") || body;

function postGuard(owner: string, body: string, print: string, now: number) {
  const substantial = [...body].length>=12 ? 1 : 0;
  return {
    busy:sql("SELECT COUNT(*)>=5 hit FROM (SELECT 1 FROM posts WHERE owner=? AND created>? LIMIT 5)",owner,now-60000),
    mine:sql("SELECT EXISTS(SELECT 1 FROM posts WHERE fingerprint=? AND created>? AND owner=? AND body<>'') hit",print,now-day,owner),
    copied:sql(`SELECT ?1 AND (EXISTS(SELECT 1 FROM posts WHERE fingerprint=?2 AND created>?3 AND hidden=1 AND body<>'')
      OR (SELECT COUNT(*) FROM posts WHERE fingerprint=?2 AND created>?4 AND body<>'')>=2) hit`,substantial,print,now-30*day,now-day),
  };
}

const removedBefore = (table: "posts" | "comments", body: string, now: number) => sql(`SELECT ?1 AND EXISTS(SELECT 1 FROM ${table} WHERE fingerprint=?2 AND created>?3
  AND ${table === "posts" ? "hidden=1 AND body<>''" : "moderated_body IS NOT NULL"}) hit`,[...body].length>=12 ? 1 : 0,fingerprint(body),now-30*day);

async function refused(checks: [Statement,RequestError][]) {
  const results = await db().batch<{ hit: number }>(checks.map(([statement]) => statement));
  const index = results.findIndex(result => result.results[0]?.hit);
  if (index>=0) throw checks[index][1];
}

// Returns what was written, so it can get a second look once the visitor has their answer.
export async function mutate(owner: string, input: Record<string,unknown>, detectedCountry: string | null): Promise<{ kind: Kind; id: string } | void> {
  const now = Date.now();
  if (input.action === "appeal") return appeal(owner,input,now);
  if (["post","comment","edit"].includes(String(input.action)) || input.action === "reaction" && input.active) await mayPublish(owner,now);
  const settings = () => sql("SELECT disclose FROM guest_settings WHERE owner=?",owner).first<{ disclose: number | null }>();
  if (input.action === "country-privacy") {
    const { field,enabled } = input;
    // The composer switch covers new jokes. Settings also clears the label from earlier ones.
    const keep = input.keepPrevious === true;
    if (typeof enabled !== "boolean" || (field !== "disclose" && field !== "aggregate")) throw new RequestError("Invalid request.");
    if (enabled && !detectedCountry) throw new RequestError("Country detection is unavailable.");
    await db().batch([
      sql(`INSERT INTO guest_settings(owner,${field}) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET ${field}=excluded.${field}`,owner,enabled ? 1 : 0),
      ...(field === "aggregate" ? [sql("UPDATE presence SET country=? WHERE owner=?",enabled ? detectedCountry : null,owner)] : enabled || keep ? [] : [
        sql("UPDATE posts SET country=NULL WHERE owner=? AND country IS NOT NULL",owner),
        sql("UPDATE comments SET country=NULL WHERE owner=? AND country IS NOT NULL",owner),
        refreshEverything(),
      ]),
    ]);
    return;
  }
  if (input.language != null && !isLanguage(input.language)) throw new RequestError("Invalid language.");
  const language = isLanguage(input.language) ? input.language : null;
  if (input.action === "post") {
    const today = dailyChallenge(now).id;
    const challenge = input.challenge ?? null;
    if (challenge !== null && challenge !== today) throw new RequestError("Today’s comedy challenge has changed.",409);
    const body = content(input.body,500);
    const print = fingerprint(body);
    const guard = postGuard(owner,body,print,now);
    await refused([
      [guard.busy,new RequestError("Please wait before posting again.",429)],
      [guard.mine,new RequestError("You already posted this joke.",409)],
      [guard.copied,new RequestError("This joke is already making the rounds. Try a fresh one.",409)],
    ]);
    const country = detectedCountry && (await settings())?.disclose === 1 ? detectedCountry : null;
    const id = randomUUID();
    // The conditions repeat inside the insert so simultaneous requests cannot slip past them.
    const saved = await db().batch([
      sql(`INSERT INTO posts(id,owner,body,created,question,country,language,fingerprint) SELECT ?1,?2,?3,?4,?5,?6,?7,?8
        WHERE (SELECT COUNT(*) FROM posts WHERE owner=?2 AND created>?9)<5
          AND NOT EXISTS(SELECT 1 FROM posts WHERE fingerprint=?8 AND created>?10 AND owner=?2 AND body<>'') RETURNING id`,
        id,owner,body,now,challenge === null ? null : today,country,language,print,now-60000,now-day),
      flagStatement("post",id,body,now),
      refreshFeeds(),
    ]);
    if (!saved[0].results.length) throw new RequestError("Please wait before posting again.",429);
    return { kind:"post",id };
  }

  const unavailable = () => new RequestError("Post unavailable.",404);
  const noReply = () => new RequestError("Reply unavailable.",404);
  if (typeof input.post !== "string") throw unavailable();
  const id = input.post;
  const post = await sql("SELECT owner FROM posts WHERE id=? AND hidden=0",id).first<{ owner: string }>();
  if (!post) throw unavailable();
  const own = () => { if (post.owner !== owner) throw unavailable(); };
  const changed = async (statement: Statement, error: RequestError, ...also: Statement[]) => {
    const [result] = await db().batch([statement,...also,refreshEverything()]);
    if (!result.results.length) throw error;
  };
  switch (input.action) {
    case "reaction": {
      if (post.owner === owner) throw new RequestError("You can’t react to your own joke.");
      if (typeof input.active !== "boolean") throw new RequestError("Invalid reaction.");
      if (!isReaction(input.kind)) throw new RequestError("Choose a reaction.");
      if (input.active) {
        await sql(`INSERT INTO likes(post,owner,first,active,kind) VALUES (?,?,?,1,?)
          ON CONFLICT(post,owner) DO UPDATE SET active=1,kind=excluded.kind WHERE active=0 OR kind<>excluded.kind`,id,owner,now,input.kind).run();
      } else await sql("UPDATE likes SET active=0 WHERE post=? AND owner=? AND active=1",id,owner).run();
      return;
    }
    case "edit": {
      own();
      const body = content(input.body,500);
      // Editing is no way around a removal.
      await refused([[removedBefore("posts",body,now),new RequestError("This joke is already making the rounds. Try a fresh one.",409)]]);
      await changed(sql("UPDATE posts SET body=?,language=?,edited=?,fingerprint=? WHERE id=? AND owner=? AND hidden=0 RETURNING id",body,language,now,fingerprint(body),id,owner),unavailable(),flagStatement("post",id,body,now));
      return { kind:"post",id };
    }
    case "delete":
      own();
      await db().batch([sql("UPDATE posts SET hidden=1,body='',country=NULL,language=NULL,question=NULL,fingerprint=NULL WHERE id=? AND owner=?",id,owner),refreshEverything()]);
      return;
    case "remove-country":
      own();
      return changed(sql("UPDATE posts SET country=NULL WHERE id=? AND owner=? RETURNING id",id,owner),unavailable());
    case "bookmark":
      if (typeof input.active !== "boolean") throw new RequestError("Invalid bookmark.");
      await (input.active ? sql("INSERT OR IGNORE INTO bookmarks(post,owner) VALUES (?,?)",id,owner) : sql("DELETE FROM bookmarks WHERE post=? AND owner=?",id,owner)).run();
      return;
    case "comment": {
      const parent = typeof input.parent === "string" ? input.parent : null;
      const above = parent ? await sql("SELECT depth FROM comments WHERE id=? AND post=?",parent,id).first<{ depth: number }>() : null;
      if (parent && !above || (above?.depth ?? -1)>=4) throw new RequestError("This reply is unavailable.");
      const body = content(input.body,400);
      const print = fingerprint(body);
      const repeated = () => new RequestError("This reply has already been posted.",409);
      await refused([
        [sql("SELECT COUNT(*)>=10 hit FROM (SELECT 1 FROM comments WHERE owner=? AND created>? LIMIT 10)",owner,now-60000),new RequestError("Please wait before replying again.",429)],
        [sql("SELECT EXISTS(SELECT 1 FROM comments WHERE fingerprint=? AND created>? AND owner=? AND post=? AND body<>'') hit",print,now-day,owner,id),repeated()],
        [sql("SELECT ? AND (SELECT COUNT(*) FROM comments WHERE fingerprint=? AND created>? AND body<>'')>=4 hit",[...body].length>=12 ? 1 : 0,print,now-3600000),repeated()],
        [removedBefore("comments",body,now),repeated()],
      ]);
      const country = detectedCountry && (await settings())?.disclose === 1 ? detectedCountry : null;
      const reply = randomUUID();
      const [saved] = await db().batch([sql(`INSERT INTO comments(id,post,owner,parent,body,created,depth,country,language,fingerprint) SELECT ?1,?2,?3,?4,?5,?6,?7,?8,?9,?10
        WHERE (SELECT COUNT(*) FROM comments WHERE owner=?3 AND created>?11)<10
          AND NOT EXISTS(SELECT 1 FROM comments WHERE fingerprint=?10 AND created>?12 AND owner=?3 AND post=?2 AND body<>'') RETURNING id`,
        reply,id,owner,parent,body,now,(above?.depth ?? -1)+1,country,language,print,now-60000,now-day),flagStatement("comment",reply,body,now)]);
      if (!saved.results.length) throw new RequestError("Please wait before replying again.",429);
      return { kind:"comment",id:reply };
    }
    case "delete-reply":
      if (typeof input.comment !== "string") throw noReply();
      return changed(sql(`UPDATE comments SET body='',moderated_body=NULL,country=NULL,language=NULL,fingerprint=NULL
        WHERE id=? AND post=? AND owner=? AND body<>'' RETURNING id`,input.comment,id,owner),noReply());
    case "remove-reply-country":
      if (typeof input.comment !== "string") throw noReply();
      return changed(sql("UPDATE comments SET country=NULL WHERE id=? AND post=? AND owner=? AND body<>'' RETURNING id",input.comment,id,owner),noReply());
    case "report":
      if (!reportReasons.some(reason => reason === input.reason)) throw new RequestError("Choose a report reason.");
      if (typeof input.comment === "string") {
        if (!await sql("SELECT 1 hit FROM comments WHERE id=? AND post=? AND body<>''",input.comment,id).first()) throw noReply();
        await sql("INSERT OR IGNORE INTO reply_reports(comment,post,owner,reason,created) VALUES (?,?,?,?,?)",input.comment,id,owner,String(input.reason),now).run();
      } else {
        // One report each, which counts again if the joke was edited after staff reviewed it.
        await sql(`INSERT INTO reports(post,owner,reason,created) VALUES (?,?,?,?) ON CONFLICT(post,owner) DO UPDATE SET reason=excluded.reason,created=excluded.created,resolved=NULL
          WHERE reports.resolved IS NOT NULL AND (SELECT edited FROM posts WHERE id=reports.post)>reports.resolved`,id,owner,String(input.reason),now).run();
      }
      return;
    default:
      throw new RequestError("Unknown action.");
  }
}

/* Presence. A visible tab pings every few minutes; nothing is written when the last ping is recent. */

export async function heartbeat(owner: string, detectedCountry: string | null, now = Date.now()) {
  const row = await sql("SELECT p.seen,p.country,COALESCE(s.aggregate,0) aggregate FROM presence p LEFT JOIN guest_settings s ON s.owner=p.owner WHERE p.owner=?",owner)
    .first<{ seen: number; country: string | null; aggregate: number }>();
  const country = row?.aggregate && isCountry(detectedCountry) ? detectedCountry : null;
  if (row && row.seen>now-240000 && row.country === country) return;
  await db().batch([
    sql("INSERT INTO presence(owner,joined,seen,country) VALUES (?,NULL,?,?) ON CONFLICT(owner) DO UPDATE SET seen=excluded.seen,country=excluded.country",owner,now,country),
    sql("INSERT OR IGNORE INTO presence_buckets(bucket,owner) VALUES (?,?)",Math.floor(now/presenceBucket)*presenceBucket,owner),
  ]);
}

type Sized = { size: number; activity: WorldActivity };
// Counting reads every joke and member, so the copy is kept longer as the site grows. That holds daily database reads steady.
const worldLifetime = ({ size }: Sized) => Math.max(60,Math.min(3600,size/15));

export const worldActivity = async () => (await cached("world-totals",worldLifetime,async (): Promise<Sized> => {
  const [shared,totals,members,size] = (await db().batch<Row>([
    sql("SELECT country,COUNT(*) jokes FROM posts WHERE hidden=0 AND country IS NOT NULL GROUP BY country"),
    sql("SELECT COUNT(*) jokes,COALESCE(SUM(reactions),0) reactions FROM posts WHERE hidden=0"),
    // Restoring an account ends its first session and leaves a token. Deleting one leaves neither.
    sql("SELECT COUNT(*) n FROM sessions WHERE expires>0 OR id IN (SELECT owner FROM guest_tokens)"),
    sql("SELECT (SELECT COALESCE(MAX(rowid),0) FROM posts)+(SELECT COUNT(*) FROM sessions) n"),
  ])).map(result => result.results);
  const regions = shared.map(row => ({ country:String(row.country),jokes:Number(row.jokes) }))
    .sort((a,b) => b.jokes-a.jokes || a.country.localeCompare(b.country));
  return { size:Number(size[0].n),activity:{ countries:regions.length,members:Number(members[0].n),jokes:Number(totals[0].jokes),reactions:Number(totals[0].reactions),regions } };
})).activity;

/* Recovery */

// Ends every existing session and starts one for the new token. `owner` selects the guest from a still-valid secret.
const rotate = (token: string, now: number, owner: string, ...values: (string | number)[]) => {
  const holder = "(SELECT owner FROM guest_tokens WHERE token=?)";
  return [
    sql(`INSERT INTO guest_tokens(token,owner,expires) SELECT ?,owner,? FROM (${owner}) RETURNING owner`,digest(token),now+guestLifetime,...values),
    sql(`UPDATE sessions SET expires=0 WHERE id=${holder}`,digest(token)),
    sql(`DELETE FROM guest_tokens WHERE owner=${holder} AND token<>?`,digest(token),digest(token)),
    sql(`DELETE FROM recovery_email_tokens WHERE owner=${holder}`,digest(token)),
  ];
};

export async function issueRecovery(owner: string) {
  const code = newSecret();
  await sql("INSERT INTO recovery(owner,code,expires) VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET code=excluded.code,expires=excluded.expires",owner,digest(code),Date.now()+365*day).run();
  return code;
}
export const revokeRecovery = (owner: string) => sql("DELETE FROM recovery WHERE owner=?",owner).run();

export async function restoreGuest(code: unknown) {
  const invalid = () => new RequestError("Invalid or expired recovery code.");
  if (typeof code !== "string" || !secretPattern.test(code.trim())) throw invalid();
  const token = newSecret();
  const now = Date.now();
  const results = await db().batch([...rotate(token,now,"SELECT owner FROM recovery WHERE code=? AND expires>?",digest(code.trim()),now),
    sql("DELETE FROM recovery WHERE code=?",digest(code.trim()))]);
  if (!results[0].results.length) throw invalid();
  return token;
}

export function normalizeRecoveryEmail(value: unknown) {
  if (typeof value !== "string") throw new RequestError("Enter a valid email address.");
  const email = value.trim().toLowerCase();
  if (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError("Enter a valid email address.");
  return email;
}
export const keyedDigest = (purpose: string, value: string) => {
  const key = process.env.APP_SECRET;
  if (!key || key.length<32) throw new RequestError("This instance is not configured.",503);
  return createHmac("sha256",key).update(purpose+":"+value).digest("hex");
};

export async function recoveryStatus(owner: string | null) {
  if (!owner) return { key:false,email:false };
  const row = await sql("SELECT EXISTS(SELECT 1 FROM recovery WHERE owner=?1 AND expires>?2) key,EXISTS(SELECT 1 FROM recovery_email WHERE owner=?1) email",owner,Date.now())
    .first<{ key: number; email: number }>();
  return { key:!!row?.key,email:!!row?.email };
}

export async function createEmailLink(owner: string | null, email: string, purpose: "verify" | "restore") {
  const address = keyedDigest("email",email);
  await consumeQuota("recovery-email:"+address,2);
  if (purpose === "restore") {
    owner = (await sql("SELECT owner FROM recovery_email WHERE email_digest=?",address).first<{ owner: string }>())?.owner ?? null;
    if (!owner) return null;
  }
  if (!owner) throw new RequestError("Guest session required.",401);
  if (purpose === "verify") await consumeQuota("recovery-email-owner:"+owner,3);
  const value = newSecret();
  await sql(`INSERT INTO recovery_email_tokens(token,owner,email_digest,purpose,expires) VALUES (?,?,?,?,?)
    ON CONFLICT(owner,purpose) DO UPDATE SET token=excluded.token,email_digest=excluded.email_digest,expires=excluded.expires`,
    digest(value),owner,address,purpose,Date.now()+15*60000).run();
  return value;
}
export const revokeEmailLink = (value: string) => sql("DELETE FROM recovery_email_tokens WHERE token=?",digest(value)).run();

export async function redeemEmailLink(value: unknown, purpose: unknown, viewerId: string | null) {
  const invalid = () => new RequestError("Invalid or expired email link.");
  if (typeof value !== "string" || !secretPattern.test(value) || (purpose !== "verify" && purpose !== "restore")) throw invalid();
  const now = Date.now();
  if (purpose === "restore") {
    if (viewerId) throw new RequestError("Restore from a browser without an active guest session.",409);
    const token = newSecret();
    const [inserted] = await db().batch(rotate(token,now,`SELECT t.owner FROM recovery_email_tokens t JOIN recovery_email e ON e.owner=t.owner AND e.email_digest=t.email_digest
      WHERE t.token=? AND t.purpose='restore' AND t.expires>?`,digest(value),now));
    if (!inserted.results.length) throw invalid();
    return token;
  }
  const link = await sql("SELECT owner,email_digest FROM recovery_email_tokens WHERE token=? AND purpose='verify' AND expires>?",digest(value),now).first<{ owner: string; email_digest: string }>();
  if (!link) throw invalid();
  if (viewerId !== link.owner) throw new RequestError("Open this verification link in the browser that requested it.",403);
  const [saved] = await db().batch([
    sql(`INSERT INTO recovery_email(owner,email_digest) SELECT ?1,?2 WHERE NOT EXISTS(SELECT 1 FROM recovery_email WHERE email_digest=?2 AND owner<>?1)
      ON CONFLICT(owner) DO UPDATE SET email_digest=excluded.email_digest RETURNING owner`,link.owner,link.email_digest),
    sql("DELETE FROM recovery_email_tokens WHERE owner=?",link.owner),
  ]);
  if (!saved.results.length) throw new RequestError("This email cannot be used for this guest.",409);
  return null;
}

export const removeRecoveryEmail = (owner: string) => db().batch([
  sql("DELETE FROM recovery_email_tokens WHERE owner=?",owner),sql("DELETE FROM recovery_email WHERE owner=?",owner)]);

/* A guest's own data */

export async function exportGuest(owner: string) {
  const [posts,replies,reactions,bookmarks,appeals] = (await db().batch([
    sql("SELECT id,body,created,edited,question AS challenge,language,country,hidden FROM posts WHERE owner=? AND body<>''",owner),
    sql("SELECT id,post,parent,body,created,country FROM comments WHERE owner=? AND body<>''",owner),
    sql("SELECT post,kind,first,active FROM likes WHERE owner=?",owner),
    sql("SELECT post FROM bookmarks WHERE owner=?",owner),
    sql("SELECT kind,item,message,created,resolved,outcome FROM appeals WHERE owner=?",owner),
  ])).map(result => result.results);
  const { appearances,notifications,received,decisions } = await snapshot(owner,null,null);
  return { posts,replies,reactions,bookmarks,appearances,notifications,received,decisions,appeals };
}

export const deleteGuest = (owner: string) => db().batch([
  sql("DELETE FROM pulse_entries WHERE post IN (SELECT id FROM posts WHERE owner=?)",owner),
  sql("DELETE FROM flags WHERE item IN (SELECT id FROM posts WHERE owner=?1 UNION ALL SELECT id FROM comments WHERE owner=?1)",owner),
  sql("UPDATE posts SET body='',hidden=1,question=NULL,country=NULL,language=NULL,fingerprint=NULL WHERE owner=?",owner),
  sql("UPDATE comments SET body='',moderated_body=NULL,country=NULL,language=NULL,fingerprint=NULL WHERE owner=?",owner),
  ...["likes","bookmarks","reports","reply_reports","presence_buckets","presence","guest_settings","recovery","recovery_email","recovery_email_tokens","guest_tokens","appeals","restrictions"]
    .map(table => sql(`DELETE FROM ${table} WHERE owner=?`,owner)),
  sql("UPDATE sessions SET expires=0 WHERE id=?",owner),
  refreshEverything(),
]);

// Runs on a schedule.
export const cleanUp = (now = Date.now()) => db().batch([
  sql("DELETE FROM quotas WHERE expires<?",now),
  sql("DELETE FROM presence_buckets WHERE bucket<?",now-day),
  sql("DELETE FROM recovery_email_tokens WHERE expires<?",now),
  sql("DELETE FROM guest_tokens WHERE expires<?",now),
  sql("DELETE FROM page_cache WHERE made<?",now-day),
  sql("DELETE FROM evidence WHERE expires<?",now),
  sql("DELETE FROM translation_usage WHERE period LIKE 'screen%' AND substr(period,-10)<?",new Date(now-7*day).toISOString().slice(0,10)),
  sql("DELETE FROM translation_usage WHERE period LIKE 'minute:%' AND period<?","minute:"+new Date(now-3600000).toISOString().slice(0,16)),
]);

export type { CountryPrivacy };
