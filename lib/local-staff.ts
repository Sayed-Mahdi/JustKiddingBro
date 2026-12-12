import { db, RequestError } from "./local";

export const localStaffEnabled = () => process.env.NOBIO_LOCAL_STAFF === "1" && process.env.NODE_ENV === "development";

export function localQueue() {
  const open = db().prepare(`SELECT * FROM (
      SELECT 'post' kind,p.id,p.id post,p.body,p.hidden,COUNT(*) reports,json_group_array(DISTINCT r.reason) reasons,MIN(r.created) since
        FROM reports r JOIN posts p ON p.id=r.post WHERE r.resolved IS NULL AND p.body<>'' GROUP BY p.id
      UNION ALL
      SELECT 'comment',c.id,c.post,c.body,0,COUNT(*),json_group_array(DISTINCT r.reason),MIN(r.created)
        FROM reply_reports r JOIN comments c ON c.id=r.comment WHERE r.resolved IS NULL AND c.body<>'' GROUP BY c.id)
    ORDER BY reasons LIKE '%Threats%' OR reasons LIKE '%Personal information%' DESC,reports DESC,since LIMIT 50`).all();
  const recent = db().prepare(`SELECT e.kind,e.item id,e.note,e.created decided,e.decision='hide' decided_hide,COALESCE(c.post,p.id) post,
      COALESCE(NULLIF(COALESCE(c.body,p.body),''),c.moderated_body,'') body,
      CASE WHEN e.kind='post' THEN p.hidden=1 AND p.body<>'' ELSE c.moderated_body IS NOT NULL END hidden
    FROM moderation_events e LEFT JOIN posts p ON e.kind='post' AND p.id=e.item LEFT JOIN comments c ON e.kind='comment' AND c.id=e.item
    ORDER BY e.id DESC LIMIT 20`).all();
  return {
    open:open.map(row => ({ ...row,hidden:!!row.hidden,reasons:JSON.parse(String(row.reasons)) })),
    recent:recent.map(row => ({ ...row,hidden:!!row.hidden,decided_hide:!!row.decided_hide })),
  };
}

export function localDecision(input: Record<string,unknown>) {
  const { kind,id,decision } = input;
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!note || note.length>500) throw new RequestError("Add a short reason.");
  if (typeof id !== "string" || (kind !== "post" && kind !== "comment") || !["hide","restore","keep"].includes(String(decision))) {
    throw new RequestError("Content unavailable.",404);
  }
  const sql = db();
  const now = Date.now();
  sql.exec("BEGIN IMMEDIATE");
  try {
    const update = kind === "post"
      ? { hide:"UPDATE posts SET hidden=1 WHERE id=? AND body<>''",restore:"UPDATE posts SET hidden=0 WHERE id=? AND body<>''",keep:"UPDATE posts SET hidden=hidden WHERE id=?" }
      : { hide:"UPDATE comments SET moderated_body=body,body='' WHERE id=? AND body<>''",
          restore:"UPDATE comments SET body=moderated_body,moderated_body=NULL WHERE id=? AND moderated_body IS NOT NULL",keep:"UPDATE comments SET depth=depth WHERE id=?" };
    if (!sql.prepare(update[decision as "hide" | "restore" | "keep"]).run(id).changes) throw new RequestError("Content unavailable.",404);
    sql.prepare(kind === "post" ? "UPDATE reports SET resolved=? WHERE post=? AND resolved IS NULL" : "UPDATE reply_reports SET resolved=? WHERE comment=? AND resolved IS NULL").run(now,id);
    sql.prepare("INSERT INTO moderation_events(kind,item,decision,note,created) VALUES (?,?,?,?,?)").run(kind,id,String(decision),note,now);
    sql.exec("COMMIT");
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  }
  return { ok:true };
}
