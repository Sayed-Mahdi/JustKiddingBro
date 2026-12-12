import { randomBytes } from "node:crypto";
import { RequestError } from "./database";
import { cardsToDraw, fillCards, saveCard } from "./cards";
import { confidentLanguage } from "./detect-language";
import { isInterfaceLocale, type InterfaceLocale } from "./interface-locale";
import { challengePrompt, dailyChallenge } from "./challenges";
import type { Post } from "./model";
import { recoveryEmailAvailable, sendRecoveryEmail } from "./recovery-mail";
import { batchLimit, translateBatch, type Claim, type TranslationItem } from "./server-translation";
import { screen } from "./moderation";
import { staffDecision, staffQueue, staffSignIn, staffVerified } from "./staff";
import { createEmailLink, finishGoogle, googleAvailable, issueRecovery, normalizeRecoveryEmail, recoveryStatus, redeemEmailLink, removeRecoveryEmail, restoreGuest,
  revokeEmailLink, revokeRecovery, signOut, startGoogle, unlinkGoogle } from "./accounts";
import { consumeQuota, deleteGuest, exportGuest, feedPage, guest, guestLifetime, heartbeat, keyedDigest, mutate, randomJoke, renewGuest, snapshot, viewer, worldActivity } from "./store";
import { publishDue } from "./originals";
import { providers } from "./translation-provider";
import { slowDownBots, turnstileSiteKey, verifyHuman } from "./turnstile-server";
import { isCountry } from "./world";

// What the host knows about a request. Country and address come from Cloudflare's edge, never from the visitor.
export type Edge = { country: string | null; ip: string | null; defer: (work: Promise<unknown>) => void; localStaff?: boolean };

const send = (payload: unknown, status = 200, headers: Record<string,string> = {}) =>
  new Response(JSON.stringify(payload),{ status,headers:{ "Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff",...headers } });
const secure = () => (process.env.NOBIO_PUBLIC_URL ?? "").startsWith("https:");
// Browsers accept a __Host- cookie only over HTTPS and only from this exact host.
const guestCookie = () => secure() ? "__Host-jkb_guest" : "nobio_local_guest";
// Ties a Google sign-in to the browser that started it.
const googleCookie = () => secure() ? "__Host-jkb_google" : "jkb_google";
const staffCookie = () => secure() ? "__Host-jkb_staff" : "jkb_staff";
const setCookie = (name: string, value: string, seconds: number) => ({ "Set-Cookie":`${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure() ? "; Secure" : ""}` });
function cookie(request: Request, name: string) {
  return request.headers.get("cookie")?.split(/;\s*/).find(pair => pair.startsWith(name+"="))?.slice(name.length+1);
}
const sameOrigin = (request: Request) => {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  return !!host && !!origin && URL.canParse(origin) && new URL(origin).host === host && (!secure() || origin === process.env.NOBIO_PUBLIC_URL);
};
// Addresses are only ever stored as a keyed, short-lived counter name.
const visitor = (edge: Edge) => edge.ip && (process.env.APP_SECRET ?? "").length>=32 ? keyedDigest("visitor",edge.ip+new Date().toISOString().slice(0,10)).slice(0,32) : "local";

async function readBytes(request: Request, limit: number) {
  const reader = request.body?.getReader();
  const parts: Uint8Array[] = [];
  for (let size = 0; reader;) {
    const { done,value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size>limit) { await reader.cancel(); throw new RequestError("Request too large.",413); }
    parts.push(value);
  }
  return Buffer.concat(parts);
}

async function readJson(request: Request): Promise<Record<string,unknown>> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new RequestError("Invalid request origin or content type.",403);
  const raw = await readBytes(request,16384);
  if (!raw.length) throw new RequestError("Request body required.");
  let input: unknown;
  try { input = JSON.parse(raw.toString()); } catch { throw new RequestError("Invalid JSON."); }
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new RequestError("Invalid request.");
  return input as Record<string,unknown>;
}

// Challenges arrive in the app's language even for readers who keep jokes in the original.
function readerOf(params: URLSearchParams) {
  const [translate,lang] = [params.get("translate"),params.get("lang")];
  const language = isInterfaceLocale(translate) ? translate : null;
  return { language,app:isInterfaceLocale(lang) ? lang : language ?? "en" };
}
const withPrompts = (posts: Post[], app: InterfaceLocale) => posts.map(post => post.challenge ? { ...post,prompt:challengePrompt(post.challenge,app) } : post);

async function state(owner: string | null, focus: string | null, params: URLSearchParams, edge: Edge) {
  const { language,app } = readerOf(params);
  const [current,recovery] = await Promise.all([snapshot(owner,focus,language),recoveryStatus(owner)]);
  return { ...current,posts:withPrompts(current.posts,app),challenge:dailyChallenge(app),detectedCountry:edge.country,recovery:{ ...recovery,available:recoveryEmailAvailable(),googleAvailable:googleAvailable(),captchaSiteKey:turnstileSiteKey() } };
}

async function read(request: Request, edge: Edge) {
  const params = new URL(request.url).searchParams;
  await publishDue().catch(() => console.error("[originals] failed"));
  const feed = params.get("feed");
  if (feed !== null) {
    const offset = Number(params.get("offset") ?? 0);
    const asOf = Math.min(Number(params.get("asOf") ?? Date.now()),Date.now());
    if (feed !== "Latest" && feed !== "Trending" && feed !== "Challenge" || !Number.isSafeInteger(offset) || offset<0 || offset>2000 || !Number.isSafeInteger(asOf) || asOf<0) {
      return send({ error:"Invalid feed page." },400);
    }
    const { language,app } = readerOf(params);
    const page = await feedPage(feed,offset,asOf,language);
    return send({ ...page,posts:withPrompts(page.posts,app) });
  }
  if (params.get("random") === "1") return send({ id:await randomJoke() });
  const token = cookie(request,guestCookie());
  const owner = await viewer(token);
  const focus = params.get("post");
  const renewed = owner && token && await renewGuest(token);
  return send(await state(owner,focus && focus.length<=64 ? focus : null,params,edge),200,renewed ? setCookie(guestCookie(),token!,guestLifetime/1000) : {});
}

async function write(request: Request, edge: Edge) {
  if (!sameOrigin(request)) return send({ error:"Invalid request origin or content type." },403);
  const input = await readJson(request);
  if (["country","countryTime","countryProof"].some(field => input[field] != null)) return send({ error:"Country can only be detected by the server." },400);
  const token = cookie(request,guestCookie());
  const owner = await viewer(token);
  const signedIn = (value: string) => send({ ok:true },200,setCookie(guestCookie(),value,guestLifetime/1000));
  const limit = (name: string, count: number, seconds?: number) => consumeQuota(name+":"+visitor(edge),count,seconds);
  const limitRestores = async () => { await limit("restore",edge.ip ? 10 : 40); await limit("restore-day",edge.ip ? 60 : 2000,86400); };
  const admit = () => limit("signup",edge.ip ? 10 : 120);
  // The visitor agreed to move what this browser's guest did into the account they are opening.
  const bring = input.bring === true;

  switch (input.action) {
    case "session":
      if (owner) return send({ ok:true });
      await admit();
      await verifyHuman(input.captchaToken,edge.ip);
      return signedIn((await guest()).token);
    case "restore-guest":
      await limitRestores();
      await verifyHuman(input.captchaToken,edge.ip);
      return signedIn(await restoreGuest(input.code,owner,bring));
    case "redeem-email": {
      await limitRestores();
      const opened = await redeemEmailLink(input.token,owner,bring,admit);
      return opened ? signedIn(opened) : send({ ok:true });
    }
    case "google-start": {
      await limitRestores();
      const { state,url } = await startGoogle(owner);
      return send({ url },200,setCookie(googleCookie(),state,600));
    }
    case "google-finish": {
      await limitRestores();
      const opened = await finishGoogle(input.state,cookie(request,googleCookie()),input.code,owner,bring,admit);
      return opened ? signedIn(opened) : send({ ok:true });
    }
    case "request-recovery-email":
    case "verify-recovery-email": {
      if (!recoveryEmailAvailable()) return send({ error:"Email recovery is unavailable on this instance." },503);
      const purpose = input.action === "verify-recovery-email" ? "verify" : "restore";
      if (purpose === "verify" && !owner) return send({ error:"Guest session required." },401);
      if (purpose === "restore" && owner) return send({ error:"Invalid request." },400);
      await limit("email",6);
      await limit("email-day",edge.ip ? 12 : 500,86400);
      if (purpose === "restore") await verifyHuman(input.captchaToken,edge.ip);
      const email = normalizeRecoveryEmail(input.email);
      const link = await createEmailLink(owner,email);
      try { await sendRecoveryEmail(email,link,purpose); } catch {
        await revokeEmailLink(link);
        return send({ error:"Couldn’t send a verification email. Try again later." },503);
      }
      return send({ ok:true });
    }
  }
  if (!owner) return send({ error:"Start a guest session first." },401);
  await consumeQuota("write:"+owner,60);
  switch (input.action) {
    case "remove-recovery-email": await removeRecoveryEmail(owner); return send({ ok:true });
    case "unlink-google": await unlinkGoogle(owner); return send({ ok:true });
    case "sign-out":
      await signOut(owner,token!,input.everywhere === true,input.confirm === true);
      return send({ ok:true },200,setCookie(guestCookie(),"",0));
    case "issue-recovery": return send({ code:await issueRecovery(owner) });
    case "revoke-recovery": await revokeRecovery(owner); return send({ ok:true });
    case "export": return send(await exportGuest(owner));
    case "delete-guest":
      if (input.confirm !== "DELETE") return send({ error:"Type DELETE to confirm." },400);
      await deleteGuest(owner);
      return send({ ok:true },200,setCookie(guestCookie(),"",0));
    case "post":
    case "comment":
      input.language ??= confidentLanguage(input.body) ?? null;
      await slowDownBots(owner,input.captchaToken,edge.ip);
      break;
    case "report":
      await slowDownBots(owner,input.captchaToken,edge.ip);
  }
  const written = await mutate(owner,input,edge.country);
  if (written) edge.defer(screen(written).catch(() => console.error("[screening] failed")));
  if (input.action === "post" || input.action === "edit") drawAhead(request,edge);
  return send(await state(owner,typeof input.post === "string" ? input.post : null,new URL(request.url).searchParams,edge));
}

async function world(request: Request, edge: Edge) {
  if (request.method === "GET") return send(await worldActivity());
  if (!sameOrigin(request) || request.headers.get("x-nobio-presence") !== "1") return send({ error:"Invalid request." },403);
  if (new URL(request.url).searchParams.has("country")) return send({ error:"Country can only be detected by the server." },400);
  const owner = await viewer(cookie(request,guestCookie()));
  if (!owner) return send({ error:"Guest session required." },401);
  await heartbeat(owner,edge.country);
  return send({ ok:true });
}

async function translate(request: Request, edge: Edge) {
  const started = performance.now();
  const available = providers(process.env.NODE_ENV !== "development");
  if (!available.length) return send({ error:"Server translation is disabled on this instance." },503);
  if (!sameOrigin(request) || request.headers.get("x-nobio-translate") !== "1") return send({ error:"Invalid request." },403);
  const { target,items:entries } = await readJson(request);
  const valid = (entry: unknown): entry is TranslationItem => {
    const { kind,id } = (entry ?? {}) as Record<string,unknown>;
    return (kind === "post" || kind === "comment") && typeof id === "string" && /^[\w:-]{1,64}$/.test(id);
  };
  if (!isInterfaceLocale(target) || !Array.isArray(entries) || !entries.length || entries.length>batchLimit || !entries.every(valid)) {
    return send({ error:"Invalid translation request." },400);
  }
  const items = [...new Map(entries.map(({ kind,id }) => [kind+":"+id,{ kind,id }])).values()];
  // Saved translations are free to read. Only new ones count against a visitor.
  const admit = async () => {
    if (!edge.ip) return;
    await consumeQuota("translate:"+visitor(edge),30);
    await consumeQuota("translate-day:"+visitor(edge),200,86400);
  };
  const lease = randomBytes(16).toString("hex");
  let results = await translateBatch(available,items,target,lease,admit);
  // Another reader is already translating these. Wait for that result instead of paying twice.
  while (results.some(item => item.state === "pending") && performance.now()-started<5500 && !request.signal.aborted) {
    await new Promise(resolve => setTimeout(resolve,800));
    const waiting = results.filter(item => item.state === "pending").map(({ kind,id }) => ({ kind,id }));
    const next = new Map((await translateBatch(available,waiting,target,lease,admit)).map(item => [item.kind+":"+item.id,item]));
    results = results.map((item): Claim => next.get(item.kind+":"+item.id) ?? item);
  }
  if (results.some(item => item.kind === "post" && item.state === "done")) drawAhead(request,edge);
  return send({ target,items:results.map(item => item.state === "pending" ? { ...item,state:"failed",retryAfter:5 } : item) });
}

const drawAhead = (request: Request, edge: Edge) => edge.defer(fillCards(new URL(request.url).origin).catch(() => console.error("[cards] failed")));

// Only the page that Cloudflare's browser opens has a signed list to read and fill in.
async function card(request: Request) {
  const params = new URL(request.url).searchParams;
  if (request.method === "GET") return send(await cardsToDraw(params.get("draw")));
  if (!sameOrigin(request)) return send({ error:"Invalid request." },403);
  await saveCard(params.get("draw"),params.get("version"),await readBytes(request,1_000_000));
  return send({ ok:true });
}

async function staff(request: Request, edge: Edge) {
  const verified = !!edge.localStaff || staffVerified(cookie(request,staffCookie()));
  if (request.method === "GET") return send(verified ? { verified,...await staffQueue(new URL(request.url).searchParams) } : { verified });
  if (!sameOrigin(request)) return send({ error:"Invalid request." },403);
  const input = await readJson(request);
  if (input.action === "sign-in") {
    const session = await staffSignIn(input.key,input.code,visitor(edge));
    return send({ ok:true },200,setCookie(staffCookie(),session.value,session.seconds));
  }
  if (input.action === "sign-out") return send({ ok:true },200,setCookie(staffCookie(),"",0));
  if (!verified) return send({ error:"Staff access required." },404);
  return send(await staffDecision(input));
}

export async function handleApi(request: Request, edge: Edge): Promise<Response> {
  const { pathname } = new URL(request.url);
  const trusted = { ...edge,country:isCountry(edge.country) ? edge.country : null };
  const route = ({ "/api/nobio":request.method === "GET" ? read : write,"/api/world":world,"/api/translate":translate,"/api/staff":staff,"/api/card":card } as Record<string,typeof read | undefined>)[pathname];
  if (!route) return send({ error:"Not found." },404);
  if (request.method !== "GET" && request.method !== "POST" || pathname === "/api/translate" && request.method !== "POST") return send({ error:"Method not allowed." },405);
  try { return await route(request,trusted); } catch (error) {
    if (error instanceof RequestError) return send({ error:error.message },error.status);
    // Messages from the database can quote content, so only the route and error type are logged.
    console.error("[api]",pathname,error instanceof Error ? error.name+" "+error.message.slice(0,120) : "unknown error");
    return send({ error:"The request could not be completed." },500);
  }
}
