import { isLanguage } from "./world";
import type { Language } from "./world";

type Session = { translate(text: string, options?: {signal:AbortSignal}): Promise<string>; destroy(): void };
type Detector = { detect(text: string): Promise<{ detectedLanguage: string; confidence: number }[]>; destroy(): void };
type Pair = { sourceLanguage: Language; targetLanguage: Language };
export type Result = { value: string; source: Language; target: Language };
export type ContentKind = "post" | "comment";

const browser = globalThis as typeof globalThis & {
  Translator?: { availability(pair: Pair): Promise<string>; create(pair: Pair & {signal?:AbortSignal}): Promise<Session> };
  LanguageDetector?: { availability(): Promise<string>; create(): Promise<Detector> };
};

const translations = new Map<string, Promise<Result>>();
const detections = new Map<string, Promise<Language>>();

function memo<T>(cache: Map<string,Promise<T>>, key: string, create: () => Promise<T>) {
  const hit = cache.get(key);
  if (hit) return hit;
  if (cache.size >= 250) cache.delete(cache.keys().next().value!);
  const result = create().catch(error => {
    if (cache.get(key) === result) cache.delete(key);
    throw error;
  });
  cache.set(key,result);
  return result;
}

export function detectLanguage(text: string, automatic: boolean) {
  return memo(detections,text,() => within(700,async () => {
    const factory = browser.LanguageDetector;
    const availability = await factory?.availability();
    if (!factory || availability === "unavailable" || (automatic && availability !== "available")) {
      throw new Error("Choose the original language, or use a browser with language detection.");
    }
    const detector = await factory.create();
    try {
      const [guess] = await detector.detect(text);
      const language = guess?.detectedLanguage.split("-")[0];
      if (guess?.confidence >= .7 && isLanguage(language)) return language;
      throw new Error("Couldn’t detect the language confidently. Choose the original language.");
    } finally {
      detector.destroy();
    }
  }));
}

async function within<T>(ms: number, run: (signal:AbortSignal)=>Promise<T>) {
  const controller=new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(controller.signal),
      new Promise<never>((_,reject)=>{
        timeout=setTimeout(()=>{
          reject(new Error("Translation timed out. Please retry."));
          controller.abort();
        },ms);
      }),
    ]);
  } finally { clearTimeout(timeout); }
}

export function getTranslation(options: { id:string; kind:ContentKind; body:string; source:Language; target:Language; fallback:boolean }) {
  const { id,kind,body,source,target,fallback }=options;
  const key=JSON.stringify([kind,id,body,source,target,fallback]);
  return memo(translations,key,async()=>{
    if (source===target) return { value:body,source,target };
    async function native() {
      const factory=browser.Translator;
      return within(1800,async signal=>{
        const pair={sourceLanguage:source,targetLanguage:target};
        // A model download has no predictable latency. Only try a model already installed.
        if (!factory || await factory.availability(pair)!=="available" || signal.aborted) {
          throw new Error("On-device translation is unavailable for this language pair.");
        }
        const session=await factory.create({...pair,signal});
        try {
          if (signal.aborted) throw new Error("Translation timed out. Please retry.");
          return {value:await session.translate(body,{signal}),source,target};
        } finally { session.destroy(); }
      });
    }
    if (!fallback) return native();
    try {
      return await within(6100,async signal=>{
        const fields=new URLSearchParams({id,kind,source,target});
        const response=await fetch("/api/translate?"+fields,{
          method:"POST",headers:{"X-NoBio-Translate":"1"},signal,
        });
        const result=await response.json();
        if (!response.ok) throw new Error(result.error ?? "Translation is unavailable.");
        return result as Result;
      });
    } catch (error) {
      try { return await native(); } catch { throw error; }
    }
  });
}

// Prefer the browser's detector. Use a local model when the browser lacks one.
const iso3: Record<string,Language> = {
  arb:"ar",ben:"bn",cmn:"zh",nld:"nl",eng:"en",fra:"fr",deu:"de",hin:"hi",
  ind:"id",ita:"it",jpn:"ja",kor:"ko",pes:"fa",pol:"pl",por:"pt",rus:"ru",
  spa:"es",swe:"sv",tam:"ta",tha:"th",tur:"tr",ukr:"uk",urd:"ur",vie:"vi",
};
const sourceLanguages = new Map<string,Promise<Language | undefined>>();

export function identifyLanguage(text: string) {
  return memo(sourceLanguages,text,async () => {
    try { return await detectLanguage(text,true); } catch {
      if (text.trim().length < 12) return undefined;
      const { francAll } = await import("franc-min");
      const [first,second] = francAll(text,{ only:Object.keys(iso3) });
      if (!first || first[0] === "und" || (second && first[1]-second[1] < .055)) return undefined;
      return iso3[first[0]];
    }
  });
}

const visibleJobs: (()=>void)[]=[];
let activeVisibleJobs=0;

function drainVisibleTranslations() {
  while (activeVisibleJobs<3 && visibleJobs.length) visibleJobs.shift()?.();
}

export function queueVisibleTranslation(run:()=>Promise<Result>, signal:AbortSignal) {
  return new Promise<Result>((resolve,reject)=>{
    visibleJobs.push(()=>{
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      activeVisibleJobs++;
      void run().then(resolve,reject).finally(()=>{
        activeVisibleJobs--;
        drainVisibleTranslations();
      });
    });
    drainVisibleTranslations();
  });
}
