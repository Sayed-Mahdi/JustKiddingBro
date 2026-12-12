import { claimLocal, finishLocal } from "./local-translations";
import { hostedTranslationBatch } from "./supabase-server";
import { ProviderRejection, translateTexts, WrongLanguage, type Provider } from "./translation-provider";
import type { ContentKind } from "./translation";

export type TranslationItem = { kind: ContentKind; id: string };
export type Claim = TranslationItem & (
  { state: "missing" | "pending" } | { state: "same"; source: string } | { state: "done"; value: string; source: string } |
  { state: "failed" | "busy"; retryAfter: number } | { state: "claimed"; body: string; source: string | null });
export type Finished = TranslationItem & ({ value: string; source: string } | { error: true; refund: boolean });
export const batchLimit = 24;

// Defaults stay under the Azure F0 allowance of two million characters a month, consumed evenly at two million an hour.
export function translationBudget(environment: Record<string,string | undefined> = process.env) {
  const limit = (name: string, fallback: number) => {
    const value = Number(environment[name]);
    return Number.isSafeInteger(value) && value>0 ? value : fallback;
  };
  const perMonth = limit("NOBIO_TRANSLATION_MONTHLY_CHARS",1_900_000);
  return { perMonth, perDay:limit("NOBIO_TRANSLATION_DAILY_CHARS",Math.ceil(perMonth/10)), perMinute:limit("NOBIO_TRANSLATION_MINUTE_CHARS",30_000) };
}

// While a provider is down, cached text is still served and nobody waits on calls that cannot succeed.
let pausedUntil = 0;
let consecutiveFailures = 0;
function providerFailed(config: Provider, error: unknown) {
  const { message,name,cause } = error instanceof Error ? error : new Error(String(error));
  const code = (cause as { code?: string } | undefined)?.code;
  // One badly translated joke says nothing about whether the provider is up.
  if (!(error instanceof WrongLanguage)) consecutiveFailures++;
  // A refused connection or rejected key will not fix itself. Anything else gets three tries.
  const outage = code === "ECONNREFUSED" || /HTTP (401|403|404|429)/.test(message) || consecutiveFailures>=3;
  // Never log the text being translated.
  console.error(`[translation] ${config.engine} at ${new URL(config.endpoint).host} failed: ${code ?? (name === "SyntaxError" ? "unreadable response" : message)}${outage ? ". Pausing calls for 60 seconds." : ""}`);
  if (outage) pausedUntil = Date.now()+60000;
}

export async function translateBatch(hosted: boolean, config: Provider, items: TranslationItem[], target: string, lease: string): Promise<Claim[]> {
  const wait = Math.ceil((pausedUntil-Date.now())/1000);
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
  const finished = (await Promise.all([...groups].map(async ([source,group]): Promise<Finished[]> => {
    try {
      const results = await translateTexts(config,group.map(item => item.body),source,target);
      const failure = results.find(result => result.status === "rejected");
      if (failure) providerFailed(config,failure.reason);
      else consecutiveFailures = 0;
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
  const removed = hosted
    ? await hostedTranslationBatch("finish",{ target,lease,items:finished }) as Claim[]
    : finishLocal(finished,target,lease);
  const key = (item: TranslationItem) => item.kind+":"+item.id;
  const outcome = new Map<string,Claim>(finished.map(item => [key(item),"value" in item
    ? { kind:item.kind,id:item.id,state:"done",value:item.value,source:item.source }
    : { kind:item.kind,id:item.id,state:"failed",retryAfter:20 }]));
  // Anything hidden or deleted while the provider was working stays private.
  for (const item of removed) outcome.set(key(item),item);
  return claims.map(claim => claim.state === "claimed" ? outcome.get(key(claim))! : claim);
}
