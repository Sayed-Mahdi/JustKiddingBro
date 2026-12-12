import { createHash, createHmac } from "node:crypto";
import { db, publicText } from "./local";
import { hostedTranslationRpc } from "./supabase-server";
import { localTranslationEndpoint } from "./local-config";
import { isLanguage } from "./world";
import type { Language } from "./world";
import type { ContentKind, Result } from "./translation";

export type Input = { kind:ContentKind; id:string; source:Language|"auto"; target:Language; engine:string };
type State = {state:"missing"|"pending"} | {state:"hit";value:Result} | {state:"claimed";key:string;body:string;source:Input["source"]};
const digest = (value:string) => createHash("sha256").update(value).digest("hex");
const thirtyDays = 30*86400000;

export function provider(hosted: boolean) {
  const azure = process.env.NOBIO_AZURE_TRANSLATOR_KEY;
  const deepL = process.env.NOBIO_DEEPL_API_KEY;
  const local = hosted ? null : localTranslationEndpoint(process.env.NOBIO_TRANSLATION_URL);
  if (local) return {engine:"loopback-v1",endpoint:local,secret:process.env.NOBIO_TRANSLATION_API_KEY};
  if (azure) return {engine:"azure-v1",endpoint:"https://api.cognitive.microsofttranslator.com/translate",secret:azure};
  if (deepL) return {engine:"deepl-v1",endpoint:"https://api-free.deepl.com/v2/translate",secret:deepL};
  return null;
}

export async function translateWithProvider(config: NonNullable<ReturnType<typeof provider>>, input: Input, body: string) {
  const azure=config.engine==="azure-v1";
  const deepl=config.engine==="deepl-v1";
  const endpoint=new URL(config.endpoint);
  const language=(value:Language)=>value==="zh" ? "zh-Hans" : value;
  const headers:Record<string,string>={"Content-Type":"application/json"};
  if (azure) {
    endpoint.search=new URLSearchParams({"api-version":"3.0",to:language(input.target),...(input.source==="auto"?{}:{from:language(input.source)})}).toString();
    headers["Ocp-Apim-Subscription-Key"]=config.secret!;
    if (process.env.NOBIO_AZURE_TRANSLATOR_REGION) headers["Ocp-Apim-Subscription-Region"]=process.env.NOBIO_AZURE_TRANSLATOR_REGION;
  }
  if (deepl) headers.Authorization="DeepL-Auth-Key "+config.secret;
  const response=await fetch(endpoint,{method:"POST",headers,redirect:"error",signal:AbortSignal.timeout(3500),
    body:JSON.stringify(azure ? [{Text:body}] : deepl
      ? {text:[body],...(input.source==="auto"?{}:{source_lang:input.source.toUpperCase()}),target_lang:input.target==="en"?"EN-US":input.target.toUpperCase()}
      : {q:body,source:input.source,target:input.target,format:"text",api_key:config.secret}),
  });
  if (!response.ok) throw new Error("Translation provider HTTP "+response.status);
  const data=await response.json();
  const rawLanguage=azure ? data[0]?.detectedLanguage?.language : deepl ? data.translations?.[0]?.detected_source_language : data.detectedLanguage?.language;
  const source=input.source==="auto" && typeof rawLanguage==="string" ? rawLanguage.toLowerCase().split("-")[0] : input.source;
  const value=azure ? data[0]?.translations?.[0]?.text : deepl ? data.translations?.[0]?.text : data.translatedText;
  if (!isLanguage(source) || typeof value!=="string" || !value.trim() || value.length>4000) throw new Error("Invalid translation response");
  return {source,value,target:input.target} satisfies Result;
}

export async function translationCache(hosted: boolean,input: Input,operation:"claim"|"finish"|"release",lease:string,key="",result?:Result):Promise<State> {
  const serialized=result ? JSON.stringify(result) : "";
  if (hosted) {
    const secret=process.env.NOBIO_TRANSLATION_PROOF_KEY;
    if (!secret || !/^[a-f0-9]{64}$/.test(secret)) throw new Error("Translation store unavailable");
    const issued=Math.floor(Date.now()/1000);
    const proof=createHmac("sha256",secret).update([operation,input.kind,input.id,input.source,input.target,input.engine,lease,key,digest(serialized),issued].join(":")).digest("hex");
    return hostedTranslationRpc({
      operation,item_kind:input.kind,item_id:input.id,source_code:input.source,target_code:input.target,
      engine:input.engine,lease_token:lease,expected_key:key,result_text:serialized,issued,proof,
    }) as Promise<State>;
  }
  const sql=db();
  sql.exec("CREATE TABLE IF NOT EXISTS translation_cache (key TEXT PRIMARY KEY, lease TEXT NOT NULL, expires INTEGER NOT NULL, value TEXT); CREATE INDEX IF NOT EXISTS translation_expiry ON translation_cache(expires)");
  if (operation==="release") {
    sql.prepare("DELETE FROM translation_cache WHERE key=? AND lease=? AND value IS NULL").run(key,lease);
    return {state:"pending"};
  }
  const entry=publicText(input.kind,input.id);
  if (!entry) return {state:"missing"};
  const body=String(entry.body);
  const source=isLanguage(entry.language) ? entry.language : input.source;
  const current=digest(JSON.stringify([input.kind,input.id,source,input.target,input.engine,body]));
  const now=Date.now();
  if (operation==="finish") {
    if (current!==key || !result) return {state:"missing"};
    return sql.prepare("UPDATE translation_cache SET value=?,expires=? WHERE key=? AND lease=? AND value IS NULL")
      .run(serialized,now+thirtyDays,key,lease).changes ? {state:"hit",value:result} : {state:"pending"};
  }
  const cached=sql.prepare("SELECT value FROM translation_cache WHERE key=? AND expires>?").get(current,now);
  if (cached) return cached.value ? {state:"hit",value:JSON.parse(String(cached.value))} : {state:"pending"};
  const claimed=sql.prepare(`INSERT INTO translation_cache VALUES (?,?,?,NULL)
    ON CONFLICT(key) DO UPDATE SET lease=excluded.lease,expires=excluded.expires,value=NULL WHERE translation_cache.expires<=?`)
    .run(current,lease,now+8000,now);
  if (!claimed.changes) return {state:"pending"};
  sql.prepare("DELETE FROM translation_cache WHERE key IN (SELECT key FROM translation_cache WHERE expires<? LIMIT 50)").run(now);
  return {state:"claimed",body,key:current,source};
}
