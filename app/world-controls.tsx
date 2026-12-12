"use client";

import { useInterface, useText } from "../lib/i18n";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Globe, { CountryFlag, countrySummary } from "./globe";
import { countryName, isLanguage, languages } from "../lib/world";
import type { Language, WorldActivity } from "../lib/world";
import { finishedTranslation, getTranslation, rememberTranslation, TranslationDelay } from "../lib/translation";
import type { CachedTranslation } from "../lib/model";
import { interfaceLanguages, type InterfaceLocale } from "../lib/interface-locale";
import type { ContentKind, Result } from "../lib/translation";

export type Preferences = { language: InterfaceLocale; automatic: boolean };
// Earlier releases saved "off" alongside any other setting, so only a choice made since then counts.
export const preferencesVersion = 2;
export const defaults: Preferences = { language: "en", automatic: true };

export function readPreferences(): Preferences {
  try {
    const stored = JSON.parse(localStorage.getItem("nobio-world") ?? "null");
    if (!stored) return defaults;
    return {
      language: defaults.language,
      automatic: stored.automatic !== false || stored.version !== preferencesVersion,
    };
  } catch { return defaults; }
}

function useLanguageNames() {
  const { language } = useInterface();
  const names = new Intl.DisplayNames([language],{type:"language"});
  return (code:string) => language === "en" && isLanguage(code) ? languages[code] : names.of(code) ?? code;
}

export function LanguageOptions() {
  const name = useLanguageNames();
  return Object.keys(languages).map(code => <option key={code} value={code}>{name(code)}</option>);
}

function Panel({ label, icon, children }: { label: string; icon: ReactNode; children: (open: boolean) => ReactNode }) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const [open,setOpen] = useState(false);
  useEffect(() => { if (open) close.current?.focus(); },[open]);
  return <>
    <button className="theme world-button" aria-label={label} aria-haspopup="dialog" onClick={() => {
      dialog.current?.showModal(); setOpen(true);
    }}>{icon}</button>
    <dialog className="world-panel" ref={dialog} aria-label={label} onClose={() => setOpen(false)}>
      {open && <><div className="panel-top"><h2>{label}</h2><button ref={close} className="theme panel-close" aria-label={t("Close")+" "+label} onClick={() => dialog.current?.close()}>×</button></div>{children(open)}</>}
    </dialog>
  </>;
}

export function InterfaceOptions({options = Object.entries(interfaceLanguages)}: { options?: [string,string][] }) {
  return options.map(([code,label])=><option key={code} value={code} lang={code}>{label}</option>);
}

const normalizeSearch=(text:string)=>text.normalize("NFKD").toLowerCase().replace(/\p{Mark}/gu,"").trim();

export function LanguageSettings({ prefs, save }: { prefs: Preferences; save: (value: Preferences) => void }) {
  const t = useText();
  const [query,setQuery]=useState("");
  const languageName=new Intl.DisplayNames([prefs.language],{type:"language"});
  const matched=Object.entries(interfaceLanguages).filter(([code,label])=>
    [code,label,languageName.of(code) ?? "",languages[code as Language]].some(name=>
      normalizeSearch(name ?? "").includes(normalizeSearch(query))));
  return <Panel label={t("Language and privacy")} icon={<span aria-hidden="true" className="language-symbol">{t("Aa")}</span>}>
    {() => <div className="panel-fields">
      <label>{t("Search languages")}<input type="search" value={query} onChange={event=>setQuery(event.target.value)} /></label>
      <label>{t("Application language")}<select size={6} value={prefs.language} onChange={event=>{
        save({...prefs,language:event.target.value as InterfaceLocale});
        setQuery("");
      }}><InterfaceOptions options={matched} /></select></label>
      {!matched.length && <p role="status">{t("No matching languages")}</p>}
      <label className="check-setting"><input type="checkbox" checked={prefs.automatic} onChange={event=>save({...prefs,automatic:event.target.checked})} /> {t("Automatically translate visible jokes and replies")}</label>
      {prefs.automatic && <small>{t("The server provider can receive visible public jokes and replies when automatic translation is on.")}</small>}
    </div>}
  </Panel>;
}

function WorldView() {
  const t = useText();
  const { language } = useInterface();
  const [data,setData] = useState<WorldActivity>();
  const [failed,setFailed] = useState(false);
  const [selected,setSelected] = useState<string>();
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const response = await fetch("/api/world", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Unavailable");
        setData(await response.json());
        setFailed(false);
      } catch { if (!controller.signal.aborted) setFailed(true); }
    }
    void refresh();
    const timer = setInterval(refresh,30000);
    document.addEventListener("visibilitychange",refresh);
    return () => { controller.abort(); clearInterval(timer); document.removeEventListener("visibilitychange",refresh); };
  },[]);
  const inspired = data?.inspired ?? [];
  const highlight = selected && countrySummary(selected,data?.regions ?? [],inspired,t,language);
  const places = [...new Set([...(data?.regions ?? []),...inspired].map(row => row.country))];
  // Countries joined and total members are hidden for now, while the community is small. The API still counts both.
  const totals = [[data?.jokes,"Jokes shared"],[data?.reactions,"Reactions worldwide"]] as const;
  return <>
    <div className="world-hero">
      <strong className="world-lede">{t("The world is laughing.")}</strong>
      <Globe regions={data?.regions ?? []} inspired={data?.inspired} selected={selected} onSelect={setSelected} />
      {selected && highlight ? <p className="globe-caption" role="status">
        <CountryFlag code={selected} /><span><strong>{highlight.name}</strong> · {highlight.stats}</span>
      </p> : <p className="globe-caption">{t("JustKiddingBro Island is fictional.")}</p>}
      {/* The keyboard's way to choose a country. Each button shows once focused. */}
      <div className="globe-countries">{places.map(code => <button key={code} type="button" aria-pressed={selected === code} onClick={() => setSelected(code)}>{countryName(code,language)}</button>)}</div>
    </div>
    {failed && !data ? <p className="world-note" role="status">{t("Activity is temporarily unavailable.")}</p> : <dl className="world-metrics" aria-busy={!data}>
      {totals.map(([count,label]) => <div key={label}><dt>{t(label)}</dt><dd>{count?.toLocaleString(language) ?? "–"}</dd></div>)}
    </dl>}
    {!!data?.originals && <p className="world-note">{t("Jokes shared includes {count} curated by JustKiddingBro.").replace("{count}",data.originals.toLocaleString(language))}{" "}
      {t("Round flags and dotted arrows show the countries that inspired them.")}</p>}
  </>;
}

export function WorldControl() {
  const t = useText();
  return <Panel label={t("World activity")} icon={<Image src="/world/globe-static.png" width={22} height={22} alt="" className="globe-thumbnail" />}>
    {() => <WorldView />}
  </Panel>;
}

// The words on screen right now, which are also what a share carries.
export type Shown = { body: string; language?: string };

// Counted from the text, so a long joke is never drawn in full first and then cut.
const isLong = (text: string) => text.length>420 || text.split("\n").length>11;

export function ContentText({ id, body, language, kind, prefs, href, translation, onShown, whole }: {
  id: string; body: string; language?: string | null; kind: ContentKind; prefs: Preferences; href?: string; translation?: CachedTranslation; onShown?: (shown: Shown) => void; whole?: boolean;
}) {
  const t = useText();
  const name = useLanguageNames();
  const target = prefs.language;
  const [original,setOriginal] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const [fetched,setFetched] = useState<Result>();
  const [failure,setFailure] = useState<string>();
  const content = useRef<HTMLElement | null>(null);
  const known = isLanguage(language) ? language : undefined;
  const delivered = translation?.target === target ? translation : undefined;
  const text = fetched?.target === target ? fetched : delivered ?? finishedTranslation({ id,body,kind },target);
  const packet = [id,body,kind,target].join("\0");
  const failed = failure === packet;
  // The author's language settles it. Otherwise the provider decides and says so.
  const needed = language !== target && !text;

  useEffect(()=>{
    if (delivered) rememberTranslation({ id,body,kind },delivered);
  },[id,body,kind,delivered]);

  useEffect(()=>{
    if (!prefs.automatic || !needed || !content.current || !("IntersectionObserver" in window)) return;
    const item={ id,body,kind };
    let active=true;
    let timer:ReturnType<typeof setTimeout> | undefined;
    const run=(attempt:number)=>void getTranslation(item,{ source:known,target }).then(result=>{
      if (active) { setFetched(result); setFailure(undefined); }
    }).catch(error=>{
      if (!active) return;
      // The server spaces retries further apart each time. Keep following it, and offer a manual retry once the first has not helped.
      const wait=error instanceof TranslationDelay ? error.retryAfter : 15*2**attempt;
      if (wait<=900 && attempt<6) timer=setTimeout(()=>run(attempt+1),wait*1000+Math.random()*1500);
      if (attempt) setFailure(packet);
    });
    // Cover the loaded page, so scrolling never meets an untranslated joke. Later pages wait until they load.
    const observer=new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      run(0);
    },{ root:content.current.closest(".feed-scroll"),rootMargin:"4000px 0px" });
    observer.observe(content.current);
    return ()=>{ active=false; clearTimeout(timer); observer.disconnect(); };
  },[id,body,kind,known,target,packet,needed,prefs.automatic]);

  const different = text && text.source !== target && text.value.trim() !== body.trim() ? text : undefined;
  const translated = !original && (prefs.automatic || fetched) ? different : undefined;
  const canRequest = !translated && language !== target && (!!different || !text && (!prefs.automatic || failed));

  async function translate() {
    if (busy) return;
    if (different) { setFetched(different); setOriginal(false); return; }
    setBusy(true);
    setFailure(undefined);
    setStatus("Preparing translation…");
    try {
      const result = await getTranslation({ id,body,kind },{ source:known,target });
      setFetched(result);
      setOriginal(false);
      setStatus(result.source === target ? t("Already in {language}.").replace("{language}",name(target)) : "");
    } catch (error) {
      setFailure(packet);
      setStatus(error instanceof Error ? error.message : "Translation is unavailable.");
    } finally { setBusy(false); }
  }

  const shownIn=translated?.target ?? language ?? text?.source;
  const label={dir:"auto",lang:shownIn};
  const value=translated?.value ?? body;
  const long=kind === "post" && !whole && isLong(value);
  useEffect(()=>{ onShown?.({ body:value,language:shownIn }); },[onShown,value,shownIn]);
  return <>
    {href ? <a ref={element=>{content.current=element;}} href={href} {...label}>{value}</a> :
      <p ref={element=>{content.current=element;}} className={kind === "post" ? "post-body"+(long && !expanded ? " clamped" : "") : "reply-text"} {...label}>{value}</p>}
    {long && <button className="plain read-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{t(expanded ? "Show less" : "Read more")}</button>}
    {(translated || canRequest || status) && <div className="translation-actions">
      {translated ? <button className="plain" title={t("Translated from {language}").replace("{language}",name(translated.source))} onClick={() => setOriginal(true)}>{t("View original")}</button> :
      <>{canRequest && <button className="plain" disabled={busy} onClick={() => void translate()}>{failed ? t("Retry translation") : t("Translate to {language}").replace("{language}",name(target))}</button>}</>}
      {status && <span role="status">{t(status)}</span>}
    </div>}
  </>;
}
