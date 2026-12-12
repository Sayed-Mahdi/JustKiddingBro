"use client";

import { useInterface, useText } from "../lib/i18n";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import Globe, { CountryFlag, countryStats } from "./globe";
import { countryName, isLanguage, languages } from "../lib/world";
import type { Language, WorldActivity } from "../lib/world";
import { finishedTranslation, getTranslation, rememberTranslation, TranslationDelay } from "../lib/translation";
import type { CachedTranslation } from "../lib/model";
import { interfaceLanguages, type InterfaceLocale } from "../lib/interface-locale";
import type { ContentKind, Result } from "../lib/translation";

export type Preferences = { language: InterfaceLocale; fallback: boolean; automatic: boolean };
export const defaults: Preferences = { language: "en", fallback: true, automatic: true };

export function readPreferences(): Preferences {
  try {
    const stored = JSON.parse(localStorage.getItem("nobio-world") ?? "null");
    if (!stored) return defaults;
    return {
      language: defaults.language,
      automatic: stored.automatic !== false,
      fallback: stored.fallback !== false,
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
      <label className="check-setting"><input type="checkbox" checked={prefs.fallback} onChange={event => save({ ...prefs, fallback: event.target.checked })} /> {t("Allow server translation for faster results")}</label>
      {prefs.fallback && <small>{t("The server provider can receive visible public jokes and replies when automatic translation is on.")}</small>}
    </div>}
  </Panel>;
}

function WorldView({ hosted }: { hosted: boolean }) {
  const t = useText();
  const { language } = useInterface();
  const metric = (value: number | null) => value === null ? t("Not enough activity yet") : value.toLocaleString(language) + "+";
  const [data,setData] = useState<WorldActivity>();
  const [failed,setFailed] = useState(false);
  const [selected,setSelected] = useState<string>();
  const [activeOnly,setActiveOnly] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      try {
        const response = await fetch("/api/world", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("Unavailable");
        setData(await response.json());
        setFailed(false);
      } catch { if (!controller.signal.aborted) setFailed(true); }
    }
    void refresh();
    const timer = setInterval(refresh,15000);
    return () => { controller.abort(); clearInterval(timer); };
  },[]);
  const activeRegions = data?.regions.filter(row => row.active !== null) ?? [];
  const highlight = data?.regions.find(row => row.country === selected);
  return <>
    <div className="world-hero">
      <div className="world-lede">
        <strong>{t("The world is laughing.")}</strong>
        <p>{t(hosted ? "Privacy-filtered community activity" : "Local development activity")}</p>

      </div>
      <div className="globe-filters" role="group" aria-label={t("Country flags")}>
        <button type="button" aria-pressed={!activeOnly} onClick={() => setActiveOnly(false)}>{t("All Countries")}</button>
        <button type="button" aria-pressed={activeOnly} onClick={() => {
          setActiveOnly(true);
          if (!activeRegions.some(region => region.country === selected)) setSelected(undefined);
        }}>{t("Active Countries")}</button>
      </div>
      <Globe regions={data?.regions ?? []} activeOnly={activeOnly} selected={selected} onSelect={setSelected} />
      <p className="globe-hint">{t("Muted countries show geography. Brighter countries have qualifying activity. Select a country or zoom in for detail.")}</p>
    </div>
    {selected && <p className="country-selection" role="status">
      <CountryFlag code={selected} /><span><strong>{countryName(selected,language)}</strong> · {countryStats(highlight,t,language)}</span>
    </p>}
    {failed ? <p className="world-note" role="status">{t("Activity is temporarily unavailable.")}</p> : !data ? <p className="world-note" role="status">{t("Loading activity…")}</p> : <>
      <div className="world-metrics">
        <div><strong className={data.active === null ? "world-metric-empty" : undefined}>{metric(data.active)}</strong><span>{t("Active guests")}</span></div>
        <div><strong>{data.activeCountries.toLocaleString(language)}</strong><span>{t("Reported active countries")}</span></div>
        <div><strong className={data.jokes == null ? "world-metric-empty" : undefined}>{metric(data.jokes ?? null)}</strong><span>{t("Jokes published · 24h")}</span></div>
        <div><strong className={data.laughs == null ? "world-metric-empty" : undefined}>{metric(data.laughs ?? null)}</strong><span>{t("Eligible laughs · 24h")}</span></div>
      </div>
      <p className="world-note">{t("Last 30 minutes, updated in one-minute buckets. Country counts are approximate, rounded down in fives and shown only when enough guests participate.")}</p>
      {data.regions.length ? <div className="world-table"><table>
        <caption>{t("Activity by country")}</caption>
        <thead><tr><th scope="col">{t("Country")}</th><th scope="col">{t("Active")}</th><th scope="col">{t("Joined · 24h")}</th><th scope="col">{t("Jokes · 24h")}</th></tr></thead>
        <tbody>{data.regions.map(row => <tr key={row.country}><th scope="row"><button className="plain" aria-pressed={selected === row.country} onClick={() => setSelected(row.country)}>{countryName(row.country,language)}</button></th><td>{metric(row.active)}</td><td>{metric(row.joins)}</td><td>{metric(row.posts)}</td></tr>)}</tbody>
      </table></div> : <p className="world-note">{t("No country has enough activity to display yet.")}</p>}
    </>}
  </>;
}

export function WorldControl({ hosted }: { hosted: boolean }) {
  const t = useText();
  return <Panel label={t("World activity")} icon={<Image src="/world/globe-static.png" width={22} height={22} alt="" className="globe-thumbnail" />}>
    {() => <WorldView hosted={hosted} />}
  </Panel>;
}

export function ContentText({ id, body, language, kind, prefs, href, translation }: {
  id: string; body: string; language?: string | null; kind: ContentKind; prefs: Preferences; href?: string; translation?: CachedTranslation;
}) {
  const t = useText();
  const name = useLanguageNames();
  const target = prefs.language;
  const [source,setSource] = useState<Language | "">("");
  const [original,setOriginal] = useState(false);
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const [fetched,setFetched] = useState<Result>();
  const [failure,setFailure] = useState<string>();
  const content = useRef<HTMLElement | null>(null);
  const known = source || (isLanguage(language) ? language : undefined);
  const delivered = translation?.target === target ? translation : undefined;
  const text = fetched?.target === target ? fetched : delivered ?? finishedTranslation({ id,body,kind },target);
  const packet = [id,body,kind,target,prefs.fallback].join("\0");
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
    const run=(attempt:number)=>void getTranslation(item,{ source:known,target,fallback:prefs.fallback }).then(result=>{
      if (active) { setFetched(result); setFailure(undefined); }
    }).catch(error=>{
      if (!active) return;
      if (error instanceof TranslationDelay && error.retryAfter<=90 && attempt<2) {
        timer=setTimeout(()=>run(attempt+1),error.retryAfter*1000+Math.random()*1500);
      } else setFailure(packet);
    });
    // Start just before a card scrolls into view.
    const observer=new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      run(0);
    },{ root:content.current.closest(".feed-scroll"),rootMargin:"500px 0px" });
    observer.observe(content.current);
    return ()=>{ active=false; clearTimeout(timer); observer.disconnect(); };
  },[id,body,kind,known,target,packet,needed,prefs.automatic,prefs.fallback]);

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
      const result = await getTranslation({ id,body,kind },{ source:known,target,fallback:prefs.fallback });
      setFetched(result);
      setOriginal(false);
      setStatus(result.source === target ? t("Already in {language}.").replace("{language}",name(target)) : "");
    } catch (error) {
      setFailure(packet);
      setStatus(error instanceof Error ? error.message : "Translation is unavailable.");
    } finally { setBusy(false); }
  }

  const label={dir:"auto",lang:translated?.target ?? language ?? text?.source};
  const value=translated?.value ?? body;
  return <>
    {href ? <a ref={element=>{content.current=element;}} href={href} {...label}>{value}</a> :
      <p ref={element=>{content.current=element;}} className={kind === "post" ? "post-body" : "reply-text"} {...label}>{value}</p>}
    {(translated || canRequest || status) && <div className="translation-actions">
      {translated ? <><span>{t("Translated from")} {name(translated.source)}</span> <button className="plain" onClick={() => setOriginal(true)}>{t("View original")}</button></> :
      <>{canRequest && <button className="plain" disabled={busy} onClick={() => void translate()}>{failed ? t("Retry translation") : t("Translate to")+" "+name(target)}</button>}
        {failed && !prefs.fallback && <label>{t("Original language")} <select value={source} onChange={event => { setSource(event.target.value as Language | ""); setStatus(""); setFailure(undefined); }}>
          <option value="">{t("Detect automatically")}</option><LanguageOptions />
        </select></label>}</>}
      {status && <span role="status">{t(status)}</span>}
    </div>}
  </>;
}
