import { createHash, createHmac } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies } from "next/headers";
import { RequestError, normalizeRecoveryEmail } from "./local";
import { signedCountry } from "./country-detection";
import { isLanguage } from "./world";
import type { Snapshot } from "./model";

export const hostedBackend = () => process.env.NOBIO_BACKEND === "supabase";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function configuration() {
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const origin=process.env.NOBIO_PUBLIC_URL;
  const siteKey=process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!url || !key || !origin || !siteKey || !key.startsWith("sb_publishable_")) {
    throw new RequestError("The Supabase backend is not configured.",503);
  }
  const app=new URL(origin);
  const service=new URL(url);
  const trustedUrl=(value: URL) => value.protocol==="https:" || (!process.env.VERCEL && value.protocol==="http:" &&
    ["localhost","127.0.0.1","[::1]"].includes(value.hostname));
  if (!trustedUrl(app) || !trustedUrl(service) || app.origin!==origin || service.origin!==url) {
    throw new RequestError("Invalid Supabase backend origins.",503);
  }
  return { url,key,origin,siteKey };
}

export function hostedRequestAllowed(request: Request) {
  const { origin }=configuration();
  return request.headers.get("host") === new URL(origin).host;
}

export async function supabaseServer() {
  const { url,key,origin }=configuration();
  const store=await cookies();
  return createServerClient(url,key,{
    cookieOptions:{ httpOnly:true,secure:origin.startsWith("https:"),sameSite:"lax",maxAge:365*86400,path:"/" },
    cookies:{
      getAll:()=>store.getAll(),
      setAll:values=>values.forEach(({ name,value,options })=>store.set(name,value,{
        ...options,maxAge:options.maxAge===0 ? 0 : 365*86400,
      })),
    },
  });
}

function publicClient() {
  const { url,key }=configuration();
  return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
}

function checked<T>(result: { data:T; error:{code?:string;message:string} | null }) {
  if (result.error) {
    const { code,message }=result.error;
    const status=code?.match(/^PT(400|404|409|428|429)$/)?.[1];
    if (status) throw new RequestError(message,Number(status));
    if (code==="42501") throw new RequestError("Guest session required.",401);
    if (code==="22P02") throw new RequestError("Invalid request.",400);
    throw new RequestError("The hosted request could not be completed.",503);
  }
  return result.data;
}

async function snapshotFor(client: Awaited<ReturnType<typeof supabaseServer>>, focus?: string|null, language?: string|null) {
  const state=checked(await client.rpc("nobio_snapshot",{focus:focus && uuid.test(focus) ? focus : null,
    ...(language ? {reader_language:language} : {})})) as Snapshot;
  const [authResult,privacyResult] = state.session ? await Promise.all([
    client.auth.getUser(),client.rpc("nobio_country_privacy"),
  ]) : [null,null];
  const auth=authResult?.data.user;
  const countryPrivacy=privacyResult ? checked(privacyResult) as Snapshot["countryPrivacy"] : {disclose:false,aggregate:false};
  return { ...state,countryPrivacy,recovery:{ ...state.recovery,available:true,email:!!auth?.email_confirmed_at,
    google:auth?.identities?.some(identity=>identity.provider==="google")??false,hosted:true,
    captchaSiteKey:configuration().siteKey } };
}

export async function hostedSnapshot(focus?: string|null, language?: string|null) {
  return snapshotFor(await supabaseServer(),focus,language);
}
export async function hostedFeedPage(kind:string,offset:number,asOf:number,language?:string|null) {
  return checked(await publicClient().rpc("nobio_feed_page",{feed_kind:kind,after_offset:offset,as_of_ms:asOf,
    ...(language ? {reader_language:language} : {})}));
}
export async function hostedRandom() { return checked(await publicClient().rpc("nobio_random")); }
export async function hostedWorld() { return checked(await publicClient().rpc("nobio_world")); }
export async function hostedHeartbeat(country: string|null) {
  const client=await supabaseServer();
  const { data:{user} }=await client.auth.getUser();
  if (!user) throw new RequestError("Guest session required.",401);
  const location=signedCountry(user.id,"presence",country);
  return checked(await client.rpc("nobio_heartbeat",{
    code:location.country ?? null,country_time:location.countryTime ?? null,country_proof:location.countryProof ?? null,
  }));
}
export async function hostedText(kind: "post"|"comment", id: string) {
  if (!uuid.test(id)) return null;
  return checked(await publicClient().rpc("nobio_text",{item_kind:kind,item_id:id})) as
    { body:string;country?:string;language?:string } | null;
}

function challenge(input: Record<string,unknown>) {
  if (typeof input.captchaToken !== "string" || !input.captchaToken || input.captchaToken.length>2048) {
    throw new RequestError("Complete the verification challenge.",400);
  }
  return input.captchaToken;
}

async function writeVerification(input: Record<string,unknown>, uid: string, origin: string) {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const signingKey = process.env.NOBIO_TURNSTILE_PROOF_KEY;
  if (!secret || !signingKey || !/^[a-f0-9]{64}$/.test(signingKey)) {
    throw new RequestError("Extra verification is unavailable.",503);
  }
  const token = challenge(input);
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify",{
    method:"POST", redirect:"error", signal:AbortSignal.timeout(5000),
    body:new URLSearchParams({ secret,response:token }),
  });
  const result = await response.json();
  if (!response.ok || result.success !== true || result.hostname !== new URL(origin).hostname) {
    throw new RequestError("Verification did not pass. Try again.",400);
  }
  const verificationTime = String(Math.floor(Date.now()/1000));
  // Concurrent Siteverify calls can both accept a token before redemption propagates.
  const verificationNonce = createHmac("sha256",signingKey).update("turnstile:"+token).digest("hex").slice(0,32);
  const verificationProof = createHmac("sha256",signingKey)
    .update([uid,input.action,verificationTime,verificationNonce].join(":")).digest("hex");
  return { verificationTime,verificationNonce,verificationProof };
}

export async function hostedAction(input: Record<string,unknown>, country: string|null, language?: string|null) {
  const client=await supabaseServer();
  const { origin,url }=configuration();
  const viewer=(await client.auth.getUser()).data.user;
  const action=input.action;
  const authFailure=(message:string)=>new RequestError(message,400);
  if (action === "session") {
    if (!viewer) {
      const { error }=await client.auth.signInAnonymously({options:{captchaToken:challenge(input)}});
      if (error) throw authFailure("Could not start an anonymous session. Try the verification again.");
    }
    return checked(await client.rpc("nobio_mutate",{payload:{action}}));
  }
  if (action === "restore-guest") {
    if (viewer) throw new RequestError("Restore from a browser without an active guest session.",409);
    if (typeof input.code !== "string" || !/^[a-f0-9]{64}$/.test(input.code.trim())) throw authFailure("Invalid or expired recovery key.");
    const { error }=await client.auth.signInAnonymously({options:{captchaToken:challenge(input)}});
    if (error) throw authFailure("Could not start recovery. Try the verification again.");
    try { checked(await client.rpc("nobio_restore_key",{secret:input.code.trim()})); }
    catch(error) { await client.auth.signOut({scope:"local"}); throw error; }
    return {ok:true};
  }
  if (action === "request-recovery-email") {
    if (viewer) throw new RequestError("Restore from a browser without an active guest session.",409);
    await client.auth.signInWithOtp({email:normalizeRecoveryEmail(input.email),options:{
      shouldCreateUser:false,captchaToken:challenge(input),emailRedirectTo:origin+"/recover",
    }});
    return {ok:true};
  }
  if (action === "redeem-email") {
    if (typeof input.token !== "string" || !/^(?:pkce_)?[a-f0-9]{64}$/i.test(input.token)) throw authFailure("Invalid or expired email link.");
    const verify=input.purpose==="supabase-verify";
    if (!verify && input.purpose!=="supabase-restore") throw authFailure("Invalid email link.");
    if (verify && !viewer) throw authFailure("Open the verification link in the browser that requested it.");
    if (!verify && viewer) throw new RequestError("Restore from a browser without an active guest session.",409);
    const result=await client.auth.verifyOtp({token_hash:input.token,type:verify ? "email_change" : "email"});
    if (result.error) throw authFailure("Invalid or expired email link.");
    if (verify && !result.data.user && !result.data.session) return {ok:true,anotherConfirmation:true};
    if (!result.data.user || !result.data.session) throw authFailure("Invalid or expired email link.");
    try {
      if ((verify && result.data.user.id!==viewer?.id) || !checked(await client.rpc("nobio_resume_identity"))) {
        throw authFailure("This email link could not restore an existing guest.");
      }
    } catch (error) { await client.auth.signOut({scope:"local"}); throw error; }
    return {ok:true};
  }
  if (!viewer) throw new RequestError("Guest session required.",401);
  if (action === "verify-recovery-email" || action === "link-google") {
    const state=await snapshotFor(client);
    if (!state.session) throw new RequestError("Guest session no longer active.",401);
    if (action === "verify-recovery-email") {
      const {error}=await client.auth.updateUser({email:normalizeRecoveryEmail(input.email)},{emailRedirectTo:origin+"/recover"});
      if (error) throw authFailure("Could not send a verification link. Check the email or try again later.");
      return {ok:true};
    }
    const {data,error}=await client.auth.linkIdentity({provider:"google",options:{redirectTo:origin+"/auth/callback",skipBrowserRedirect:true}});
    if (error || !data.url || new URL(data.url).origin!==url) throw authFailure("Google linking is unavailable or this identity is already linked.");
    return {url:data.url};
  }
  if (input.language != null && !isLanguage(input.language)) throw authFailure("Invalid language.");
  const payload = { ...input };
  for (const field of ["captchaToken","verificationTime","verificationNonce","verificationProof"]) delete payload[field];
  if (input.captchaToken && ["post","comment","report"].includes(String(action))) {
    Object.assign(payload,await writeVerification(input,viewer.id,origin));
  }
  if (action === "post" || action === "comment") Object.assign(payload,signedCountry(viewer.id,action,country));
  const result=checked(await client.rpc("nobio_mutate",{payload}));
  if (action === "delete-guest") await client.auth.signOut({scope:"local"});
  if (["issue-recovery","revoke-recovery","export","delete-guest"].includes(String(action))) return result;
  return snapshotFor(client,typeof input.post==="string" ? input.post : null,language);
}

export async function hostedStaff(request: Record<string,unknown>) {
  return checked(await (await supabaseServer()).rpc("nobio_staff",{request}));
}
// Staff use the second factor built into Supabase Auth. Verifying it upgrades this browser's session.
export async function hostedStaffFactor(code?: unknown) {
  const client=await supabaseServer();
  const factors=await client.auth.mfa.listFactors();
  if (factors.error) throw new RequestError("Staff access required.",404);
  const verified=factors.data.totp[0];
  if (code === undefined) {
    if (verified) return {enrolled:true};
    for (const factor of factors.data.all) await client.auth.mfa.unenroll({factorId:factor.id});
    const {data,error}=await client.auth.mfa.enroll({factorType:"totp"});
    if (error) throw new RequestError("Two-factor setup is unavailable.",503);
    return {enrolled:false,secret:data.totp.secret,qr:data.totp.qr_code};
  }
  const factorId=(verified ?? factors.data.all[0])?.id;
  if (!factorId || typeof code !== "string" || !/^\d{6}$/.test(code)) throw new RequestError("Enter the six-digit code.",400);
  const {error}=await client.auth.mfa.challengeAndVerify({factorId,code});
  if (error) throw new RequestError("That code did not work. Try the next one.",400);
  return {ok:true};
}

export async function hostedTranslationBatch(operation: "claim"|"finish", input: Record<string,unknown>) {
  const secret=process.env.NOBIO_TRANSLATION_PROOF_KEY;
  if (!secret || !/^[a-f0-9]{64}$/.test(secret)) throw new RequestError("The hosted request could not be completed.",503);
  const request=JSON.stringify(input);
  const issued=Math.floor(Date.now()/1000);
  const proof=createHmac("sha256",secret).update([operation,issued,createHash("sha256").update(request).digest("hex")].join(":")).digest("hex");
  return checked(await publicClient().rpc("nobio_translation_batch",{operation,request,issued,proof}).abortSignal(AbortSignal.timeout(2500)));
}
