import { eligibleReactionSql, isReaction, pulseWindows } from "./comedy";
import type { Reaction } from "./comedy";
import { challengePrefix, reportReasons } from "./brand";
import { DatabaseSync } from "node:sqlite";
import { randomBytes, randomUUID, createHash, createHmac } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Activity, Comment, Post, Snapshot } from "./model";

import { day, isCountry, isLanguage, presenceBucket, presenceThreshold, publishedCount } from "./world";
import type { WorldActivity } from "./world";

let database: DatabaseSync | undefined;
export function db() {
  if (database) return database;
  const path = resolve(/* turbopackIgnore: true */ process.env.NOBIO_LOCAL_DB ?? ".nobio/development.sqlite");
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  database = new DatabaseSync(path);
  database.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=3000;
    CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions, body TEXT NOT NULL,
      created INTEGER NOT NULL, question TEXT, hidden INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY, post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions,
      parent TEXT REFERENCES comments, body TEXT NOT NULL, created INTEGER NOT NULL, depth INTEGER NOT NULL CHECK(depth BETWEEN 0 AND 4)
    );
    CREATE TABLE IF NOT EXISTS likes (
      post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions, first INTEGER NOT NULL,
      active INTEGER NOT NULL CHECK(active IN (0,1)), PRIMARY KEY(post,owner)
    );
    CREATE TABLE IF NOT EXISTS bookmarks (
      post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions, PRIMARY KEY(post,owner)
    );
    CREATE TABLE IF NOT EXISTS reports (
      post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions,
      reason TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(post,owner)
    );
    CREATE TABLE IF NOT EXISTS presence (
      owner TEXT PRIMARY KEY REFERENCES sessions, joined INTEGER, seen INTEGER NOT NULL,
      country TEXT
    );
    CREATE TABLE IF NOT EXISTS presence_buckets (
      bucket INTEGER NOT NULL, owner TEXT NOT NULL REFERENCES sessions,
      PRIMARY KEY(bucket,owner)
    );
    CREATE TABLE IF NOT EXISTS pulse_entries (
      post TEXT PRIMARY KEY REFERENCES posts, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS local_quotas (
      scope TEXT PRIMARY KEY, minute INTEGER NOT NULL, count INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS local_quotas_minute ON local_quotas(minute);
    CREATE TABLE IF NOT EXISTS recovery (
      owner TEXT PRIMARY KEY REFERENCES sessions, code TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery_email (
      owner TEXT PRIMARY KEY REFERENCES sessions, email_digest TEXT UNIQUE NOT NULL
    );
    CREATE TABLE IF NOT EXISTS recovery_email_tokens (
      token TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions,
      email_digest TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('verify','restore')),
      expires INTEGER NOT NULL, UNIQUE(owner,purpose)
    );
    CREATE TABLE IF NOT EXISTS guest_tokens (
      token TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS guest_tokens_owner ON guest_tokens(owner);
    CREATE TABLE IF NOT EXISTS reply_reports (
      comment TEXT NOT NULL REFERENCES comments, post TEXT NOT NULL REFERENCES posts, owner TEXT NOT NULL REFERENCES sessions,
      reason TEXT NOT NULL, created INTEGER NOT NULL, resolved INTEGER, PRIMARY KEY(comment,owner)
    );
    CREATE TABLE IF NOT EXISTS moderation_events (
      id INTEGER PRIMARY KEY, kind TEXT NOT NULL, item TEXT NOT NULL, decision TEXT NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS posts_feed ON posts(hidden,created DESC,id);
    CREATE INDEX IF NOT EXISTS comments_thread ON comments(post,created,id);
    CREATE INDEX IF NOT EXISTS likes_pulse ON likes(active,first,post);
    CREATE INDEX IF NOT EXISTS likes_owner ON likes(owner,active);
    CREATE INDEX IF NOT EXISTS bookmarks_owner ON bookmarks(owner);
  `);
  database.exec("BEGIN IMMEDIATE");
  try {
    const columns = database.prepare("PRAGMA table_info(posts)").all();
    for (const [name,type] of [["country","TEXT"],["language","TEXT"],["edited","INTEGER"]]) {
      if (!columns.some(column => column.name === name)) database.exec("ALTER TABLE posts ADD COLUMN " + name + " " + type);
    }
    if (columns.some(column => column.name === "category")) database.exec("ALTER TABLE posts DROP COLUMN category");
    const comments = database.prepare("PRAGMA table_info(comments)").all();
    if (!comments.some(column => column.name === "country")) database.exec("ALTER TABLE comments ADD COLUMN country TEXT");
    if (!comments.some(column => column.name === "language")) database.exec("ALTER TABLE comments ADD COLUMN language TEXT");
    if (!comments.some(column => column.name === "moderated_body")) database.exec("ALTER TABLE comments ADD COLUMN moderated_body TEXT");
    const reports = database.prepare("PRAGMA table_info(reports)").all();
    if (!reports.some(column => column.name === "resolved")) database.exec("ALTER TABLE reports ADD COLUMN resolved INTEGER");
    const reactions = database.prepare("PRAGMA table_info(likes)").all();
    if (!reactions.some(column => column.name === "kind")) database.exec("ALTER TABLE likes ADD COLUMN kind TEXT NOT NULL DEFAULT 'laugh'");
    database.exec("COMMIT");
  } catch (error) {
    database.exec("ROLLBACK");
    database.close();
    database = undefined;
    throw error;
  }
  return database;
}

const digest = (token: string) => createHash("sha256").update(token).digest("hex");
export function viewer(token?: string) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const id = digest(token);
  const now = Date.now();
  const session = db().prepare(`SELECT id FROM sessions WHERE id=? AND expires>?
    UNION ALL SELECT owner FROM guest_tokens WHERE token=? AND expires>? LIMIT 1`).get(id,now,id,now);
  return typeof session?.id === "string" ? session.id : null;
}
export const guestLifetime = 365 * day;

export function renewGuest(token: string | undefined, now = Date.now()) {
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return false;
  const value = digest(token);
  const sql = db();
  const update = (table: "sessions" | "guest_tokens", key: "id" | "token") =>
    sql.prepare(`UPDATE ${table} SET expires=? WHERE ${key}=? AND expires>? AND expires<=?`)
      .run(now+guestLifetime,value,now,now+guestLifetime-day).changes;
  return !!(update("sessions","id") || update("guest_tokens","token"));
}

export function guest() {
  const token = randomBytes(32).toString("hex");
  const id = digest(token);
  const now = Date.now();
  db().prepare("INSERT INTO sessions VALUES (?,?)").run(id, now + guestLifetime);
  db().prepare("INSERT INTO presence VALUES (?,?,?,NULL)").run(id, now, now);
  heartbeat(id, null, now);
  return { id, token };
}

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
  const date = new Date(now).toISOString().slice(0,10);
  return { id: challengePrefix+date, body: challenges[Math.floor(now/day)%challenges.length] };
}

function rankJokes(now: number, span: number, limit: number) {
  return db().prepare(`SELECT p.id,COUNT(*) score FROM posts p JOIN likes l ON l.post=p.id
    WHERE p.hidden=0 AND l.active=1 AND l.kind IN (${eligibleReactionSql}) AND l.first>? AND l.first<=?
    GROUP BY p.id ORDER BY score DESC,p.created DESC,p.id ASC LIMIT ?`)
    .all(Number.isFinite(span) ? now-span : -1,now,limit) as Snapshot["pulse"]["Daily"];
}

function pulseAt(now: number): Snapshot["pulse"] {
  return Object.fromEntries(Object.entries(pulseWindows).map(([range,span]) =>
    [range,rankJokes(now,span,5)])) as Snapshot["pulse"];
}

export function randomJoke() {
  return db().prepare("SELECT id FROM posts WHERE hidden=0 ORDER BY random() LIMIT 1").get()?.id ?? null;
}

const postProjection = `SELECT p.id,p.body,p.created,p.edited,p.question AS challenge,p.country,p.language,
    (SELECT COUNT(*) FROM likes l WHERE l.post=p.id AND l.active=1 AND l.kind IN (${eligibleReactionSql})) laughs,
    (SELECT COUNT(*) FROM likes l WHERE l.post=p.id AND l.active=1) reactions
    FROM posts p WHERE p.hidden=0`;

function withThreads(posts: Omit<Post,"comments">[]) {
  const thread = db().prepare("SELECT id,parent,body,created,depth,country,language FROM comments WHERE post=? ORDER BY created,id");
  return posts.map(post => ({ ...post, comments: (thread.all(post.id) as unknown as Omit<Comment,"removed">[]).map(comment =>
    comment.body ? comment : { ...comment, body:"Reply removed.", country:null, language:null, removed:true }) }));
}

export function feedPage(kind: "Latest" | "Trending" | "Challenge", offset: number, asOf: number) {
  const limit = 13;
  const rows = kind === "Trending"
    ? db().prepare(postProjection + ` AND p.id IN (SELECT l.post FROM likes l WHERE l.active=1 AND l.kind IN (${eligibleReactionSql}) AND l.first>? AND l.first<=?)
      ORDER BY (SELECT count(*) FROM likes l WHERE l.post=p.id AND l.active=1 AND l.kind IN (${eligibleReactionSql}) AND l.first>? AND l.first<=?) DESC,p.created DESC,p.id LIMIT ? OFFSET ?`)
      .all(asOf-day,asOf,asOf-day,asOf,limit,offset)
    : db().prepare(postProjection + " AND p.created<=?" + (kind === "Challenge" ? " AND p.question=?" : "") + " ORDER BY p.created DESC,p.id LIMIT ? OFFSET ?")
      .all(asOf,...(kind === "Challenge" ? [dailyChallenge().id] : []),limit,offset);
  return { posts:withThreads(rows.slice(0,12) as unknown as Omit<Post,"comments">[]), next:rows.length>12 ? offset+12 : null };
}

export function hasLocalFeedFixtures() {
  return !!db().prepare("SELECT 1 FROM posts WHERE hidden=0 AND id GLOB 'fc80b200-2cd0-4ae9-b2f6-*' AND owner GLOB 'fixture:feed:author:*' LIMIT 1").get();
}

export function snapshot(id: string | null, focus?: string): Omit<Snapshot,"recovery"> {
  const sql = db();
  const posts = sql.prepare(postProjection+" ORDER BY p.created DESC,p.id LIMIT 100").all() as unknown as Omit<Post,"comments">[];
  const findPost = sql.prepare(postProjection+" AND p.id=?");
  const now = Date.now();
  const challenge = dailyChallenge(now);
  const pulse = pulseAt(now);
  const trending = rankJokes(now,pulseWindows.Daily,100).map(row=>row.id);
  const ids = (query: string) => id ? sql.prepare(query).all(id).map(row => String(row.id)) : [];
  const mine = ids("SELECT id FROM posts WHERE owner=? AND hidden=0 ORDER BY created DESC");
  const myReactions = Object.fromEntries(id ? sql.prepare(`SELECT l.post,l.kind FROM likes l JOIN posts p ON p.id=l.post
    WHERE l.owner=? AND l.active=1 AND p.hidden=0`).all(id).map(row => [row.post,row.kind]) : []) as Record<string,Reaction>;
  const laughed = Object.keys(myReactions);
  const saved = ids("SELECT b.post id FROM bookmarks b JOIN posts p ON p.id=b.post WHERE b.owner=? AND p.hidden=0");
  const challengeEntries = sql.prepare("SELECT id FROM posts WHERE question=? AND hidden=0 ORDER BY created DESC,id LIMIT 100").all(challenge.id).map(row => String(row.id));
  for (const postId of new Set([...(focus ? [focus] : []), ...mine, ...laughed, ...saved, ...challengeEntries, ...trending, ...Object.values(pulse).flat().map(item => item.id)])) {
    if (posts.some(post => post.id === postId)) continue;
    const post = findPost.get(postId) as Omit<Post,"comments"> | undefined;
    if (post) posts.push(post);
  }
  const appearances = id ? sql.prepare(`SELECT 'pulse-'||e.post id,e.post,'Your joke entered The Pulse.' body,e.created
    FROM pulse_entries e JOIN posts p ON p.id=e.post WHERE p.owner=? AND p.hidden=0 ORDER BY e.created DESC`).all(id) as Activity[] : [];
  const replyNotifications = id ? sql.prepare(`SELECT c.id,c.post,CASE WHEN c.parent IS NULL
      THEN 'Someone replied to your joke.' ELSE 'Someone replied in your thread.' END body,c.created
      FROM comments c JOIN posts p ON c.post=p.id LEFT JOIN comments parent ON c.parent=parent.id
      WHERE p.hidden=0 AND c.body<>'' AND c.owner<>? AND COALESCE(parent.owner,p.owner)=?`).all(id,id) as Activity[] : [];
  return {
    posts: withThreads(posts),
    pulse,mine,laughed,saved,myReactions,challenge,challengeEntries,trending,appearances,session:!!id,
    comments: id ? sql.prepare(`SELECT c.id,c.post,c.body,c.created FROM comments c
      JOIN posts p ON c.post=p.id WHERE c.owner=? AND p.hidden=0 AND c.body<>'' ORDER BY c.created DESC`).all(id) as Activity[] : [],
    received: id ? sql.prepare(`SELECT p.id,COUNT(*) count FROM posts p JOIN likes l ON l.post=p.id
      WHERE p.owner=? AND p.hidden=0 AND l.active=1 GROUP BY p.id ORDER BY count DESC,p.id`).all(id) as Snapshot["received"] : [],
    notifications:[...appearances.map(item => ({ ...item, body:"The internet thinks you’re funny. Your joke just entered The Pulse." })), ...replyNotifications]
      .sort((a,b)=>b.created-a.created),
  };
}

export class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}
export function consumeLocalQuota(scope: string, limit: number, now = Date.now()) {
  const sql = db();
  const minute = Math.floor(now/60000);
  sql.prepare("DELETE FROM local_quotas WHERE minute<?").run(minute-2);
  const result = sql.prepare(`INSERT INTO local_quotas VALUES (?,?,1)
    ON CONFLICT(scope) DO UPDATE SET minute=excluded.minute,
      count=CASE WHEN local_quotas.minute=excluded.minute THEN local_quotas.count+1 ELSE 1 END
    WHERE local_quotas.minute<>excluded.minute OR local_quotas.count<?
    RETURNING count`).get(scope,minute,limit);
  if (!result) throw new RequestError("Too many requests. Try again in a minute.",429);
}

function content(value: unknown, max: number) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) throw new RequestError(`Enter 1–${max} characters.`);
  return value.trim();
}
const fingerprint = (body: string) => body.toLowerCase().replace(/[\s\p{P}]+/gu,"") || body;

// Mirrors nobio_private.reject_duplicate.
function rejectDuplicate(owner: string, body: string, post: string | null, now: number) {
  const print = fingerprint(body);
  const substantial = [...body].length>=12;
  const since = (table: "posts" | "comments", time: number) => db().prepare(`SELECT * FROM ${table} WHERE created>?`).all(now-time)
    .filter(row => row.body && fingerprint(String(row.body)) === print);
  if (post === null) {
    const copies = since("posts",30*day);
    const recent = copies.filter(row => Number(row.created)>now-day);
    if (recent.some(row => row.owner === owner)) throw new RequestError("You already posted this joke.",409);
    if (substantial && (recent.length>=2 || copies.some(row => row.hidden === 1))) {
      throw new RequestError("This joke is already making the rounds. Try a fresh one.",409);
    }
  } else {
    const copies = since("comments",day);
    if (copies.some(row => row.owner === owner && row.post === post) ||
        substantial && copies.filter(row => Number(row.created)>now-3600000).length>=4) {
      throw new RequestError("This reply has already been posted.",409);
    }
  }
}

export function mutate(owner: string, input: Record<string, unknown>, token?: string) {
  const sql = db();
  const now = Date.now();
  sql.exec("BEGIN IMMEDIATE");
  try {
    if (token && viewer(token) !== owner) throw new RequestError("Guest session required.",401);
    if (input.action === "country-privacy") {
      if (input.enabled !== false || (input.field !== "disclose" && input.field !== "aggregate")) {
        throw new RequestError("Country detection is unavailable in local development.");
      }
      if (input.field === "disclose") {
        sql.prepare("UPDATE posts SET country=NULL WHERE owner=? AND country IS NOT NULL").run(owner);
        sql.prepare("UPDATE comments SET country=NULL WHERE owner=? AND country IS NOT NULL").run(owner);
      } else sql.prepare("UPDATE presence SET country=NULL WHERE owner=?").run(owner);
    } else if (input.action === "post") {
      const today = dailyChallenge(now).id;
      const challenge = input.challenge ?? input.question ?? null;
      const legacyPrompt = input.challenge == null && challenge === today.slice(challengePrefix.length);
      if (challenge !== null && challenge !== today && !legacyPrompt) throw new RequestError("Today’s comedy challenge has changed.", 409);
      const recent = sql.prepare("SELECT COUNT(*) n FROM posts WHERE owner=? AND created>?").get(owner, now - 60000);
      if (Number(recent?.n) >= 5) throw new RequestError("Please wait before posting again.", 429);
      if (input.country != null && !isCountry(input.country)) throw new RequestError("Invalid country.");
      if (input.language != null && !isLanguage(input.language)) throw new RequestError("Invalid language.");
      const body = content(input.body,500);
      rejectDuplicate(owner,body,null,now);
      sql.prepare("INSERT INTO posts(id,owner,body,created,question,country,language) VALUES (?,?,?,?,?,?,?)")
        .run(randomUUID(),owner,body,now,typeof challenge === "string" ? challenge : null,
          isCountry(input.country) ? input.country : null, isLanguage(input.language) ? input.language : null);
    } else {
      if (typeof input.post !== "string") throw new RequestError("Post unavailable.",404);
      const post = sql.prepare("SELECT owner FROM posts WHERE id=? AND hidden=0").get(input.post);
      if (!post) throw new RequestError("Post unavailable.",404);
      switch (input.action) {
        case "reaction":
        case "laugh":
        case "like": {
          if (post.owner === owner) throw new RequestError("You can’t react to your own joke.");
          if (typeof input.active !== "boolean") throw new RequestError("Invalid reaction.");
          const kind = input.action === "reaction" ? input.kind : "laugh";
          if (!isReaction(kind)) throw new RequestError("Choose a reaction.");
          const before = new Set(Object.values(pulseAt(now)).flat().map(entry => entry.id));
          if (input.active) {
            sql.prepare(`INSERT INTO likes(post,owner,first,active,kind) VALUES (?,?,?,1,?)
              ON CONFLICT(post,owner) DO UPDATE SET active=1,kind=excluded.kind`).run(input.post,owner,now,kind);
          } else {
            sql.prepare("UPDATE likes SET active=0 WHERE post=? AND owner=?").run(input.post,owner);
          }
          const entry = sql.prepare("INSERT OR IGNORE INTO pulse_entries VALUES (?,?)");
          for (const id of new Set(Object.values(pulseAt(now)).flat().map(rank => rank.id))) {
            if (!before.has(id)) entry.run(id,now);
          }
          break;
        }
        case "edit":
        case "delete": {
          if (post.owner !== owner) throw new RequestError("Post unavailable.",404);
          if (input.action === "edit") {
            if (input.language != null && !isLanguage(input.language)) throw new RequestError("Invalid language.");
            sql.prepare("UPDATE posts SET body=?,language=?,edited=? WHERE id=? AND owner=?")
              .run(content(input.body,500),isLanguage(input.language) ? input.language : null,now,input.post,owner);
          } else {
            sql.prepare("UPDATE posts SET hidden=1,body='',country=NULL,language=NULL,question=NULL WHERE id=? AND owner=?").run(input.post,owner);
          }
          break;
        }
        case "bookmark":
          if (typeof input.active !== "boolean") throw new RequestError("Invalid bookmark.");
          if (input.active) sql.prepare("INSERT OR IGNORE INTO bookmarks VALUES (?,?)").run(input.post,owner);
          else sql.prepare("DELETE FROM bookmarks WHERE post=? AND owner=?").run(input.post,owner);
          break;
        case "comment": {
          const parent = typeof input.parent === "string" ? input.parent : null;
          const row = parent ? sql.prepare("SELECT depth FROM comments WHERE id=? AND post=?").get(parent,input.post) : null;
          if ((parent && !row) || Number(row?.depth ?? -1) >= 4) throw new RequestError("This reply is unavailable.");
          const recent = sql.prepare("SELECT COUNT(*) n FROM comments WHERE owner=? AND created>?").get(owner, now - 60000);
          if (Number(recent?.n) >= 10) throw new RequestError("Please wait before replying again.", 429);
          if (input.country != null && !isCountry(input.country)) throw new RequestError("Invalid country.");
          if (input.language != null && !isLanguage(input.language)) throw new RequestError("Invalid language.");
          const body = content(input.body,400);
          rejectDuplicate(owner,body,input.post,now);
          sql.prepare("INSERT INTO comments(id,post,owner,parent,body,created,depth,country,language) VALUES (?,?,?,?,?,?,?,?,?)")
            .run(randomUUID(),input.post,owner,parent,body,now,Number(row?.depth ?? -1)+1,isCountry(input.country) ? input.country : null,isLanguage(input.language) ? input.language : null);
          break;
        }
        case "delete-reply": {
          const removed = typeof input.comment === "string" && sql.prepare(`UPDATE comments SET body='',moderated_body=NULL,country=NULL,language=NULL
            WHERE id=? AND post=? AND owner=? AND body<>''`).run(input.comment,input.post,owner).changes;
          if (!removed) throw new RequestError("Reply unavailable.",404);
          break;
        }
        case "remove-reply-country": {
          if (typeof input.comment !== "string") throw new RequestError("Reply unavailable.",404);
          const updated = sql.prepare("UPDATE comments SET country=NULL WHERE id=? AND post=? AND owner=? AND body<>''")
            .run(input.comment,input.post,owner);
          if (!updated.changes) throw new RequestError("Reply unavailable.",404);
          break;
        }
        case "remove-country":
          if (post.owner !== owner) throw new RequestError("Post unavailable.", 404);
          sql.prepare("UPDATE posts SET country=NULL WHERE id=? AND owner=?").run(input.post,owner);
          break;
        case "report":
          if (!reportReasons.some(reason => reason === input.reason)) throw new RequestError("Choose a report reason.");
          if (typeof input.comment === "string") {
            if (!sql.prepare("SELECT 1 FROM comments WHERE id=? AND post=? AND body<>''").get(input.comment,input.post)) throw new RequestError("Reply unavailable.",404);
            sql.prepare("INSERT OR IGNORE INTO reply_reports VALUES (?,?,?,?,?,NULL)").run(input.comment,input.post,owner,String(input.reason),now);
          } else sql.prepare("INSERT OR IGNORE INTO reports VALUES (?,?,?,?,NULL)").run(input.post,owner,String(input.reason),now);
          break;
        default:
          throw new RequestError("Unknown action.");
      }
    }
    sql.exec("COMMIT");
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
}

export function heartbeat(owner: string, country: string | null, now = Date.now()) {
  if (country !== null && !isCountry(country)) throw new RequestError("Invalid country.");
  db().prepare(`INSERT INTO presence VALUES (?,NULL,?,?)
    ON CONFLICT(owner) DO UPDATE SET seen=excluded.seen,country=excluded.country
    WHERE presence.seen <= excluded.seen - 30000 OR presence.country IS NOT excluded.country`)
    .run(owner, now, country);
  db().prepare("INSERT OR IGNORE INTO presence_buckets VALUES (?,?)").run(Math.floor(now / presenceBucket) * presenceBucket, owner);
  db().prepare("DELETE FROM presence_buckets WHERE bucket < ?").run(now - day);
}

export function authenticatedHeartbeat(token: string | undefined, country: string | null) {
  const sql = db();
  sql.exec("BEGIN IMMEDIATE");
  try {
    const owner = viewer(token);
    if (!owner) throw new RequestError("Guest session required.",401);
    consumeLocalQuota("presence:"+owner, 12);
    heartbeat(owner,country);
    sql.exec("COMMIT");
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
}

export function worldActivity(now = Date.now()): WorldActivity {
  const sql = db();
  const asOf = Math.floor(now / presenceBucket) * presenceBucket;
  const current = asOf - 30 * 60 * 1000;
  const dayStart = asOf - day;
  // One row per guest, with no country inferred from IP, locale, or time zone.
  const active = Number(sql.prepare("SELECT COUNT(DISTINCT owner) AS n FROM presence_buckets WHERE bucket>=? AND bucket<?").get(current, asOf)?.n);
  const rows = sql.prepare(`WITH activity AS (
    SELECT p.country, COUNT(DISTINCT p.owner) AS active, 0 AS joins, 0 AS posts
    FROM presence_buckets b JOIN presence p USING(owner)
    WHERE p.country IS NOT NULL AND b.bucket>=? AND b.bucket<? GROUP BY p.country
    UNION ALL
    SELECT country, 0, COUNT(*), 0 FROM presence
    WHERE country IS NOT NULL AND joined>=? AND joined<? GROUP BY country
    UNION ALL
    SELECT country, 0, 0, COUNT(*) FROM posts
    WHERE hidden=0 AND country IS NOT NULL AND created>=? AND created<?
    GROUP BY country HAVING COUNT(DISTINCT owner)>=?
  )
  SELECT country,SUM(active) AS active,SUM(joins) AS joins,SUM(posts) AS posts
  FROM activity GROUP BY country`).all(current, asOf, dayStart, asOf, dayStart, asOf, presenceThreshold);
  const regions = rows.filter(row => [row.active,row.joins,row.posts].some(n => Number(n) >= presenceThreshold))
    .map(row => ({ country: String(row.country), active: publishedCount(Number(row.active)),
      joins: publishedCount(Number(row.joins)), posts: publishedCount(Number(row.posts)) }))
    .sort((a,b) => (b.active ?? 0) - (a.active ?? 0) || (b.posts ?? 0) - (a.posts ?? 0) ||
      (b.joins ?? 0) - (a.joins ?? 0) || a.country.localeCompare(b.country));
  const jokeTotals = sql.prepare(`SELECT COUNT(*) n, COUNT(DISTINCT owner) contributors
    FROM posts WHERE hidden=0 AND created>=? AND created<?`).get(dayStart,asOf);
  const laughTotals = sql.prepare(`SELECT COUNT(*) n, COUNT(DISTINCT l.owner) contributors
    FROM likes l JOIN posts p ON p.id=l.post WHERE p.hidden=0 AND l.active=1 AND l.kind IN (${eligibleReactionSql})
    AND l.first>=? AND l.first<?`).get(dayStart,asOf);
  const aggregate = (total: typeof jokeTotals) => Number(total?.contributors) >= presenceThreshold ? publishedCount(Number(total?.n)) : null;
  return { asOf, active: publishedCount(active), activeCountries: regions.filter(row => row.active && row.active >= presenceThreshold).length,
    jokes:aggregate(jokeTotals),laughs:aggregate(laughTotals),regions };
}

export function publicText(kind: "post" | "comment", id: string) {
  if (kind === "post") {
    return db().prepare("SELECT body,language,country FROM posts WHERE id=? AND hidden=0").get(id);
  }
  return db().prepare(`SELECT c.body,c.language FROM comments c
    JOIN posts p ON c.post=p.id WHERE c.id=? AND p.hidden=0 AND c.body<>''`).get(id);
}

export function issueRecovery(owner: string) {
  const code = randomBytes(32).toString("hex");
  db().prepare(`INSERT INTO recovery VALUES (?,?,?)
    ON CONFLICT(owner) DO UPDATE SET code=excluded.code,expires=excluded.expires`).run(owner,digest(code),Date.now()+365*day);
  return code;
}

function rotateGuest(owner: string, now: number) {
  const sql = db();
  const token = randomBytes(32).toString("hex");
  sql.prepare("UPDATE sessions SET expires=0 WHERE id=?").run(owner);
  sql.prepare("DELETE FROM guest_tokens WHERE owner=?").run(owner);
  sql.prepare("DELETE FROM recovery_email_tokens WHERE owner=?").run(owner);
  sql.prepare("INSERT INTO guest_tokens VALUES (?,?,?)").run(digest(token),owner,now+guestLifetime);
  return token;
}

export function restoreGuest(code: unknown) {
  if (typeof code !== "string" || !/^[a-f0-9]{64}$/.test(code.trim())) throw new RequestError("Invalid or expired recovery code.",400);
  const sql = db();
  const now = Date.now();
  sql.exec("BEGIN IMMEDIATE");
  try {
    const row = sql.prepare("DELETE FROM recovery WHERE code=? AND expires>? RETURNING owner").get(digest(code.trim()),now);
    if (typeof row?.owner !== "string") throw new RequestError("Invalid or expired recovery code.",400);
    const token = rotateGuest(row.owner,now);
    sql.exec("COMMIT");
    return token;
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
}

export function normalizeRecoveryEmail(value: unknown) {
  if (typeof value !== "string") throw new RequestError("Enter a valid email address.");
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError("Enter a valid email address.");
  return email;
}

function emailDigest(email: string) {
  const key = process.env.NOBIO_RECOVERY_EMAIL_SECRET;
  if (!key || Buffer.byteLength(key)<32) throw new RequestError("Email recovery is unavailable.",503);
  return createHmac("sha256",key).update(email).digest("hex");
}

export function recoveryStatus(owner: string | null) {
  if (!owner) return { key:false, email:false };
  const sql=db();
  return {
    key:!!sql.prepare("SELECT 1 FROM recovery WHERE owner=? AND expires>?").get(owner,Date.now()),
    email:!!sql.prepare("SELECT 1 FROM recovery_email WHERE owner=?").get(owner),
  };
}

export function createEmailLink(owner: string | null, email: string, purpose: "verify" | "restore") {
  const sql=db();
  const address=emailDigest(email);
  consumeLocalQuota("recovery-email:"+address,2);
  if (purpose === "restore") {
    const row=sql.prepare("SELECT owner FROM recovery_email WHERE email_digest=?").get(address);
    if (typeof row?.owner !== "string") return null;
    owner=row.owner;
  }
  if (!owner) throw new RequestError("Guest session required.",401);
  if (purpose === "verify") consumeLocalQuota("recovery-email-owner:"+owner,3);
  const value=randomBytes(32).toString("hex");
  sql.prepare("DELETE FROM recovery_email_tokens WHERE expires<=?").run(Date.now());
  sql.prepare(`INSERT INTO recovery_email_tokens VALUES (?,?,?,?,?)
    ON CONFLICT(owner,purpose) DO UPDATE SET token=excluded.token,email_digest=excluded.email_digest,expires=excluded.expires`)
    .run(digest(value),owner,address,purpose,Date.now()+15*60000);
  return value;
}

export function revokeEmailLink(value: string) {
  db().prepare("DELETE FROM recovery_email_tokens WHERE token=?").run(digest(value));
}

export function redeemEmailLink(value: unknown, purpose: unknown, viewerId: string | null) {
  const invalid = () => new RequestError("Invalid or expired email link.",400);
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value) || (purpose !== "verify" && purpose !== "restore")) throw invalid();
  const sql=db();
  const now=Date.now();
  sql.exec("BEGIN IMMEDIATE");
  try {
    const link=sql.prepare("SELECT owner,email_digest FROM recovery_email_tokens WHERE token=? AND purpose=? AND expires>?")
      .get(digest(value),purpose,now);
    if (typeof link?.owner !== "string" || typeof link.email_digest !== "string") throw invalid();
    let token: string | null=null;
    if (purpose === "verify") {
      if (viewerId !== link.owner) throw new RequestError("Open this verification link in the browser that requested it.",403);
      if (sql.prepare("SELECT 1 FROM recovery_email WHERE email_digest=? AND owner<>?").get(link.email_digest,link.owner)) {
        throw new RequestError("This email cannot be used for this guest.",409);
      }
      sql.prepare(`INSERT INTO recovery_email VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET email_digest=excluded.email_digest`)
        .run(link.owner,link.email_digest);
      sql.prepare("DELETE FROM recovery_email_tokens WHERE owner=?").run(link.owner);
    } else {
      if (viewerId) throw new RequestError("Restore from a browser without an active guest session.",409);
      if (!sql.prepare("SELECT 1 FROM recovery_email WHERE owner=? AND email_digest=?").get(link.owner,link.email_digest)) throw invalid();
      token=rotateGuest(link.owner,now);
    }
    sql.exec("COMMIT");
    return token;
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
}

export function removeRecoveryEmail(owner: string) {
  const sql=db();
  sql.exec("BEGIN IMMEDIATE");
  try {
    sql.prepare("DELETE FROM recovery_email_tokens WHERE owner=?").run(owner);
    sql.prepare("DELETE FROM recovery_email WHERE owner=?").run(owner);
    sql.exec("COMMIT");
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
}

export function exportGuest(owner: string) {
  const sql=db();
  const privateActivity=snapshot(owner);
  return {
    posts: sql.prepare("SELECT id,body,created,edited,question AS challenge,language,country,hidden FROM posts WHERE owner=? AND body<>''").all(owner),
    replies: sql.prepare("SELECT id,post,parent,body,created,country FROM comments WHERE owner=? AND body<>''").all(owner),
    reactions: sql.prepare("SELECT post,kind,first,active FROM likes WHERE owner=?").all(owner),
    bookmarks: sql.prepare("SELECT post FROM bookmarks WHERE owner=?").all(owner),
    appearances: privateActivity.appearances,
    notifications: privateActivity.notifications,
    received: privateActivity.received,
  };
}

export function deleteGuest(owner: string) {
  const sql=db();
  sql.exec("BEGIN IMMEDIATE");
  try {
    sql.prepare("UPDATE posts SET body='',hidden=1,question=NULL,country=NULL,language=NULL WHERE owner=?").run(owner);
    sql.prepare("UPDATE comments SET body='',moderated_body=NULL,country=NULL,language=NULL WHERE owner=?").run(owner);
    for (const table of ["likes","bookmarks","reports","reply_reports","presence_buckets","presence","recovery","recovery_email","recovery_email_tokens","guest_tokens"]) {
      sql.prepare("DELETE FROM "+table+" WHERE owner=?").run(owner);
    }
    sql.prepare("DELETE FROM pulse_entries WHERE post IN (SELECT id FROM posts WHERE owner=?)").run(owner);
    sql.prepare("UPDATE sessions SET expires=0 WHERE id=?").run(owner);
    sql.exec("COMMIT");
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
}
