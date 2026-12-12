import { RequestError, sql } from "./database";

const testSecret = /^[123]x0{10,}/;
export const turnstileSiteKey = () => process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY ? process.env.TURNSTILE_SITE_KEY : undefined;

export async function verifyHuman(token: unknown, ip: string | null) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!turnstileSiteKey() || !secret) {
    // Never run a public site without the check.
    if (process.env.NODE_ENV !== "development" && process.env.NOBIO_LOCAL_MODE !== "1") throw new RequestError("Verification is unavailable.",503);
    return;
  }
  const again = () => new RequestError("Verification didn’t complete. Please try again.",428);
  if (typeof token !== "string" || !token || token.length>2048) throw again();
  let answer: { success?: boolean; hostname?: string };
  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{ method:"POST",signal:AbortSignal.timeout(6000),
      headers:{ "Content-Type":"application/json" },body:JSON.stringify({ secret,response:token,...(ip ? { remoteip:ip } : {}) }) });
    answer = await response.json() as typeof answer;
  } catch { throw new RequestError("Verification is unavailable.",503); }
  const expected = new URL(process.env.NOBIO_PUBLIC_URL ?? "http://localhost").hostname;
  if (!answer.success || !testSecret.test(secret) && answer.hostname !== expected) throw again();
}

// A guest writing unusually fast confirms they are human, then continues for ten minutes.
export async function slowDownBots(owner: string, token: unknown, ip: string | null) {
  if (!turnstileSiteKey()) return;
  const now = Date.now();
  const row = await sql(`SELECT (SELECT COUNT(*) FROM posts WHERE owner=?1 AND created>?2)+(SELECT COUNT(*) FROM comments WHERE owner=?1 AND created>?2)
    +(SELECT COUNT(*) FROM reports WHERE owner=?1 AND created>?2)+(SELECT COUNT(*) FROM reply_reports WHERE owner=?1 AND created>?2) recent,COALESCE((SELECT verified_until FROM guest_settings WHERE owner=?1),0) verified`,owner,now-600000)
    .first<{ recent: number; verified: number }>();
  if (!row || row.recent<4 || row.verified>now) return;
  if (!token) throw new RequestError("Verify you’re human to continue.",428);
  await verifyHuman(token,ip);
  await sql("INSERT INTO guest_settings(owner,verified_until) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET verified_until=excluded.verified_until",owner,now+600000).run();
}
