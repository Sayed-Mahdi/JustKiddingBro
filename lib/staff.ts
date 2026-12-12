import { createHash, createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { reportReasons } from "./brand";
import { db, RequestError, sql, type Statement } from "./database";
import { activeRestriction, screeningDays } from "./moderation";
import { dangers } from "./screening";
import { consumeQuota, keyedDigest, refreshEverything } from "./store";

// Staff sign in with a long key and an authenticator code, both Worker secrets. Guests can never become staff.
const lifetime = 8*3600;
const same = (left: string, right: string) => {
  const hash = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(hash(left),hash(right));
};
const configured = () => /^[a-f0-9]{64}$/.test(process.env.STAFF_KEY ?? "") && /^[A-Z2-7]{32,}$/.test(process.env.STAFF_TOTP_SECRET ?? "");

function codeAt(step: number) {
  const bits = [...process.env.STAFF_TOTP_SECRET!].map(letter => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5,"0")).join("");
  const key = Buffer.from(Array.from({ length:Math.floor(bits.length/8) },(_,index) => parseInt(bits.slice(index*8,index*8+8),2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1",key).update(counter).digest();
  const offset = hash[hash.length-1]&15;
  return String((hash.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,"0");
}

const seal = (expires: number) => expires+"."+keyedDigest("staff:"+process.env.STAFF_KEY,String(expires));
export function staffVerified(cookie: string | undefined) {
  if (!configured() || !cookie) return false;
  const expires = Number(cookie.split(".")[0]);
  return Number.isSafeInteger(expires) && expires>Date.now() && same(cookie,seal(expires));
}

export async function staffSignIn(key: unknown, code: unknown, visitor: string) {
  const denied = () => new RequestError("That key and code did not work.",403);
  if (!configured()) throw new RequestError("Staff access required.",404);
  // Counted per visitor, so a stranger guessing cannot lock the moderator out.
  await consumeQuota("staff-sign-in:"+visitor,10,600);
  if (typeof key !== "string" || typeof code !== "string" || !same(key.trim(),process.env.STAFF_KEY!)) throw denied();
  const now = Math.floor(Date.now()/30000);
  const step = [now,now-1,now+1].find(candidate => same(code.trim(),codeAt(candidate)));
  if (step === undefined) throw denied();
  // Each code works once.
  const unused = await sql("INSERT INTO quotas(scope,expires,count) VALUES (?,?,1) ON CONFLICT(scope) DO NOTHING RETURNING scope","staff-code:"+step,(step+3)*30000).first();
  if (!unused) throw denied();
  return { value:seal(Date.now()+lifetime*1000),seconds:lifetime };
}

/* The review queue. Guests appear under a short code that means nothing outside this page. */

type Kind = "post" | "comment";
type Key = { kind: Kind; id: string };
type Loaded = { kind: Kind; id: string; post: string; body: string; hidden: number; created: number; edited: number | null; challenge: number; country: string | null; owner: string };
type Event = { id: number; kind: string; item: string; decision: string; note: string; rule: string | null; auto: number; created: number };
const day = 24*60*60*1000;
const guestCode = (owner: string) => keyedDigest("staff-guest",owner).slice(0,8);
const list = (values: Iterable<string>) => JSON.stringify([...new Set(values)]);
const listed = "IN (SELECT value FROM json_each(?))";
const all = async <T,>(...statements: Statement[]) => (await db().batch(statements)).map(result => result.results) as T[];

const postItem = "SELECT 'post' kind,id,id post,body,hidden AND body<>'' hidden,created,edited,question IS NOT NULL challenge,country,owner FROM posts";
const replyItem = "SELECT 'comment' kind,id,post,COALESCE(moderated_body,body) body,moderated_body IS NOT NULL hidden,created,NULL edited,0 challenge,country,owner FROM comments";

async function describe(rows: Loaded[]) {
  if (!rows.length) return [];
  const now = Date.now(), items = list(rows.map(row => row.id)), owners = list(rows.map(row => row.owner));
  const [events,counts,restricted] = await all<unknown[]>(
    sql(`SELECT id,kind,item,decision,note,rule,auto,created FROM moderation_events WHERE item ${listed} AND kind<>'guest' ORDER BY id DESC`,items),
    sql(`SELECT s.value owner,(SELECT COUNT(*) FROM posts WHERE owner=s.value AND hidden=0) jokes,(SELECT COUNT(*) FROM comments WHERE owner=s.value AND body<>'') replies,
        (SELECT COUNT(*) FROM posts p WHERE owner=s.value AND hidden=1 AND ${removed("post","p.id")})+(SELECT COUNT(*) FROM comments c WHERE owner=s.value AND body='' AND ${removed("comment","c.id")}) removed
      FROM json_each(?) s`,owners),
    sql(`SELECT id,owner,until FROM restrictions WHERE owner ${listed} AND ${activeRestriction}`,owners,now),
  ) as [Event[],{ owner: string; jokes: number; replies: number; removed: number }[],{ id: string; owner: string; until: number | null }[]];
  return rows.map(({ owner,...row }) => {
    const { jokes,replies,removed } = counts.find(count => count.owner === owner)!;
    const restriction = restricted.find(entry => entry.owner === owner);
    const history = events.filter(event => event.item === row.id && event.kind === row.kind);
    return { ...row,hidden:!!row.hidden,challenge:!!row.challenge,history:history.map(({ id,decision,note,rule,auto,created }) => ({ id,decision,note,rule,auto:!!auto,created })),
      // The newest decision is an automatic hold that nobody has confirmed.
      held:!!row.hidden && !!history[0]?.auto,
      author:{ code:guestCode(owner),jokes,replies,removed,restriction:restriction ? { id:restriction.id,until:restriction.until } : null } };
  });
}
async function load(keys: Key[]) {
  const ids = (kind: Kind) => list(keys.filter(key => key.kind === kind).map(key => key.id));
  const [posts,replies] = await all<Loaded[]>(sql(`${postItem} WHERE id ${listed}`,ids("post")),sql(`${replyItem} WHERE id ${listed}`,ids("comment")));
  return new Map((await describe([...posts,...replies])).map(item => [item.kind+":"+item.id,item]));
}

// Danger first, then the number of people who reported it. A lone guess from the model about petty crime comes last.
function urgency({ reports,reasons,signals }: { reports: number; reasons: string[]; signals: string[] }) {
  const names = [...reasons,...signals.map(signal => signal.slice(signal.indexOf(":")+1))];
  return (dangers.some(danger => names.includes(danger)) ? 1000 : names.includes("Hate speech") ? 500 : 0)+reports*10+(names.every(name => name === "Possible crime") ? 0 : 5);
}

// Everything with text, newest first. The country is the label its author chose to publish, and nothing else is known.
async function browse(params: URLSearchParams) {
  const country = params.get("country") ?? "", status = params.get("status") ?? "", kind = params.get("kind") ?? "", before = Number(params.get("before"));
  const until = Number.isSafeInteger(before) && before>0 ? before : Number.MAX_SAFE_INTEGER;
  const where = `WHERE body<>'' AND created<?1 AND (?2='' OR ?2='none' AND country IS NULL OR country=?2) AND (?3='' OR hidden=(?3='hidden')) AND (?4='' OR kind=?4)`;
  const [rows,countries] = await all<unknown[]>(
    sql(`SELECT * FROM (SELECT * FROM (${postItem}) UNION ALL SELECT * FROM (${replyItem})) ${where} ORDER BY created DESC,id LIMIT 26`,until,country,status,kind),
    sql("SELECT DISTINCT country FROM (SELECT country FROM posts WHERE body<>'' UNION ALL SELECT country FROM comments WHERE body<>'' OR moderated_body IS NOT NULL) WHERE country IS NOT NULL ORDER BY country"),
  ) as [Loaded[],{ country: string }[]];
  return { items:await describe(rows.slice(0,25)),more:rows.length>25,countries:countries.map(row => row.country) };
}

export async function staffQueue(params: URLSearchParams) {
  const now = Date.now();
  const find = params.get("find")?.trim();
  if (find) {
    const id = find.match(/[\w-]{1,64}$/)?.[0] ?? "";
    const [posts,replies] = await all<Loaded[]>(sql(`${postItem} WHERE id=?1 OR id=(SELECT post FROM comments WHERE id=?1)`,id),
      sql(`${replyItem} WHERE post=?1 OR post=(SELECT post FROM comments WHERE id=?1) ORDER BY created LIMIT 200`,id));
    return { found:await describe([...posts,...replies]) };
  }
  if (params.has("browse")) return browse(params);
  const before = Number(params.get("before") ?? 0);
  const history = sql(`SELECT id,kind,item,decision,note,rule,auto,created FROM moderation_events WHERE ?1=0 OR id<?1 ORDER BY id DESC LIMIT 31`,Number.isSafeInteger(before) ? before : 0);
  const page = (rows: Event[]) => ({ history:rows.slice(0,30).map(row => ({ ...row,auto:!!row.auto })),older:rows.length>30 });
  if (before) return page((await all<Event[]>(history))[0]);

  const days = screeningDays(now);
  const [open,appeals,restrictions,evidence,usage,events] = await all<unknown[]>(
    sql(`SELECT kind,id,SUM(reports) reports,MIN(since) since,MAX(reasons) reasons,MAX(signals) signals FROM (
        SELECT 'post' kind,r.post id,COUNT(*) reports,MIN(r.created) since,json_group_array(DISTINCT r.reason) reasons,NULL signals FROM reports r JOIN posts p ON p.id=r.post
          WHERE r.resolved IS NULL AND p.body<>'' GROUP BY r.post
        UNION ALL SELECT 'comment',r.comment,COUNT(*),MIN(r.created),json_group_array(DISTINCT r.reason),NULL FROM reply_reports r JOIN comments c ON c.id=r.comment
          WHERE r.resolved IS NULL AND c.body<>'' GROUP BY r.comment
        UNION ALL SELECT f.kind,f.item,0,f.created,NULL,f.signals FROM flags f LEFT JOIN posts p ON f.kind='post' AND p.id=f.item LEFT JOIN comments c ON f.kind='comment' AND c.id=f.item
          WHERE f.resolved IS NULL AND COALESCE(p.body,c.moderated_body,c.body,'')<>'' 
      ) GROUP BY kind,id ORDER BY since LIMIT 500`),
    sql("SELECT kind,item,message,created,owner FROM appeals WHERE resolved IS NULL ORDER BY created LIMIT 50"),
    sql(`SELECT id,owner,rule,created,until FROM restrictions WHERE ${activeRestriction} ORDER BY created DESC LIMIT 100`,now),
    sql("SELECT id,kind,item,body,posted,owner,country,note,created,expires FROM evidence ORDER BY created DESC LIMIT 50"),
    sql("SELECT period,chars FROM translation_usage WHERE period IN (?,?)",days.checked,days.missed),
    history,
  ) as [{ kind: Kind; id: string; reports: number; since: number; reasons: string | null; signals: string | null }[],{ kind: Kind | "guest"; item: string; message: string; created: number; owner: string }[],
    { id: string; owner: string; rule: string; created: number; until: number | null }[],Record<string,string | number | null>[],{ period: string; chars: number }[],Event[]];
  const ranked = open.map(row => ({ ...row,reasons:JSON.parse(row.reasons ?? "[]") as string[],signals:JSON.parse(row.signals ?? "[]") as string[] }))
    .sort((a,b) => urgency(b)-urgency(a) || a.since-b.since);
  const shown = ranked.slice(0,50);
  const items = await load([...shown,...appeals.flatMap(({ kind,item }) => kind === "guest" ? [] : [{ kind,id:item }])]);
  const count = (period: string) => usage.find(row => row.period === period)?.chars ?? 0;
  return {
    total:ranked.length,
    open:shown.flatMap(row => { const item = items.get(row.kind+":"+row.id); return item ? [{ ...item,reports:row.reports,reasons:row.reasons,signals:row.signals,since:row.since }] : []; }),
    appeals:appeals.map(({ kind,item,message,created,owner }) => ({ kind,id:item,message,created,code:guestCode(owner),content:kind === "guest" ? null : items.get(kind+":"+item) ?? null })),
    restrictions:restrictions.map(({ owner,...row }) => ({ ...row,code:guestCode(owner) })),
    evidence:evidence.map(({ owner,...row }) => ({ ...row,code:guestCode(String(owner)) })),
    screening:{ checked:count(days.checked),missed:count(days.missed) },
    ...page(events),
  };
}

/* Decisions. The history entry is written only when the decision applies, in the same transaction as the change. */

const contentEvents = "('hide','confirm','restore','erase','uphold')";
// Counts content a person removed and has not restored.
const removed = (kind: Kind, item: string) => `(SELECT decision FROM moderation_events WHERE item=${item} AND kind='${kind}' AND decision IN ${contentEvents} ORDER BY id DESC LIMIT 1)<>'restore'
  AND EXISTS(SELECT 1 FROM moderation_events WHERE item=${item} AND kind='${kind}' AND decision IN ('hide','confirm','erase','uphold') AND auto=0)`;

const tables = {
  post:{ name:"posts",visible:"hidden=0 AND body<>''",hidden:"hidden=1 AND body<>''",hide:"hidden=1",restore:"hidden=0",
    erase:"body='',country=NULL,language=NULL,question=NULL,fingerprint=NULL",reports:"reports",target:"post" },
  comment:{ name:"comments",visible:"body<>''",hidden:"moderated_body IS NOT NULL",hide:"moderated_body=body,body=''",restore:"body=moderated_body,moderated_body=NULL",
    erase:"moderated_body=NULL,country=NULL,language=NULL,fingerprint=NULL",reports:"reply_reports",target:"comment" },
} as const;

const strikes = 3;
const isRule = (value: unknown): value is string => reportReasons.some(reason => reason === value);

function restrict(owner: string, rule: string, note: string, days: number, auto: boolean, now: number) {
  const id = randomUUID();
  return db().batch([
    sql(`INSERT INTO restrictions(id,owner,rule,created,until) SELECT ?1,?2,?3,?4,?5 WHERE NOT EXISTS(SELECT 1 FROM restrictions WHERE owner=?2 AND lifted IS NULL AND (until IS NULL OR until>?4)) RETURNING id`,
      id,owner,rule,now,days ? now+days*day : null),
    sql(`INSERT INTO moderation_events(kind,item,decision,note,created,rule,auto) SELECT 'guest',?1,'restrict',?2,?3,?4,?5 WHERE EXISTS(SELECT 1 FROM restrictions WHERE id=?1)`,id,note,now,rule,auto ? 1 : 0),
  ]);
}

export async function staffDecision(input: Record<string,unknown>) {
  const { id } = input;
  const kind = String(input.kind), decision = String(input.decision), now = Date.now();
  const note = typeof input.note === "string" ? input.note.trim() : "";
  const gone = () => new RequestError("That has already changed. Refresh and look again.",409);
  if (!note || note.length>500) throw new RequestError("Add a short reason.");
  if (typeof id !== "string") throw gone();

  if (kind === "guest") {
    const lift = decision === "lift";
    if (!lift && decision !== "uphold") throw gone();
    const [saved] = await db().batch([
      sql(`INSERT INTO moderation_events(kind,item,decision,note,created) SELECT 'guest',?1,?2,?3,?4 WHERE EXISTS(SELECT 1 FROM restrictions WHERE id=?1 AND lifted IS NULL)
        ${lift ? "" : "AND EXISTS(SELECT 1 FROM appeals WHERE item=?1 AND kind='guest' AND resolved IS NULL)"} RETURNING id`,id,decision,note,now),
      ...(lift ? [sql("UPDATE restrictions SET lifted=? WHERE id=? AND lifted IS NULL",now,id)] : []),
      sql("UPDATE appeals SET resolved=?,outcome=? WHERE item=? AND kind='guest' AND resolved IS NULL",now,lift ? "accepted" : "upheld",id),
    ]);
    if (!saved.results.length) throw gone();
    return { ok:true };
  }

  if (kind !== "post" && kind !== "comment") throw gone();
  const table = tables[kind];
  const owner = (await sql(`SELECT owner FROM ${table.name} WHERE id=?`,id).first<{ owner: string }>())?.owner;
  if (!owner) throw gone();
  if (decision === "restrict") {
    const days = Number(input.days);
    if (![0,1,7,30].includes(days) || !isRule(input.rule)) throw new RequestError("Choose a rule and a length.");
    const [saved] = await restrict(owner,input.rule,note,days,false,now);
    if (!saved.results.length) throw new RequestError("This guest is already restricted. Lift that first.",409);
    return { ok:true };
  }
  if (decision === "preserve") {
    await db().batch([
      sql(`INSERT INTO evidence(id,kind,item,body,posted,owner,country,note,created,expires) SELECT ?1,?2,id,${kind === "post" ? "body" : "COALESCE(moderated_body,body)"},created,owner,country,?3,?4,?5 FROM ${table.name} WHERE id=?6`,
        randomUUID(),kind,note,now,now+365*day,id),
      sql("INSERT INTO moderation_events(kind,item,decision,note,created) VALUES (?,?,'preserve',?,?)",kind,id,note,now),
    ]);
    return { ok:true };
  }
  const appealed = `EXISTS(SELECT 1 FROM appeals WHERE item=?2 AND kind=?1 AND resolved IS NULL)`;
  const allowed = ({ hide:table.visible,keep:table.visible,confirm:table.hidden,restore:table.hidden,erase:table.hidden+" AND NOT "+appealed,uphold:table.hidden+" AND "+appealed } as Record<string,string | undefined>)[decision];
  if (!allowed) throw gone();
  if (decision === "hide" && !isRule(input.rule)) throw new RequestError("Choose the rule it breaks.");
  const change = decision === "hide" || decision === "restore" || decision === "erase" ? table[decision] : null;
  const outcome = decision === "restore" ? "accepted" : decision === "uphold" ? "upheld" : null;
  // Every later step looks for the entry written by the first, so a decision that no longer applies changes nothing.
  const decided = "EXISTS(SELECT 1 FROM moderation_events WHERE item=? AND kind=? AND decision=? AND created=?)";
  const mark = [id,kind,decision,now] as const;
  const [saved] = await db().batch([
    sql(`INSERT INTO moderation_events(kind,item,decision,note,created,rule) SELECT ?1,?2,?3,?4,?5,
        ${decision === "keep" || decision === "restore" ? "NULL" : "COALESCE(?6,(SELECT rule FROM moderation_events WHERE item=?2 AND kind=?1 AND decision='hide' ORDER BY id DESC LIMIT 1))"}
      WHERE EXISTS(SELECT 1 FROM ${table.name} WHERE id=?2 AND ${allowed}) RETURNING id`,kind,id,decision,note,now,...(decision === "keep" || decision === "restore" ? [] : [isRule(input.rule) ? input.rule : null])),
    ...(change ? [sql(`UPDATE ${table.name} SET ${change} WHERE id=? AND ${decided}`,id,...mark)] : []),
    sql(`UPDATE ${table.reports} SET resolved=? WHERE ${table.target}=? AND resolved IS NULL AND ${decided}`,now,id,...mark),
    sql(`UPDATE flags SET resolved=? WHERE kind=? AND item=? AND resolved IS NULL AND ${decided}`,now,kind,id,...mark),
    ...(outcome ? [sql(`UPDATE appeals SET resolved=?,outcome=? WHERE item=? AND kind=? AND resolved IS NULL AND ${decided}`,now,outcome,id,kind,...mark)] : []),
    refreshEverything(),
  ]);
  if (!saved.results.length) throw decision === "erase" ? new RequestError("Hide it and answer any appeal before erasing it.",409) : gone();
  if (decision !== "hide" && decision !== "confirm") return { ok:true };

  // Three removals by staff in 30 days pause the guest for a week. Off-topic jokes and automatic holds do not count.
  const recent = (removal: Kind, name: string) => `(SELECT COUNT(*) FROM ${name} i WHERE i.owner=?1 AND i.body${removal === "post" ? " IS NOT NULL AND i.hidden=1" : "=''"} AND ${removed(removal,"i.id")}
    AND EXISTS(SELECT 1 FROM moderation_events WHERE item=i.id AND kind='${removal}' AND decision IN ('hide','confirm') AND auto=0 AND created>?2 AND rule<>'Off topic'))`;
  const total = (await sql(`SELECT ${recent("post","posts")}+${recent("comment","comments")} n`,owner,now-30*day).first<{ n: number }>())?.n ?? 0;
  if (total<strikes) return { ok:true };
  const rule = (await sql("SELECT rule FROM moderation_events WHERE item=? AND kind=? ORDER BY id DESC LIMIT 1",id,kind).first<{ rule: string | null }>())?.rule ?? "Other";
  const [paused] = await restrict(owner,rule,`Automatic: ${total} removals in 30 days.`,7,true,now);
  return { ok:true,paused:paused.results.length>0 };
}
