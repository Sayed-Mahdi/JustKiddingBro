import { randomUUID } from "node:crypto";
import { db, RequestError, sql, type Statement } from "./database";
import { dangers, guardCost, guardModel, patterns, verdict } from "./screening";
import { workersAIBinding } from "./translation-provider";
import type { Decision } from "./model";

export type Kind = "post" | "comment";
const day = 24*60*60*1000;

// Runs with the insert or edit it belongs to. A clean edit clears an earlier flag that nobody has reviewed yet.
export function flagStatement(kind: Kind, id: string, body: string, now: number): Statement {
  const found = patterns(body).map(signal => "pattern:"+signal);
  return found.length ? sql(`INSERT INTO flags(kind,item,signals,created) SELECT ?1,?2,?3,?4 WHERE EXISTS(SELECT 1 FROM ${kind === "post" ? "posts" : "comments"} WHERE id=?2)
      ON CONFLICT(kind,item) DO UPDATE SET signals=excluded.signals,created=excluded.created,resolved=NULL`,kind,id,JSON.stringify(found),now)
    : sql("DELETE FROM flags WHERE kind=? AND item=? AND resolved IS NULL",kind,id);
}

const today = (now: number) => new Date(now).toISOString().slice(0,10);
export const screeningDays = (now = Date.now()) => ({ spent:"screen:"+today(now),checked:"screen-checked:"+today(now),missed:"screen-missed:"+today(now) });
const tally = (period: string) => sql("INSERT INTO translation_usage(period,chars) VALUES (?,1) ON CONFLICT(period) DO UPDATE SET chars=chars+1",period);

// Translation can use at most 8,400 of the 10,000 free neurons a day. This keeps the second opinion inside what is left.
const dailyNeurons = () => Math.max(0,Math.min(1500,Number(process.env.NOBIO_SCREENING_DAILY_NEURONS ?? 1500) || 0));

// A second opinion after the content is saved. It can only bring an item to staff, unless the wording check found the same danger.
export async function screen({ kind,id }: { kind: Kind; id: string }, now = Date.now()) {
  const ai = workersAIBinding();
  if (!ai) return;
  const table = kind === "post" ? "posts" : "comments";
  const row = await sql(`SELECT body FROM ${table} WHERE id=? AND body<>''`,id).first<{ body: string }>();
  if (!row) return;
  const days = screeningDays(now);
  const cost = guardCost(row.body);
  const allowed = await sql(`INSERT INTO translation_usage(period,chars) SELECT ?1,?2 WHERE ?2<=?3
    ON CONFLICT(period) DO UPDATE SET chars=chars+?2 WHERE chars+?2<=?3 RETURNING chars`,days.spent,cost,dailyNeurons()).first();
  let found: string[] | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (allowed) {
    try {
      const answer = await Promise.race([ai.run(guardModel,{ messages:[{ role:"user",content:row.body }],max_tokens:24,temperature:0 }),
        new Promise<never>((_,reject) => { timer = setTimeout(() => reject(null),10000); })]) as { response?: unknown };
      found = verdict(answer?.response);
    } catch { /* Counted below. The wording check and reports still apply. */ } finally { clearTimeout(timer); }
  }
  await tally(found ? days.checked : days.missed).run();
  if (!found?.length) return;
  const flag = await sql("SELECT signals,resolved FROM flags WHERE kind=? AND item=?",kind,id).first<{ signals: string; resolved: number | null }>();
  if (flag?.resolved) return;
  const before = flag ? JSON.parse(flag.signals) as string[] : [];
  const rule = dangers.find(danger => found.includes(danger) && before.includes("pattern:"+danger));
  const current = `EXISTS(SELECT 1 FROM ${table} WHERE id=?2 AND body=?3${kind === "post" ? " AND hidden=0" : ""})`;
  await db().batch([
    sql(`INSERT INTO flags(kind,item,signals,created) SELECT ?1,?2,?4,?5 WHERE ${current}
      ON CONFLICT(kind,item) DO UPDATE SET signals=excluded.signals WHERE resolved IS NULL`,kind,id,row.body,JSON.stringify([...before,...found.map(signal => "ai:"+signal)]),now),
    ...(rule ? [
      sql(`INSERT INTO moderation_events(kind,item,decision,note,created,rule,auto) SELECT ?1,?2,'hide','Held automatically until staff review it.',?4,?5,1 WHERE ${current}`,kind,id,row.body,now,rule),
      sql(kind === "post" ? "UPDATE posts SET hidden=1 WHERE id=? AND body=? AND hidden=0" : "UPDATE comments SET moderated_body=body,body='' WHERE id=? AND body=?",id,row.body),
      sql("DELETE FROM page_cache"),
    ] : []),
  ]);
}

/* Guest restrictions */

export const activeRestriction = "lifted IS NULL AND (until IS NULL OR until>?)";
export async function mayPublish(owner: string, now: number) {
  if (await sql(`SELECT 1 hit FROM restrictions WHERE owner=? AND ${activeRestriction} LIMIT 1`,owner,now).first()) {
    throw new RequestError("You can’t post, reply, edit or react for now. See Notifications in My Space.",403);
  }
}

/* What an author sees about decisions on their own content, and their appeal. */

const latest = (kind: Kind, item: string) => `(SELECT MAX(id) FROM moderation_events WHERE item=${item} AND kind='${kind}' AND decision IN ('hide','restore','erase'))`;
const answer = (kind: string, item: string, since: string) => `(SELECT COALESCE(outcome,'open') FROM appeals WHERE item=${item} AND kind='${kind}' AND created>=${since} ORDER BY created DESC LIMIT 1)`;
export const ownDecisions = (owner: string, now = Date.now()) => sql(`SELECT * FROM (
    SELECT 'post' kind,p.id,p.body,e.rule,e.created,NULL until,e.decision='hide' open,${answer("post","p.id","e.created")} appeal
      FROM posts p JOIN moderation_events e ON e.id=${latest("post","p.id")} WHERE p.owner=?1 AND p.hidden=1 AND e.decision<>'restore'
    UNION ALL SELECT 'comment',c.id,COALESCE(c.moderated_body,''),e.rule,e.created,NULL,e.decision='hide',${answer("comment","c.id","e.created")}
      FROM comments c JOIN moderation_events e ON e.id=${latest("comment","c.id")} WHERE c.owner=?1 AND c.body='' AND e.decision<>'restore'
    UNION ALL SELECT 'guest',r.id,'',r.rule,r.created,r.until,1,${answer("guest","r.id","r.created")}
      FROM restrictions r WHERE r.owner=?1 AND r.lifted IS NULL AND (r.until IS NULL OR r.until>?2)
    UNION ALL SELECT a.kind,a.item,'',NULL,a.resolved,NULL,0,'accepted' FROM appeals a WHERE a.owner=?1 AND a.outcome='accepted' AND a.resolved>?3
  ) ORDER BY created DESC LIMIT 50`,owner,now,now-30*day);
export const decisions = (rows: (Omit<Decision,"open"> & { open: number })[]): Decision[] => rows.map(row => ({ ...row,open:!!row.open && !row.appeal }));

export async function appeal(owner: string, input: Record<string,unknown>, now = Date.now()) {
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (!message || message.length>500) throw new RequestError("Enter 1–500 characters.");
  const standing = ({
    post:`SELECT e.created FROM posts p JOIN moderation_events e ON e.id=${latest("post","p.id")} WHERE p.id=?2 AND p.owner=?3 AND p.hidden=1 AND p.body<>'' AND e.decision='hide'`,
    comment:`SELECT e.created FROM comments c JOIN moderation_events e ON e.id=${latest("comment","c.id")} WHERE c.id=?2 AND c.owner=?3 AND c.moderated_body IS NOT NULL AND e.decision='hide'`,
    guest:"SELECT created FROM restrictions WHERE id=?2 AND owner=?3 AND lifted IS NULL AND (until IS NULL OR until>?5)",
  } as Record<string,string | undefined>)[String(input.kind)];
  const saved = standing && typeof input.item === "string" && await sql(`INSERT INTO appeals(id,kind,item,owner,message,created) SELECT ?6,?1,?2,?3,?4,?5 FROM (${standing}) d
    WHERE NOT EXISTS(SELECT 1 FROM appeals WHERE item=?2 AND kind=?1 AND created>=d.created) RETURNING id`,String(input.kind),input.item,owner,message,now,randomUUID()).first();
  if (!saved) throw new RequestError("This decision can’t be appealed.",409);
}
