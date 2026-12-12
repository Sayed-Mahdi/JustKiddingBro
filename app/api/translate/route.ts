import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { NextRequest, NextResponse } from "next/server";
import { localBackendAllowed } from "../../../lib/local-config";
import { hostedBackend, hostedRequestAllowed } from "../../../lib/supabase-server";
import { providers } from "../../../lib/translation-provider";
import { batchLimit, translateBatch, type Claim, type TranslationItem } from "../../../lib/server-translation";
import { isInterfaceLocale } from "../../../lib/interface-locale";

const hostedId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const localId = /^[\w:-]{1,64}$/;

export async function POST(request: NextRequest) {
  const started = performance.now();
  const send = (data: unknown, status = 200) => NextResponse.json(data,{ status,headers:{
    "Cache-Control":"private, no-store","Server-Timing":"translation;dur="+(performance.now()-started).toFixed(1),
  } });
  const hosted = hostedBackend();
  const config = providers(hosted);
  if (!config || !(hosted ? hostedRequestAllowed(request) : localBackendAllowed(request.headers.get("host")))) {
    return send({ error:"Server translation is disabled on this instance." },503);
  }
  if (request.headers.get("origin") !== request.nextUrl.protocol+"//"+request.headers.get("host") ||
      request.headers.get("x-nobio-translate") !== "1") return send({ error:"Invalid request." },403);
  if (Number(request.headers.get("content-length") ?? Infinity)>4096) return send({ error:"Request too large." },413);
  let input: { target?: unknown; items?: unknown };
  try { input = JSON.parse(await request.text()); } catch { return send({ error:"Invalid JSON." },400); }
  const { target } = input ?? {};
  const entries: unknown[] = Array.isArray(input?.items) ? input.items : [];
  const valid = (entry: unknown): entry is TranslationItem => {
    const { kind,id } = (entry ?? {}) as Record<string,unknown>;
    return (kind === "post" || kind === "comment") && typeof id === "string" && (hosted ? hostedId : localId).test(id);
  };
  if (!isInterfaceLocale(target) || !entries.length || entries.length>batchLimit || !entries.every(valid)) {
    return send({ error:"Invalid translation request." },400);
  }
  const items = [...new Map(entries.map(({ kind,id }) => [kind+":"+id,{ kind,id }])).values()];
  try {
    const lease = randomBytes(16).toString("hex");
    let results = await translateBatch(hosted,config,items,target,lease);
    // Another reader is already translating these. Wait for that result instead of paying twice.
    while (results.some(item => item.state === "pending") && performance.now()-started<5500 && !request.signal.aborted) {
      await delay(200);
      const waiting = results.filter(item => item.state === "pending").map(({ kind,id }) => ({ kind,id }));
      const next = new Map((await translateBatch(hosted,config,waiting,target,lease)).map(item => [item.kind+":"+item.id,item]));
      results = results.map((item): Claim => next.get(item.kind+":"+item.id) ?? item);
    }
    return send({ target,items:results.map(item => item.state === "pending" ? { ...item,state:"failed",retryAfter:5 } : item) });
  } catch (error) {
    console.error("[translation] request failed:",error instanceof Error ? error.message : "unknown error");
    return send({ error:"Server translation is unavailable for this content." },502);
  }
}
