import { claimTranslations, finishTranslations } from "./translation-store";
import { newMeter, translateTexts, UnknownLanguage, WrongLanguage, type Provider } from "./translation-provider";
import type { ContentKind } from "./translation";

export type TranslationItem = { kind: ContentKind; id: string };
export type Claim = TranslationItem & (
  { state: "missing" | "pending" } | { state: "same"; source: string } | { state: "done"; value: string; source: string } |
  { state: "failed" | "busy"; retryAfter: number } | { state: "claimed"; body: string; source: string | null });
export type Finished = TranslationItem & ({ value: string; source: string } | { error: true });
// Small batches keep a Worker request under its 50 outgoing calls, and one slow joke holds up few others.
export const batchLimit = 4;

// Workers AI gives 10,000 free neurons a day, and M2M100 costs 31,050 per million tokens, so about 322,000 tokens.
// Jokes measured 0.7 tokens per character, input and output together, and 1.8 at worst, which makes 150,000 characters 8,400 neurons at most.
// Each batch reserves twice its text before sending anything, so spares, retries and parallel requests all fit inside that number.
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

export async function translateBatch(available: Provider[], items: TranslationItem[], target: string, lease: string, admit: () => Promise<void> = async () => {}): Promise<Claim[]> {
  const config = available.find(item => healthOf(item).pausedUntil<=Date.now()) ?? available[0];
  const wait = Math.ceil((healthOf(config).pausedUntil-Date.now())/1000);
  const budget = wait>0 ? { perMinute:0,perDay:0,perMonth:0 } : translationBudget();
  const claims = await claimTranslations(items,target,lease,budget,admit);
  if (wait>0) return claims.map(claim => claim.state === "busy" ? { ...claim,retryAfter:wait } : claim);
  const claimed = claims.filter(claim => claim.state === "claimed");
  if (!claimed.length) return claims;
  const groups = Map.groupBy(claimed,claim => claim.source);
  const meter = newMeter();
  const started = performance.now();
  const finished = (await Promise.all([...groups].map(async ([source,group]): Promise<Finished[]> => {
    try {
      const results = await translateTexts(config,group.map(item => item.body),source,target,meter);
      const failure = results.find(result => result.status === "rejected");
      if (failure) providerFailed(config,failure.reason);
      else healthOf(config).failures = 0;
      return group.map(({ kind,id },index) => {
        const result = results[index];
        return result.status === "fulfilled" ? { kind,id,...result.value } : { kind,id,error:true };
      });
    } catch (error) {
      providerFailed(config,error);
      return group.map(({ kind,id }) => ({ kind,id,error:true }));
    }
  }))).flat();
  console.info(`[translation] ${config.engine} returned ${finished.filter(item => "value" in item).length} of ${finished.length} for ${target} in ${Math.round(performance.now()-started)} ms`);
  const removed = await finishTranslations(finished,target,lease,claimed.map(claim => claim.body),meter.chars);
  const key = (item: TranslationItem) => item.kind+":"+item.id;
  const outcome = new Map<string,Claim>(finished.map(item => [key(item),"value" in item
    ? { kind:item.kind,id:item.id,state:"done",value:item.value,source:item.source }
    : { kind:item.kind,id:item.id,state:"failed",retryAfter:8 }]));
  // Anything edited, hidden or deleted while the provider was working stays private.
  for (const { kind,id } of removed) outcome.set(key({ kind,id }),{ kind,id,state:"missing" });
  return claims.map(claim => claim.state === "claimed" ? outcome.get(key(claim))! : claim);
}
