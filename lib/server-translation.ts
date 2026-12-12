import { claimLocal, finishLocal } from "./local-translations";
import { hostedTranslationBatch } from "./supabase-server";
import { localTranslationEndpoint } from "./local-config";
import { likelyLanguage } from "./detect-language";
import type { ContentKind } from "./translation";

export type TranslationItem = { kind: ContentKind; id: string };
export type Claim = TranslationItem & (
  { state: "missing" | "pending" } | { state: "same"; source: string } | { state: "done"; value: string; source: string } |
  { state: "failed" | "busy"; retryAfter: number } | { state: "claimed"; body: string; source: string | null });
export type Finished = TranslationItem & ({ value: string; source: string } | { error: true; refund: boolean });
export const batchLimit = 24;

type Provider = { engine: "loopback" | "azure" | "deepl"; endpoint: string; secret?: string };
type Translated = { value: string; source: string };

export function provider(hosted: boolean): Provider | null {
  const azure = process.env.NOBIO_AZURE_TRANSLATOR_KEY;
  const deepL = process.env.NOBIO_DEEPL_API_KEY;
  const local = hosted ? null : localTranslationEndpoint(process.env.NOBIO_TRANSLATION_URL);
  if (local) return { engine:"loopback",endpoint:local.href,secret:process.env.NOBIO_TRANSLATION_API_KEY };
  if (azure) return { engine:"azure",endpoint:"https://api.cognitive.microsofttranslator.com/translate",secret:azure };
  if (deepL) return { engine:"deepl",endpoint:"https://api-free.deepl.com/v2/translate",secret:deepL };
  return null;
}

// Defaults stay under the Azure F0 allowance of two million characters a month, consumed evenly at two million an hour.
export function translationBudget(environment: Record<string,string | undefined> = process.env) {
  const limit = (name: string, fallback: number) => {
    const value = Number(environment[name]);
    return Number.isSafeInteger(value) && value>0 ? value : fallback;
  };
  const perMonth = limit("NOBIO_TRANSLATION_MONTHLY_CHARS",1_900_000);
  return { perMonth, perDay:limit("NOBIO_TRANSLATION_DAILY_CHARS",Math.ceil(perMonth/10)), perMinute:limit("NOBIO_TRANSLATION_MINUTE_CHARS",30_000) };
}

// An HTTP rejection was not metered. A timeout might have been.
class ProviderRejection extends Error {}

async function post(url: URL, headers: Record<string,string>, body: unknown) {
  const response = await fetch(url,{ method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
    headers:{ "Content-Type":"application/json",...headers },body:JSON.stringify(body) });
  if (!response.ok) throw new ProviderRejection("Translation provider HTTP "+response.status);
  return response.json();
}

function checked(value: unknown, language: unknown, known: string | null): Translated {
  const source = known ?? (typeof language === "string" ? language.toLowerCase().split("-")[0] : "");
  if (!/^[a-z]{2,3}$/.test(source) || typeof value !== "string" || !value.trim() || value.length>4000) {
    throw new Error("Invalid translation response");
  }
  return { value,source };
}

// Each joke is sent whole so the provider sees the setup together with the punchline.
export async function translateTexts(config: Provider, texts: string[], source: string | null, target: string): Promise<PromiseSettledResult<Translated>[]> {
  const url = new URL(config.endpoint);
  if (config.engine === "loopback") {
    const queue = texts.map((text,index) => ({ text,index }));
    const results: PromiseSettledResult<Translated>[] = [];
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        const from = source ?? likelyLanguage(job.text) ?? "auto";
        [results[job.index]] = await Promise.allSettled([from === target ? { value:job.text,source:from } : post(url,{},{ q:job.text,source:from,target,format:"text",api_key:config.secret })
          .then(data => checked(data.translatedText,data.detectedLanguage?.language,from === "auto" ? null : from))]);
      }
    };
    await Promise.all(Array.from({ length:4 },worker));
    return results;
  }
  if (config.engine === "azure") {
    const name = (code: string) => code === "zh" ? "zh-Hans" : code;
    url.search = new URLSearchParams({ "api-version":"3.0",to:name(target),...(source ? { from:name(source) } : {}) }).toString();
    const region = process.env.NOBIO_AZURE_TRANSLATOR_REGION;
    const data = await post(url,{ "Ocp-Apim-Subscription-Key":config.secret!,...(region ? { "Ocp-Apim-Subscription-Region":region } : {}) },
      texts.map(Text => ({ Text })));
    return Promise.allSettled(texts.map(async (_,index) => checked(data[index]?.translations?.[0]?.text,data[index]?.detectedLanguage?.language,source)));
  }
  const data = await post(url,{ Authorization:"DeepL-Auth-Key "+config.secret },{ text:texts,
    ...(source ? { source_lang:source.toUpperCase() } : {}),target_lang:target === "en" ? "EN-US" : target === "pt" ? "PT-BR" : target.toUpperCase() });
  return Promise.allSettled(texts.map(async (_,index) => checked(data.translations?.[index]?.text,data.translations?.[index]?.detected_source_language,source)));
}

export async function translateBatch(hosted: boolean, config: Provider, items: TranslationItem[], target: string, lease: string): Promise<Claim[]> {
  const budget = translationBudget();
  const claims = hosted
    ? await hostedTranslationBatch("claim",{ target,lease,engine:config.engine,items,...budget }) as Claim[]
    : claimLocal(items,target,lease,budget);
  const groups = new Map<string | null,Extract<Claim,{ state:"claimed" }>[]>();
  for (const claim of claims) {
    if (claim.state === "claimed") groups.set(claim.source,[...groups.get(claim.source) ?? [],claim]);
  }
  if (!groups.size) return claims;
  const finished = (await Promise.all([...groups].map(async ([source,group]): Promise<Finished[]> => {
    try {
      const results = await translateTexts(config,group.map(item => item.body),source,target);
      return group.map(({ kind,id },index) => {
        const result = results[index];
        return result.status === "fulfilled" ? { kind,id,...result.value }
          : { kind,id,error:true,refund:result.reason instanceof ProviderRejection };
      });
    } catch (error) {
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
