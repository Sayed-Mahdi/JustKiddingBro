import { isLanguage } from "./world";
import type { Language } from "./world";

type Session = { translate(text: string, options?: {signal:AbortSignal}): Promise<string>; destroy(): void };
type Detector = { detect(text: string): Promise<{ detectedLanguage: string; confidence: number }[]>; destroy(): void };
type Pair = { sourceLanguage: Language; targetLanguage: Language };
export type Result = { value: string; source: string; target: string };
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

export type Item = { id:string; kind:ContentKind; body:string };
const itemKey=({id,kind,body}:Item,target:string)=>JSON.stringify([kind,id,target,body]);

// Finished text survives feed refreshes, tab switches and cards shown in two places.
const finished=new Map<string,Result>();
export const finishedTranslation=(item:Item,target:string)=>finished.get(itemKey(item,target));
export function rememberTranslation(item:Item,result:Result) {
  if (finished.size>=1000) finished.delete(finished.keys().next().value!);
  finished.set(itemKey(item,result.target),result);
  return result;
}

export class TranslationDelay extends Error {
  constructor(readonly retryAfter:number) { super("Server translation is busy. Try again shortly."); }
}

type Job = Item & { target:Language; resolve:(result:Result)=>void; reject:(error:unknown)=>void };
type Outcome = { id:string; kind:ContentKind; state:string; value?:string; source?:string; retryAfter?:number };
const waiting:Job[]=[];
let activeBatches=0;
let flush:ReturnType<typeof setTimeout>|undefined;

async function sendBatch(jobs:Job[]) {
  const target=jobs[0].target;
  try {
    const outcomes=await within(28000,async signal=>{
      const response=await fetch("/api/translate",{
        method:"POST",headers:{"Content-Type":"application/json","X-NoBio-Translate":"1"},signal,
        body:JSON.stringify({target,items:jobs.map(({kind,id})=>({kind,id}))}),
      });
      const data=await response.json();
      if (!response.ok) throw new Error(data.error ?? "Translation is unavailable.");
      return new Map((data.items as Outcome[]).map(item=>[item.kind+item.id,item]));
    });
    for (const job of jobs) {
      const outcome=outcomes.get(job.kind+job.id);
      if (outcome?.state==="done" || outcome?.state==="same") {
        job.resolve(rememberTranslation(job,{value:outcome.value ?? job.body,source:outcome.state==="same" ? target : outcome.source!,target}));
      } else if (outcome?.state==="busy" || outcome?.state==="failed") job.reject(new TranslationDelay(outcome.retryAfter ?? 60));
      else job.reject(new Error("Content unavailable."));
    }
  } catch (error) { for (const job of jobs) job.reject(error); }
}

function sendWaiting() {
  flush=undefined;
  while (activeBatches<2 && waiting.length) {
    const target=waiting[0].target;
    const jobs:Job[]=[];
    for (let index=0;index<waiting.length && jobs.length<8;) {
      if (waiting[index].target===target) jobs.push(...waiting.splice(index,1));
      else index++;
    }
    activeBatches++;
    void sendBatch(jobs).finally(()=>{activeBatches--;sendWaiting();});
  }
}

const requested=new Map<string,Promise<Result>>();
function serverTranslation(item:Item,target:Language) {
  const key=itemKey(item,target);
  const active=requested.get(key);
  if (active) return active;
  const result=new Promise<Result>((resolve,reject)=>{
    waiting.push({...item,target,resolve,reject});
    // Cards that become visible together share one request.
    flush ??= setTimeout(sendWaiting,30);
  }).finally(()=>requested.delete(key));
  requested.set(key,result);
  return result;
}

function deviceTranslation(item:Item,source:Language,target:Language) {
  return memo(translations,JSON.stringify([source,itemKey(item,target)]),()=>within(1800,async signal=>{
    const factory=browser.Translator;
    const pair={sourceLanguage:source,targetLanguage:target};
    // A model download has no predictable latency. Only try a model already installed.
    if (!factory || await factory.availability(pair)!=="available" || signal.aborted) {
      throw new Error("On-device translation is unavailable for this language pair.");
    }
    const session=await factory.create({...pair,signal});
    try {
      if (signal.aborted) throw new Error("Translation timed out. Please retry.");
      return rememberTranslation(item,{value:await session.translate(item.body,{signal}),source,target});
    } finally { session.destroy(); }
  }));
}

export async function getTranslation(item:Item, {source,target,fallback}:{source?:Language;target:Language;fallback:boolean}):Promise<Result> {
  const ready=finishedTranslation(item,target);
  if (ready) return ready;
  async function device() {
    const from=source ?? await identifyLanguage(item.body);
    if (!from) throw new Error("Choose the original language, or use a browser with language detection.");
    return from===target ? {value:item.body,source:from,target} : deviceTranslation(item,from,target);
  }
  if (!fallback) return device();
  try { return await serverTranslation(item,target); }
  catch (error) {
    try { return await device(); } catch { throw error; }
  }
}

// Prefer the browser's detector. Use a local model when the browser lacks one.
const sourceLanguages = new Map<string,Promise<Language | undefined>>();

export function identifyLanguage(text: string) {
  return memo(sourceLanguages,text,async () => {
    try { return await detectLanguage(text,true); } catch {
      const { likelyLanguage } = await import("./detect-language");
      const language = likelyLanguage(text);
      return isLanguage(language) ? language : undefined;
    }
  });
}
