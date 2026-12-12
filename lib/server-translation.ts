import { claimLocal, finishLocal } from "./local-translations";
import { hostedTranslationBatch } from "./supabase-server";
import { ProviderRejection, translateTexts, UnknownLanguage, WrongLanguage, type Provider } from "./translation-provider";
import type { ContentKind } from "./translation";

export type TranslationItem = { kind: ContentKind; id: string };
export type Claim = TranslationItem & (
  { state: "missing" | "pending" } | { state: "same"; source: string } | { state: "done"; value: string; source: string } |
  { state: "failed" | "busy"; retryAfter: number } | { state: "claimed"; body: string; source: string | null });
export type Finished = TranslationItem & ({ value: string; source: string } | { error: true; refund: boolean });
export const batchLimit = 24;

// Workers AI gives 10,000 free neurons a day, and M2M100 costs 31,050 per million tokens, so about 322,000 tokens.
// Jokes measured 0.7 tokens per character, input and output together, and 1.8 at worst: 150,000 characters fit either way.
// The fallback's own free tier, Azure F0, stops by itself at two million characters a month.
export function translationBudget(environment: Record<string,string | undefined> = process.env) {
  const limit = (name: string, fallback: number) => {
    const value = Number(environment[name]);
    return Number.isSafeInteger(value) && value>0 ? value : fallback;
  };
  const perDay = limit("NOBIO_TRANSLATION_DAILY_CHARS",150_000);
  return { perMonth:limit("NOBIO_TRANSLATION_MONTHLY_CHARS",perDay*31), perDay, perMinute:limit("NOBIO_TRANSLATION_MINUTE_CHARS",25_000) };
}

// While a provider is down, cached text is still served and nobody waits on calls that cannot succeed.
const health = new Map<string,{ failures: number; pausedUntil: number }>();
const healthOf = (config: Provider) => health.get(config.engine) ?? health.set(config.engine,{ failures:0,pausedUntil:0 }).get(config.engine)!;
function providerFailed(config: Provider, error: unknown) {
  const { message,name,cause } = error instanceof Error ? error : new Error(String(error));
  const code = (cause as { code?: string } | undefined)?.code;
  const state = healthOf(config);
  // One odd joke says nothing about whether the provider is up.
  if (!(error instanceof WrongLanguage || error instanceof UnknownLanguage)) state.failures++;
  // A refused connection or rejected key will not fix itself. Anything else gets three tries.
  const outage = code === "ECONNREFUSED" || /HTTP (401|403|404|429)/.test(message) || state.failures>=3;
  // Workers AI answers 429 once the free allocation is gone, which can last until midnight UTC.
  const pause = config.engine === "cloudflare" && message.endsWith("HTTP 429") ? 600 : 60;
  // Never log the text being translated.
  console.error(`[translation] ${config.engine} at ${new URL(config.endpoint).host} failed: ${code ?? (name === "SyntaxError" ? "unreadable response" : message)}${outage ? `. Pausing calls for ${pause} seconds.` : ""}`);
  if (outage) state.pausedUntil = Date.now()+pause*1000;
}

export async function translateBatch(hosted: boolean, available: Provider[], items: TranslationItem[], target: string, lease: string): Promise<Claim[]> {
  const config = available.find(item => healthOf(item).pausedUntil<=Date.now()) ?? available[0];
  const wait = Math.ceil((healthOf(config).pausedUntil-Date.now())/1000);
  const budget = wait>0 ? { perMinute:0,perDay:0,perMonth:0 } : translationBudget();
  const claims = hosted
    ? await hostedTranslationBatch("claim",{ target,lease,engine:config.engine,items,...budget }) as Claim[]
    : claimLocal(items,target,lease,budget);
  if (wait>0) return claims.map(claim => claim.state === "busy" ? { ...claim,retryAfter:wait } : claim);
  const groups = new Map<string | null,Extract<Claim,{ state:"claimed" }>[]>();
  for (const claim of claims) {
    if (claim.state === "claimed") groups.set(claim.source,[...groups.get(claim.source) ?? [],claim]);
  }
  if (!groups.size) return claims;
  const started = performance.now();
  const finished = (await Promise.all([...groups].map(async ([source,group]): Promise<Finished[]> => {
    try {
      const results = await translateTexts(config,group.map(item => item.body),source,target);
      const failure = results.find(result => result.status === "rejected");
      if (failure) providerFailed(config,failure.reason);
      else healthOf(config).failures = 0;
      return group.map(({ kind,id },index) => {
        const result = results[index];
        return result.status === "fulfilled" ? { kind,id,...result.value }
          : { kind,id,error:true,refund:result.reason instanceof ProviderRejection };
      });
    } catch (error) {
      providerFailed(config,error);
      return group.map(({ kind,id }) => ({ kind,id,error:true,refund:error instanceof ProviderRejection }));
    }
  }))).flat();
  console.info(`[translation] ${config.engine} returned ${finished.filter(item => "value" in item).length} of ${finished.length} for ${target} in ${Math.round(performance.now()-started)} ms`);
  const removed = hosted
    ? await hostedTranslationBatch("finish",{ target,lease,items:finished }) as Claim[]
    : finishLocal(finished,target,lease);
  const key = (item: TranslationItem) => item.kind+":"+item.id;
  const outcome = new Map<string,Claim>(finished.map(item => [key(item),"value" in item
    ? { kind:item.kind,id:item.id,state:"done",value:item.value,source:item.source }
    : { kind:item.kind,id:item.id,state:"failed",retryAfter:8 }]));
  // Anything hidden or deleted while the provider was working stays private.
  for (const item of removed) outcome.set(key(item),item);
  return claims.map(claim => claim.state === "claimed" ? outcome.get(key(claim))! : claim);
}
