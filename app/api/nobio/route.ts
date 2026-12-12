import { publicationCountry } from "../../../lib/country-detection";
import { localBackendAllowed } from "../../../lib/local-config";
import { recoveryEmailAvailable, sendRecoveryEmail } from "../../../lib/recovery-mail";
import { hostedAction,hostedBackend,hostedFeedPage,hostedRandom,hostedRequestAllowed,hostedSnapshot } from "../../../lib/supabase-server";
import { isInterfaceLocale } from "../../../lib/interface-locale";
import { confidentLanguage } from "../../../lib/detect-language";
import { withLocalTranslations } from "../../../lib/local-translations";
import type { Snapshot } from "../../../lib/model";
import { after, NextRequest, NextResponse } from "next/server";
import { consumeLocalQuota, createEmailLink, deleteGuest, exportGuest, feedPage, guest, hasLocalFeedFixtures, guestLifetime, issueRecovery, mutate, normalizeRecoveryEmail, randomJoke, recoveryStatus, redeemEmailLink, removeRecoveryEmail, renewGuest, RequestError, restoreGuest, revokeEmailLink, snapshot, viewer } from "../../../lib/local";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
const cookie = "nobio_local_guest";
// Readers ask for their language so finished translations arrive with the jokes.
function readerLanguage(request: NextRequest) {
  const value = request.nextUrl.searchParams.get("translate");
  return isInterfaceLocale(value) ? value : null;
}
const data = (payload: unknown, status = 200) => NextResponse.json(payload, { headers, status });

// Older local clients share the same reaction and challenge state during the copy transition.
function setSessionCookie(response: NextResponse, request: NextRequest, token: string) {
  response.cookies.set(cookie,token,{ httpOnly:true,sameSite:"strict",path:"/",maxAge:guestLifetime/1000,secure:request.nextUrl.protocol==="https:" });
  return response;
}

function snapshotResponse(result: Omit<Snapshot,"recovery">, owner: string | null, language: string | null) {
  const state = language ? { ...result,posts:withLocalTranslations(result.posts,language) } : result;
  return data({
    ...state,
    localFixtures:process.env.NODE_ENV === "development" && hasLocalFeedFixtures(),
    recovery: { ...recoveryStatus(owner), available: recoveryEmailAvailable() && Buffer.byteLength(process.env.NOBIO_RECOVERY_EMAIL_SECRET ?? "")>=32 },
    liked: state.laughed,
    question: state.challenge,
    posts: state.posts.map(post => ({ ...post, likes: post.laughs, question: post.challenge })),
  });
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const feed = params.get("feed");
  const language = readerLanguage(request);
  if (feed !== null) {
    const offset = Number(params.get("offset") ?? 0);
    const asOf = Math.min(Number(params.get("asOf") ?? Date.now()),Date.now());
    if ((feed !== "Latest" && feed !== "Trending" && feed !== "Challenge") ||
        !Number.isSafeInteger(offset) || offset<0 || offset>100000 || !Number.isSafeInteger(asOf) || asOf<0) {
      return data({error:"Invalid feed page."},400);
    }
    try {
      if (hostedBackend()) return hostedRequestAllowed(request) ? data(await hostedFeedPage(feed,offset,asOf,language)) : data({error:"Invalid request."},403);
      if (!localBackendAllowed(request.headers.get("host"))) return data({error:"Local storage is disabled."},503);
      const page = feedPage(feed,offset,asOf);
      return data(language ? { ...page,posts:withLocalTranslations(page.posts,language) } : page);
    } catch { return data({error:"The feed is unavailable."},503); }
  }

  if (hostedBackend()) {
    try {
      if (!hostedRequestAllowed(request)) return data({error:"Invalid request."},403);
      return data(request.nextUrl.searchParams.get("random")==="1" ? {id:await hostedRandom()} :
        { ...await hostedSnapshot(request.nextUrl.searchParams.get("post"),language), detectedCountry:publicationCountry(request.headers) });
    } catch (error) {
      return error instanceof RequestError ? data({error:error.message},error.status) : data({error:"The hosted request could not be completed."},503);
    }
  }
  if (!localBackendAllowed(request.headers.get("host"))) return data({ error: "Local storage is disabled." }, 503);
  if (request.nextUrl.searchParams.get("random") === "1") return data({ id: randomJoke() });
  const token = request.cookies.get(cookie)?.value;
  const owner = viewer(token);
  const response = snapshotResponse(snapshot(owner,request.nextUrl.searchParams.get("post") ?? undefined),owner,language);
  return owner && token && renewGuest(token) ? setSessionCookie(response,request,token) : response;
}

export async function POST(request: NextRequest) {
  if (!hostedBackend() && !localBackendAllowed(request.headers.get("host"))) return data({ error: "Local storage is disabled." }, 503);
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (!host || origin !== request.nextUrl.protocol + "//" + host || !request.headers.get("content-type")?.startsWith("application/json")) {
    return data({ error: "Invalid request origin or content type." }, 403);
  }
  try {
    if (hostedBackend() && !hostedRequestAllowed(request)) return data({error:"Invalid request."},403);
    const reader = request.body?.getReader();
    const decoder = new TextDecoder();
    let raw = "";
    let bytes = 0;
    while (reader) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 4096) {
        await reader.cancel();
        return data({ error: "Request too large." }, 413);
      }
      raw += decoder.decode(chunk.value, { stream: true });
    }
    raw += decoder.decode();
    if (bytes === 0) return data({ error: "Request body required." }, 400);
    const input = JSON.parse(raw);
    if (!input || typeof input !== "object" || Array.isArray(input)) return data({ error: "Invalid request." }, 400);
    if (["country","countryTime","countryProof"].some(field => input[field] != null)) {
      return data({error:"Country can only be detected by the server."},400);
    }
    if ((input.action === "post" || input.action === "comment") && input.language == null) input.language = confidentLanguage(input.body) ?? null;
    if (hostedBackend()) {
      const country=publicationCountry(request.headers);
      const result=await hostedAction(input,country,readerLanguage(request));
      return data(result && "session" in result ? { ...result,detectedCountry:country } : result);
    }
    const token = request.cookies.get(cookie)?.value;
    const existing = viewer(token);
    const setSession = (value: string) => setSessionCookie(data({ ok:true }),request,value);
    if (input.action === "redeem-email") {
      consumeLocalQuota("restore",40);
      const result=redeemEmailLink(input.token,input.purpose,existing);
      return result ? setSession(result) : data({ ok:true });
    }
    if (input.action === "request-recovery-email" || input.action === "verify-recovery-email") {
      if (!recoveryEmailAvailable() || Buffer.byteLength(process.env.NOBIO_RECOVERY_EMAIL_SECRET ?? "")<32) {
        return data({ error:"Email recovery is unavailable on this instance." },503);
      }
      const purpose=input.action === "verify-recovery-email" ? "verify" : "restore";
      if (purpose === "verify" && !existing) return data({error:"Guest session required."},401);
      if (purpose === "restore" && existing) return data({error:"Restore from a browser without an active guest session."},409);
      consumeLocalQuota("email:"+purpose,30);
      const email=normalizeRecoveryEmail(input.email);
      const link=createEmailLink(existing,email,purpose);
      if (purpose === "restore") {
        if (link) after(async () => {
          try { await sendRecoveryEmail(email,link,purpose); }
          catch { revokeEmailLink(link); }
        });
      } else if (link) {
        try { await sendRecoveryEmail(email,link,purpose); }
        catch {
          revokeEmailLink(link);
          return data({error:"Couldn’t send a verification email. Try again later."},503);
        }
      }
      return data({ok:true});
    }
    if (input.action === "restore-guest") {
      if (existing) return data({ error: "Restore from a browser without an active guest session." },409);
      consumeLocalQuota("restore", 40);
      return setSession(restoreGuest(input.code));
    }
    if (!existing) {
      if (input.action !== "session") return data({ error: "Start a guest session first." }, 401);
      consumeLocalQuota("signup", 120);
      return setSession(guest().token);
    }
    if (input.action === "session") return data({ ok: true });
    consumeLocalQuota("write:"+existing, 90);
    if (input.action === "remove-recovery-email") { removeRecoveryEmail(existing); return data({ok:true}); }
    if (input.action === "issue-recovery") return data({ code: issueRecovery(existing) });
    if (input.action === "export") return data(exportGuest(existing));
    if (input.action === "delete-guest") {
      if (input.confirm !== "DELETE") return data({ error:"Type DELETE to confirm." },400);
      deleteGuest(existing);
      const response = data({ ok:true });
      response.cookies.delete(cookie);
      return response;
    }
    mutate(existing, input, token);
    return snapshotResponse(snapshot(existing, typeof input.post === "string" ? input.post : undefined),existing,readerLanguage(request));
  } catch (error) {
    if (error instanceof RequestError) return data({ error: error.message }, error.status);
    if (error instanceof SyntaxError) return data({ error: "Invalid JSON." }, 400);
    return data({ error: "The request could not be completed." }, 500);
  }
}
