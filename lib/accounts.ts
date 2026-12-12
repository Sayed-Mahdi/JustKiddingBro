import { createHash, randomBytes } from "node:crypto";
import { accountTaken } from "./brand";
import { db, RequestError, sql, type Statement } from "./database";
import { localTranslationEndpoint } from "./local-config";
import { consumeQuota, digest, guest, guestLifetime, keyedDigest, newSecret, secretPattern } from "./store";
import { day } from "./world";

/* Ways back into a guest: a recovery key, a Google account or an email address. All optional. */

type Provider = "google" | "email";
const identities = { google:{ table:"google_accounts",key:"subject" },email:{ table:"recovery_email",key:"email_digest" } } as const;

export async function recoveryStatus(owner: string | null) {
  if (!owner) return { key:false,email:false,google:false };
  const row = await sql(`SELECT EXISTS(SELECT 1 FROM recovery WHERE owner=?1 AND expires>?2) key,EXISTS(SELECT 1 FROM recovery_email WHERE owner=?1) email,
    EXISTS(SELECT 1 FROM google_accounts WHERE owner=?1) google`,owner,Date.now()).first<{ key: number; email: number; google: number }>();
  return { key:!!row?.key,email:!!row?.email,google:!!row?.google };
}

// Moves everything a guest did into the account that `token` opens. Nothing happens unless that token was just created for someone else.
function join(token: string, from: string): Statement[] {
  const to = "(SELECT owner FROM guest_tokens WHERE token=?1)";
  const ready = "EXISTS(SELECT 1 FROM guest_tokens WHERE token=?1 AND owner<>?2)";
  const run = (text: string) => sql(text+" AND "+ready,token,from);
  const move = (table: string) => run(`UPDATE ${table} SET owner=${to} WHERE owner=?2`);
  const clear = (table: string) => run(`DELETE FROM ${table} WHERE owner=?2`);
  return [
    // Nobody reacts to their own joke, and one reaction per joke survives.
    run(`DELETE FROM likes WHERE owner=${to} AND (post IN (SELECT id FROM posts WHERE owner=?2) OR active=0 AND post IN (SELECT post FROM likes WHERE owner=?2))`),
    run(`DELETE FROM likes WHERE owner=?2 AND (post IN (SELECT id FROM posts WHERE owner=${to}) OR post IN (SELECT post FROM likes WHERE owner=${to}))`),
    ...["likes","posts","comments","appeals","restrictions","evidence"].map(move),
    run(`INSERT OR IGNORE INTO bookmarks(post,owner) SELECT post,${to} FROM bookmarks WHERE owner=?2`),
    run(`UPDATE OR IGNORE reports SET owner=${to} WHERE owner=?2`),
    run(`UPDATE OR IGNORE reply_reports SET owner=${to} WHERE owner=?2`),
    ...["bookmarks","reports","reply_reports","guest_settings","presence_buckets","presence","recovery","sign_in_attempts","guest_tokens"].map(clear),
    run("UPDATE sessions SET expires=0 WHERE id=?2"),
    sql("DELETE FROM page_cache"),
  ];
}
async function mayJoin(owner: string) {
  const { email,google } = await recoveryStatus(owner);
  if (email || google) throw new RequestError("Sign out first, then sign in to the other account.",409);
}
const enter = (token: string, now: number, owner: string, ...values: (string | number)[]) =>
  sql(`INSERT INTO guest_tokens(token,owner,expires) SELECT ?,owner,? FROM (${owner}) RETURNING owner`,digest(token),now+guestLifetime,...values);

// Returns a new session token, or null when the current session stays. `owner` is the guest using this browser now.
async function signIn(provider: Provider, subject: string, owner: string | null, bring: boolean, admit: () => Promise<void>, retry = true): Promise<string | null> {
  const { table,key } = identities[provider];
  const find = `SELECT owner FROM ${table} WHERE ${key}=?`;
  const linked = (await sql(find,subject).first<{ owner: string }>())?.owner;
  if (linked && linked === owner) return null;
  if (linked) {
    if (owner) {
      if (!bring) throw new RequestError(accountTaken,409);
      await mayJoin(owner);
    }
    const token = newSecret();
    const [entered] = await db().batch([enter(token,Date.now(),find,subject),...(owner ? join(digest(token),owner) : [])]);
    if (!entered.results.length) throw new RequestError("Invalid or expired link.");
    return token;
  }
  if (owner) {
    // One of each kind per guest. A change of Google account starts with unlinking the old one.
    const saved = await sql(`INSERT INTO ${table}(${key},owner) SELECT ?1,?2 WHERE NOT EXISTS(SELECT 1 FROM ${table} WHERE ${key}=?1)
      ON CONFLICT(owner) DO ${provider === "email" ? "UPDATE SET email_digest=excluded.email_digest" : "NOTHING"} RETURNING owner`,subject,owner).first();
    if (!saved) throw new RequestError("Sign out first, then sign in to the other account.",409);
    return null;
  }
  await admit();
  try { return (await guest(id => [sql(`INSERT INTO ${table}(${key},owner) VALUES (?,?)`,subject,id)])).token; } catch (error) {
    // Two tabs finished at once. The other one made the account, so use that.
    if (!retry) throw error;
    return signIn(provider,subject,owner,bring,admit,false);
  }
}

/* Recovery key. Using one ends every other session, because someone else may have had the browser. */

export async function issueRecovery(owner: string) {
  const code = newSecret();
  await sql("INSERT INTO recovery(owner,code,expires) VALUES (?,?,?) ON CONFLICT(owner) DO UPDATE SET code=excluded.code,expires=excluded.expires",owner,digest(code),Date.now()+365*day).run();
  return code;
}
export const revokeRecovery = (owner: string) => sql("DELETE FROM recovery WHERE owner=?",owner).run();

export async function restoreGuest(code: unknown, owner: string | null, bring: boolean) {
  const invalid = () => new RequestError("Invalid or expired recovery code.");
  if (typeof code !== "string" || !secretPattern.test(code.trim())) throw invalid();
  const key = digest(code.trim()), now = Date.now(), token = newSecret();
  const find = "SELECT owner FROM recovery WHERE code=? AND expires>?";
  const linked = (await sql(find,key,now).first<{ owner: string }>())?.owner;
  if (!linked) throw invalid();
  const other = owner && owner !== linked ? owner : null;
  if (other) {
    if (!bring) throw new RequestError(accountTaken,409);
    await mayJoin(other);
  }
  const holder = "(SELECT owner FROM guest_tokens WHERE token=?)";
  const results = await db().batch([
    enter(token,now,find,key,now),
    sql(`UPDATE sessions SET expires=0 WHERE id=${holder}`,digest(token)),
    sql(`DELETE FROM guest_tokens WHERE owner=${holder} AND token<>?`,digest(token),digest(token)),
    ...(other ? join(digest(token),other) : []),
    sql("DELETE FROM recovery WHERE code=?",key),
  ]);
  if (!results[0].results.length) throw invalid();
  return token;
}

/* Email */

export function normalizeRecoveryEmail(value: unknown) {
  if (typeof value !== "string") throw new RequestError("Enter a valid email address.");
  const email = value.trim().toLowerCase();
  if (email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new RequestError("Enter a valid email address.");
  return email;
}

// Works the same for known and unknown addresses, so nobody can find out whether an address has an account.
export async function createEmailLink(owner: string | null, email: string) {
  const subject = keyedDigest("email",email);
  await consumeQuota("recovery-email:"+subject,2);
  await consumeQuota("recovery-email-day:"+subject,6,day/1000);
  if (owner) await consumeQuota("recovery-email-owner:"+owner,3);
  const value = newSecret();
  await db().batch([
    sql("DELETE FROM sign_in_attempts WHERE provider='email' AND subject=? AND owner IS ?",subject,owner),
    sql("INSERT INTO sign_in_attempts(token,provider,owner,subject,expires) VALUES (?,'email',?,?,?)",digest(value),owner,subject,Date.now()+15*60000),
  ]);
  return value;
}
const forget = (token: string) => sql("DELETE FROM sign_in_attempts WHERE token=?",token).run();
export const revokeEmailLink = (value: string) => forget(digest(value));

export async function redeemEmailLink(value: unknown, owner: string | null, bring: boolean, admit: () => Promise<void>) {
  const invalid = () => new RequestError("Invalid or expired email link.");
  if (typeof value !== "string" || !secretPattern.test(value)) throw invalid();
  const token = digest(value);
  const link = await sql("SELECT owner,subject,expires FROM sign_in_attempts WHERE token=? AND provider='email' AND expires>?",token,Date.now()).first<{ owner: string | null; subject: string; expires: number }>();
  if (!link) throw invalid();
  // A link only ever acts on the guest that asked for it. Otherwise, opening a stranger's link could tie their address to your guest, or yours to theirs.
  if (link.owner && owner !== link.owner) throw new RequestError("Open this verification link in the browser that requested it.",403);
  if (!link.owner && owner) throw new RequestError("This browser already has a guest. Request a new link from My Space here.",409);
  if (!await sql("DELETE FROM sign_in_attempts WHERE token=? RETURNING token",token).first()) throw invalid();
  try { return await signIn("email",link.subject,owner,bring,admit); } catch (error) {
    // The visitor may still agree to bring this guest along, so the link keeps working until it expires.
    if (error instanceof RequestError && error.message === accountTaken) {
      await sql("INSERT INTO sign_in_attempts(token,provider,owner,subject,expires) VALUES (?,'email',?,?,?)",token,link.owner,link.subject,link.expires).run();
    }
    throw error;
  }
}
export const removeRecoveryEmail = (owner: string) => db().batch([
  sql("DELETE FROM sign_in_attempts WHERE owner=?",owner),sql("DELETE FROM recovery_email WHERE owner=?",owner)]);

/* Google. The authorization code flow with PKCE, asking only for the account number. */

const failed = () => new RequestError("Couldn’t sign in with Google. Please try again.");
function google() {
  const id = process.env.GOOGLE_CLIENT_ID, secret = process.env.GOOGLE_CLIENT_SECRET, home = process.env.NOBIO_PUBLIC_URL;
  if (!id || !secret || !home || (process.env.APP_SECRET ?? "").length<32) return null;
  const fixture = process.env.NODE_ENV === "development" ? localTranslationEndpoint(process.env.NOBIO_GOOGLE_TEST_TOKEN_URL) : null;
  return { id,secret,redirect:new URL("/recover",home).href,endpoint:fixture?.href ?? "https://oauth2.googleapis.com/token" };
}
export const googleAvailable = () => google() !== null;

export async function startGoogle(owner: string | null) {
  const config = google();
  if (!config) throw failed();
  const state = newSecret(), nonce = newSecret(), verifier = randomBytes(32).toString("base64url");
  await sql("INSERT INTO sign_in_attempts(token,provider,owner,verifier,nonce,expires) VALUES (?,'google',?,?,?,?)",digest(state),owner,verifier,nonce,Date.now()+10*60000).run();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.search = new URLSearchParams({ client_id:config.id,redirect_uri:config.redirect,response_type:"code",scope:"openid",state,nonce,
    code_challenge:createHash("sha256").update(verifier).digest("base64url"),code_challenge_method:"S256",prompt:"select_account" }).toString();
  return { state,url:url.href };
}

async function googleAccount(code: string, verifier: string, nonce: string) {
  const config = google();
  if (!config) throw failed();
  let claims: Record<string,unknown>;
  try {
    const response = await fetch(config.endpoint,{ method:"POST",redirect:"manual",signal:AbortSignal.timeout(8000),headers:{ "Content-Type":"application/x-www-form-urlencoded" },
      body:new URLSearchParams({ code,client_id:config.id,client_secret:config.secret,redirect_uri:config.redirect,grant_type:"authorization_code",code_verifier:verifier }).toString() });
    if (!response.ok) throw failed();
    const { id_token } = await response.json() as { id_token: string };
    claims = JSON.parse(Buffer.from(id_token.split(".")[1],"base64url").toString());
  } catch { throw failed(); }
  // The token came straight from Google over HTTPS, which OpenID Connect accepts in place of checking its signature.
  const { iss,aud,exp,sub } = claims;
  if (iss !== "https://accounts.google.com" && iss !== "accounts.google.com" || aud !== config.id || claims.nonce !== nonce
    || typeof exp !== "number" || exp*1000<Date.now() || typeof sub !== "string" || !/^\d{1,255}$/.test(sub)) throw failed();
  return keyedDigest("google",sub);
}

// `started` is the cookie set when this browser left for Google. Without it, a link made by someone else does nothing.
export async function finishGoogle(state: unknown, started: string | undefined, code: unknown, owner: string | null, bring: boolean, admit: () => Promise<void>) {
  if (typeof state !== "string" || !secretPattern.test(state) || state !== started) throw failed();
  const token = digest(state);
  const attempt = await sql("SELECT owner,subject FROM sign_in_attempts WHERE token=? AND provider='google' AND expires>?",token,Date.now()).first<{ owner: string | null; subject: string | null }>();
  if (!attempt || attempt.owner && attempt.owner !== owner) throw failed();
  let { subject } = attempt;
  if (!subject) {
    if (typeof code !== "string" || !code || code.length>2048) throw failed();
    const secrets = await sql("SELECT verifier,nonce FROM sign_in_attempts WHERE token=?",token).first<{ verifier: string | null; nonce: string }>();
    // The verifier works once, even if two tabs arrive together.
    const claimed = secrets?.verifier && await sql("UPDATE sign_in_attempts SET verifier=NULL WHERE token=? AND verifier IS NOT NULL RETURNING token",token).first();
    if (!claimed) throw failed();
    subject = await googleAccount(code,secrets!.verifier!,secrets!.nonce);
    await sql("UPDATE sign_in_attempts SET subject=? WHERE token=?",subject,token).run();
  }
  const session = await signIn("google",subject,owner,bring,admit);
  await forget(token);
  return session;
}
export const unlinkGoogle = (owner: string) => db().batch([
  sql("DELETE FROM sign_in_attempts WHERE owner=?",owner),sql("DELETE FROM google_accounts WHERE owner=?",owner)]);

/* Signing out */

export async function signOut(owner: string, session: string, everywhere: boolean, confirmed: boolean) {
  const { key,email,google } = await recoveryStatus(owner);
  if (!key && !email && !google && !confirmed) throw new RequestError("You have no way back in yet. If you sign out now, this guest is lost for good.",409);
  await db().batch([
    sql("DELETE FROM sign_in_attempts WHERE owner=?",owner),
    ...(everywhere ? [sql("DELETE FROM guest_tokens WHERE owner=?",owner),sql("UPDATE sessions SET expires=0 WHERE id=?",owner)]
      : [sql("DELETE FROM guest_tokens WHERE token=?",digest(session)),sql("UPDATE sessions SET expires=0 WHERE id=?",digest(session))]),
  ]);
}
