import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { NextRequest, NextResponse } from "next/server";
import { localBackendAllowed } from "../../../lib/local-config";
import { hostedBackend, hostedRequestAllowed } from "../../../lib/supabase-server";
import { provider, translateWithProvider, translationCache, type Input } from "../../../lib/server-translation";
import { isLanguage } from "../../../lib/world";

let budget = { window:0, misses:0 };
const send = (data:unknown,status=200,cache?:string,started=performance.now()) => NextResponse.json(data,{
  status,headers:{"Cache-Control":"private, no-store",...(cache ? {"X-Translation-Cache":cache,"Server-Timing":"translation;dur="+(performance.now()-started).toFixed(1)} : {})},
});

export async function POST(request: NextRequest) {
  const started=performance.now();
  const hosted=hostedBackend();
  const config=provider(hosted);
  if (!config || !(hosted ? hostedRequestAllowed(request) : localBackendAllowed(request.headers.get("host")))) {
    return send({error:"Server translation is disabled on this instance."},503);
  }
  if (request.headers.get("origin")!==request.nextUrl.protocol+"//"+request.headers.get("host") ||
      request.headers.get("x-nobio-translate")!=="1") return send({error:"Invalid request."},403);
  const params=request.nextUrl.searchParams;
  const [id,kind,source,target]=["id","kind","source","target"].map(field=>params.get(field));
  if (!id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ||
      (kind!=="post" && kind!=="comment") || (source!=="auto" && !isLanguage(source)) || !isLanguage(target)) {
    return send({error:"Invalid translation request."},400);
  }
  const input:Input={id,kind,source,target,engine:config.engine};
  const lease=randomBytes(16).toString("hex");
  let key="";
  try {
    let entry=await translationCache(hosted,input,"claim",lease);
    while (entry.state==="pending" && performance.now()-started<4000 && !request.signal.aborted) {
      await delay(150);
      entry=await translationCache(hosted,input,"claim",lease);
    }
    if (entry.state==="hit") return send(entry.value,200,"hit",started);
    if (entry.state==="missing") return send({error:"Content unavailable."},404);
    if (entry.state!=="claimed") return send({error:"Translation is still processing. Please retry."},504);
    key=entry.key;
    const window=Math.floor(Date.now()/60000);
    if (window!==budget.window) budget={window,misses:0};
    if (budget.misses>=30) return send({error:"Server translation is busy. Try again shortly."},429);
    budget.misses++;
    const result=entry.source===target ? {value:entry.body,source:entry.source,target} :
      await translateWithProvider(config,{...input,source:entry.source},entry.body);
    const saved=await translationCache(hosted,input,"finish",lease,key,result);
    if (saved.state==="missing") return send({error:"Content unavailable."},404);
    if (saved.state!=="hit") return send({error:"Translation could not be saved. Please retry."},503);
    key="";
    return send(saved.value,200,"miss",started);
  } catch (error) {
    const timeout=error instanceof Error && error.name==="TimeoutError";
    return send({error:timeout ? "Translation timed out. Please retry." : "Server translation is unavailable for this content."},timeout?504:502);
  } finally {
    if (key) await translationCache(hosted,input,"release",lease,key).catch(()=>{});
  }
}
