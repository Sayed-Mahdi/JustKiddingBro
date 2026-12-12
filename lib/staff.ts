import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { db, RequestError, sql } from "./database";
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

export async function staffSignIn(key: unknown, code: unknown) {
  const denied = () => new RequestError("That key and code did not work.",403);
  if (!configured()) throw new RequestError("Staff access required.",404);
  await consumeQuota("staff-sign-in",10,600);
  if (typeof key !== "string" || typeof code !== "string" || !same(key.trim(),process.env.STAFF_KEY!)) throw denied();
  const now = Math.floor(Date.now()/30000);
  const step = [now,now-1,now+1].find(candidate => same(code.trim(),codeAt(candidate)));
  if (step === undefined) throw denied();
  // Each code works once.
  const unused = await sql("INSERT INTO quotas(scope,expires,count) VALUES (?,?,1) ON CONFLICT(scope) DO NOTHING RETURNING scope","staff-code:"+step,(step+3)*30000).first();
  if (!unused) throw denied();
  return { value:seal(Date.now()+lifetime*1000),seconds:lifetime };
}

type Item = { kind: string; id: string; post: string; body: string; hidden: number };
export async function staffQueue() {
  const [open,recent] = await db().batch([
    sql(`SELECT * FROM (
        SELECT 'post' kind,p.id,p.id post,p.body,p.hidden,COUNT(*) reports,json_group_array(DISTINCT r.reason) reasons,MIN(r.created) since
          FROM reports r JOIN posts p ON p.id=r.post WHERE r.resolved IS NULL AND p.body<>'' GROUP BY p.id
        UNION ALL SELECT 'comment',c.id,c.post,c.body,0,COUNT(*),json_group_array(DISTINCT r.reason),MIN(r.created)
          FROM reply_reports r JOIN comments c ON c.id=r.comment WHERE r.resolved IS NULL AND c.body<>'' GROUP BY c.id)
      ORDER BY reasons LIKE '%Threats%' OR reasons LIKE '%Personal information%' DESC,reports DESC,since LIMIT 50`),
    sql(`SELECT e.kind,e.item id,e.note,e.created decided,e.decision='hide' decided_hide,COALESCE(c.post,p.id) post,
        COALESCE(NULLIF(COALESCE(c.body,p.body),''),c.moderated_body,'') body,
        CASE WHEN e.kind='post' THEN p.hidden=1 AND p.body<>'' ELSE c.moderated_body IS NOT NULL END hidden
      FROM moderation_events e LEFT JOIN posts p ON e.kind='post' AND p.id=e.item LEFT JOIN comments c ON e.kind='comment' AND c.id=e.item
      ORDER BY e.id DESC LIMIT 20`),
  ]);
  return {
    open:(open.results as unknown as (Item & { reasons: string })[]).map(row => ({ ...row,hidden:!!row.hidden,reasons:JSON.parse(row.reasons) as string[] })),
    recent:(recent.results as unknown as (Item & { decided_hide: number })[]).map(row => ({ ...row,hidden:!!row.hidden,decided_hide:!!row.decided_hide })),
  };
}

const updates: Record<string,Record<string,string>> = {
  post:{ hide:"UPDATE posts SET hidden=1 WHERE id=? AND body<>'' RETURNING id",restore:"UPDATE posts SET hidden=0 WHERE id=? AND body<>'' RETURNING id",
    keep:"SELECT id FROM posts WHERE id=?" },
  comment:{ hide:"UPDATE comments SET moderated_body=body,body='' WHERE id=? AND body<>'' RETURNING id",
    restore:"UPDATE comments SET body=moderated_body,moderated_body=NULL WHERE id=? AND moderated_body IS NOT NULL RETURNING id",keep:"SELECT id FROM comments WHERE id=?" },
};
export async function staffDecision(input: Record<string,unknown>) {
  const { kind,id,decision } = input;
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!note || note.length>500) throw new RequestError("Add a short reason.");
  const update = updates[String(kind)]?.[String(decision)];
  if (typeof id !== "string" || !update) throw new RequestError("Content unavailable.",404);
  const now = Date.now();
  const [changed] = await db().batch([sql(update,id),refreshEverything()]);
  if (!changed.results.length) throw new RequestError("Content unavailable.",404);
  await db().batch([
    sql(kind === "post" ? "UPDATE reports SET resolved=? WHERE post=? AND resolved IS NULL" : "UPDATE reply_reports SET resolved=? WHERE comment=? AND resolved IS NULL",now,id),
    sql("INSERT INTO moderation_events(kind,item,decision,note,created) VALUES (?,?,?,?,?)",String(kind),id,String(decision),note,now),
  ]);
  return { ok:true };
}
