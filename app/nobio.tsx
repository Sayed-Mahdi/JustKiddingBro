"use client";

import { useInterface, useText } from "../lib/i18n";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent, ReactNode } from "react";
import { defaults, LanguageOptions, LanguageSettings, ContentText, type Shown, preferencesVersion, readPreferences, WorldControl } from "./world-controls";
import type { Preferences } from "./world-controls";
import { brand, challengePrefix, reportReasons } from "../lib/brand";
import { AuthorFlag } from "./author-flag";
import { useFeedPages } from "./feed-pages";
import { isCountry, authorIdentity, countryName } from "../lib/world";
import { isLanguage } from "../lib/world";
import type { Language } from "../lib/world";
import { countWords, feedFilters, jokeCharacters, jokeWords } from "../lib/comedy";
import { ReactionControl } from "./reactions";
import type { FeedFilter, Reaction } from "../lib/comedy";
import { Mascot } from "./mascot";
import { isInterfaceLocale, linkedLocale } from "../lib/interface-locale";
import { download, jokeCardFile, sharesPictures, type CardFormat } from "../lib/joke-card";
import { turnstileToken } from "../lib/turnstile";
import { PrivateSettings } from "./private-settings";
import { Decisions } from "./decisions";
import { Account } from "./account";
import { Logo, ShareMenu, xPost } from "./share-menu";
import type { Comment, Post, Pulse, Snapshot } from "../lib/model";

type View = "Feed" | "The Pulse" | "My Space";
// Comments are hidden for now, and nothing is deleted. Build with NEXT_PUBLIC_COMMENTS=on to bring them back. The browser tests do.
const commentsOn = process.env.NEXT_PUBLIC_COMMENTS === "on";
type Tab = "Jokes" | "Laughs" | "Replies" | "Bookmarks" | "Notifications" | "Received" | "Pulse" | "Settings";
type IconName = "feed" | "pulse" | "space" | "moon" | "laugh" | "reply" | "share" | "bookmark" | "flag" | "arrow" | "lock";
const icons: Record<IconName,string> = {
  feed: "M4 5h16M4 12h16M4 19h10", pulse: "M2 12h5l3-7 4 14 3-7h5", space: "M4 11 12 4l8 7v9H4z M9 20v-6h6v6",
  moon: "M20.8 14.2A9 9 0 0 1 9.8 3.2a9 9 0 1 0 11 11Z", laugh: "M6 8l2-1 2 1m4 0 2-1 2 1M6 12h12v1a6 6 0 0 1-12 0zM12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20z",
  reply: "M21 11a9 9 0 0 1-9 9H4l1.6-4.2A9 9 0 1 1 21 11Z", share: "M12 16V3m-5 5 5-5 5 5M5 13v8h14v-8",
  bookmark: "M6 3h12v18l-6-4-6 4z", flag: "M5 22V3m0 1c5-5 9 5 14 0v11c-5 5-9-5-14 0",
  arrow: "M4 12h16m-6-6 6 6-6 6", lock: "M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z",
};
function Icon({ name }: { name: IconName }) {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>;
}
const isSample = (id: string) => process.env.NODE_ENV === "development" && id.startsWith("fc80b200-2cd0-4ae9-b2f6-");
const ranges: Pulse[] = ["Daily","Weekly","All time"];
const tabs: Tab[] = ["Jokes","Laughs","Replies","Bookmarks","Notifications","Received","Pulse","Settings"];
const emptyActivity: Record<Tab,string> = {
  Jokes: "Your jokes will show up here after you post.",
  Laughs: "Jokes you laugh at will show up here.",
  Replies: "Your replies will show up here.",
  Bookmarks: "Nothing saved yet. Your comedy collection awaits.",
  Notifications: "Apparently, the internet is taking a nap.",
  Received: "No reactions to your jokes yet.",
  Pulse: "No Pulse appearances yet.",
  Settings: "",
};
const navigation: { label: View; icon: IconName }[] = [{ label: "Feed", icon: "feed" }, { label: "The Pulse", icon: "pulse" }, { label: "My Space", icon: "space" }];
const labels: Record<Pulse,string> = { Daily:"Today", Weekly:"This Week", "All time":"All Time" };
const date = (time: number, language: string) => new Date(time).toLocaleDateString(language,{ month: "short", day: "numeric" });
// `reader` is the query that says which language the app is in and whether jokes should arrive translated.
async function request(options?: RequestInit, focus?: string, reader = "") {
  const query = [focus && new URLSearchParams({ post:focus }),reader].filter(Boolean).join("&");
  const response = await fetch("/api/nobio" + (query && "?"+query), { cache: "no-store", ...options });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error ?? "Could not connect."),{ status:response.status });
  return data;
}
function send(action: Record<string,unknown>, reader?: string) {
  return request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(action) },undefined,reader);
}

export default function NoBio({ focus, hosted = false, fixtures = false }: { focus?: string; hosted?: boolean; fixtures?: boolean }) {
  const t = useText();
  const { language, setLanguage } = useInterface();
  const router = useRouter();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [view, setView] = useState<View>("Feed");
  const [tab, setTab] = useState<Tab>("Jokes");
  const [range, setRange] = useState<Pulse>("Daily");
  const [dark, setDark] = useState(() => typeof window !== "undefined" && window.localStorage.getItem("nobio-theme") === "dark");
  const [draft, setDraft] = useState("");
  const [filter,setFilter] = useState<FeedFilter | "Surprise Me">("Latest");
  const [challengeView,setChallengeView] = useState(false);
  const [random,setRandom] = useState<Post | null>(null);
  const [errorState,setErrorState] = useState(false);
  const [posted,setPosted] = useState(false);
  const [storedPrefs, setPrefs] = useState<Preferences>(defaults);
  const prefs={...storedPrefs,language};
  const [preferencesReady, setPreferencesReady] = useState(false);
  const reader = new URLSearchParams({ lang:language,...(prefs.automatic ? { translate:language } : {}) }).toString();
  const { current:feedPage,scroller:feedScroller,end:feedEnd,refresh:refreshFeed,remove:removeFeedPost,more:loadMore } = useFeedPages(!preferencesReady || view !== "Feed" || focus || filter === "Surprise Me" && !challengeView
    ? null : challengeView ? "Challenge" : filter as FeedFilter,reader);
  const [reminderDismissed,setReminderDismissed] = useState(false);
  const [countryChoice,setCountryChoice] = useState(false);
  const [switching,setSwitching] = useState<boolean | null>(null);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const stored = readPreferences();
      // A shared joke appears in the language it was shared in, even for readers who keep jokes in the original.
      setPrefs(focus && linkedLocale() ? { ...stored,automatic:true } : stored);
      try { setCountryChoice(localStorage.getItem("jkb-show-country") === "yes"); } catch {}
      try { setReminderDismissed(localStorage.getItem("nobio-recovery-reminder") === "dismissed"); } catch {}
      setPreferencesReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [focus]);
  function savePreferences(next: Preferences) {
    setPrefs(next);
    if (next.language !== language) setLanguage(next.language);
    try { localStorage.setItem("nobio-world", JSON.stringify({ ...next, interfaceVersion:1, version:preferencesVersion })); } catch {}
  }
  const session = snap?.session;
  const showRecoveryReminder = preferencesReady && !reminderDismissed && !!snap?.session &&
    !snap.recovery.key && !snap.recovery.email && !snap.recovery.google && (snap.mine.length + snap.laughed.length + snap.comments.length + snap.saved.length)>0;
  function openRecoverySettings() {
    setView("My Space");
    setTab("Settings");
  }
  function dismissRecoveryReminder() {
    setReminderDismissed(true);
    try { localStorage.setItem("nobio-recovery-reminder","dismissed"); } catch {}
  }
  // Off until the visitor turns it on. Before there is a guest session, the choice waits in this browser.
  const detected = snap?.detectedCountry ?? null;
  const showCountry = !!detected && (switching ?? (session ? !!snap?.countryPrivacy?.disclose : countryChoice));
  // The composer and My Space both come through here, so the browser and the guest session never disagree.
  async function toggleCountry(enabled: boolean, keepPrevious = true) {
    if (session) {
      setSwitching(enabled);
      const saved = await change({ action:"country-privacy",field:"disclose",enabled,keepPrevious });
      setSwitching(null);
      if (!saved) return false;
    }
    setCountryChoice(enabled);
    try { localStorage.setItem("jkb-show-country",enabled ? "yes" : "no"); } catch {}
    return true;
  }
  const aggregateCountry = snap?.countryPrivacy?.aggregate;
  useEffect(() => {
    if (!session || !preferencesReady) return;
    const controller = new AbortController();
    function update() {
      if (document.visibilityState !== "visible") return;
      void fetch("/api/world", {
        method: "POST", signal: controller.signal, headers: { "X-NoBio-Presence": "1" },
      }).catch(() => {});
    }
    update();
    const timer = setInterval(update,300000);
    document.addEventListener("visibilitychange",update);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange",update);
    };
  },[session,preferencesReady,aggregateCountry]);
  const [answer, setAnswer] = useState(false);
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!preferencesReady) return;
    let active = true;
    function load() {
      if (busy.current) return;
      request(undefined,focus,reader).then(next => {
        if (active && !busy.current) setSnap(next);
      })
        .catch(error => { if (active) setMessage(error.message); });
    }
    load();
    if (!focus && location.hash === "#recovery-settings") {
      requestAnimationFrame(()=>{
        setView("My Space"); setTab("Settings");
      });
    }
    if (!focus && location.hash === "#answer") {
      requestAnimationFrame(() => { setAnswer(true); composer.current?.focus(); });
    }
    window.addEventListener("focus",load);
    // The challenge changes at 00:00 UTC. Open pages follow within a minute, spread out so they do not all ask at once.
    const rollover = setTimeout(load,86400000-Date.now()%86400000+1000+Math.random()*60000);
    return () => { active = false; window.removeEventListener("focus",load); clearTimeout(rollover); };
  }, [focus,reader,preferencesReady]);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    window.localStorage.setItem("nobio-theme",dark ? "dark" : "light");
  }, [dark]);

  async function change(action: Record<string,unknown>, success?: string) {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setMessage(""); setPosted(false); setErrorState(false);
    try {
      if (!snap?.session) {
        async function startGuest() {
          const current: Snapshot = await request();
          if (!current.session) {
            const siteKey=current.recovery.captchaSiteKey;
            await send({ action:"session", ...(siteKey ? { captchaToken:await turnstileToken(siteKey,t,language) } : {}) });
          }
          // Also covers a first attempt that was cut off after the session began.
          if (countryChoice && current.detectedCountry && !current.countryPrivacy?.decided && action.action !== "country-privacy") await send({ action:"country-privacy",field:"disclose",enabled:true,keepPrevious:true });
        }
        if (navigator.locks) await navigator.locks.request("nobio-guest",startGuest);
        else await startGuest();
      }
      try { setSnap(await send(action,reader)); }
      catch (error) {
        const siteKey = snap?.recovery.captchaSiteKey;
        if (!siteKey || !(error instanceof Error) || !("status" in error) || error.status !== 428) throw error;
        setSnap(await send({ ...action,captchaToken:await turnstileToken(siteKey,t,language) },reader));
      }
      if (action.action === "post" || action.action === "country-privacy" && action.field === "disclose" && action.enabled === false) refreshFeed();
      if (action.action === "delete" && typeof action.post === "string") removeFeedPost(action.post);
      if (success) setMessage(success);
      return true;
    } catch (error) {
      setErrorState(true);
      setMessage(error instanceof Error ? error.message : "Well, that wasn’t funny. Try again.");
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function publish(event: FormEvent) {
    event.preventDefault();
    if (await change({ action: "post", body: draft, challenge: answer ? snap?.challenge.id : null }, "Your joke is out in the wild. Good luck, comedian.")) {
      setDraft(""); setAnswer(false); setPosted(true);
    }
  }
  const ranked = snap?.pulse[range] ?? [];
  const postById = (id: string) => snap?.posts.find(post => post.id === id);
  const cards = (posts: Post[]) => posts.map(post => <PostCard key={post.id} post={post} snap={snap!} change={change} tell={setMessage} pending={pending} initialOpen={post.id === focus} prefs={prefs} />);
  async function surprise() {
    setMessage(""); setErrorState(false); setPosted(false); setChallengeView(false);
    try {
      const response = await fetch("/api/nobio?random=1",{ cache:"no-store" });
      if (!response.ok) throw new Error("The comedy drawer is stuck. Try again.");
      const { id } = await response.json();
      const result: Snapshot | null = id ? await request(undefined,id,reader) : null;
      const joke = result?.posts.find(post=>post.id===id) ?? null;
      if (result) setSnap(result);
      setRandom(joke); setFilter("Surprise Me"); setView("Feed");
      if (!joke) setMessage("No community jokes to surprise you with yet.");
      requestAnimationFrame(() => document.getElementById("feed-heading")?.scrollIntoView({ block:"start" }));
    } catch(error) {
      setErrorState(true);
      setMessage(error instanceof Error ? error.message : "Well, that wasn’t funny. Try again.");
    }
  }
  function switchFilter(next: FeedFilter) {
    setChallengeView(false);
    setFilter(next);
    setRandom(null);
  }
  const trending = ranked.map(row=>postById(row.id)).filter((post): post is Post=>!!post);
  const isSurprise = filter === "Surprise Me" && !challengeView;
  const feed = isSurprise ? (random ? [postById(random.id)].filter((post): post is Post=>!!post) : []) :
    (feedPage?.posts ?? []).map(post => postById(post.id) ?? post);
  function navigate(label: View) {
    if (focus && label === "Feed") { router.push("/"); return; }
    setView(label);
  }
  // The scrollbar sits in the page margin, so jokes line up with the composer whatever its width.
  useEffect(() => {
    const feed = feedScroller.current;
    feed?.style.setProperty("--scrollbar",feed.offsetWidth-feed.clientWidth+"px");
  },[view,focus,feedScroller]);
  function leaveChallenge() {
    setAnswer(false);
    setChallengeView(false);
  }
  const reload = async () => setSnap(await request(undefined,undefined,reader));
  const account = snap && <Account key={String(snap.session)} session={snap.session} recovery={snap.recovery} language={language} refresh={reload} send={send} tell={text => { setErrorState(false); setPosted(false); setMessage(text); }} />;
  const pulsePanel = <section className="rail-card pulse-full" aria-label={t("Pulse rankings")}>
    <div className="rail-title"><Icon name="pulse" /><h2>{t("The Pulse")}</h2></div>
    <p className="muted">{t("Five spots for the jokes getting the most laughs.")}</p>
    <div className="segmented" aria-label={t("Ranking window")}>{ranges.map(item => <button key={item} aria-pressed={item === range} onClick={() => setRange(item)}>{t(labels[item])}</button>)}</div>
    <div>{trending.map((post,index) => <div className="pulse-result" key={post.id}>
      <div className="rank-heading"><span className="rank-number">{String(index+1).padStart(2,"0")}</span><span className="rank-score">{ranked[index].score.toLocaleString(language)} {t(ranked[index].score === 1 ? "laugh" : "laughs")}</span></div>
      {cards([post])}
    </div>)}</div>
    {!ranked.length && <p className="rail-empty">{t(snap ? "No laughs in this window yet." : "Loading rankings…")}</p>}
  </section>;

  return <>
    <a className="skip" href="#main">{t("Skip to content")}</a>
    <header className="masthead">
      <div className="mast-inner">
        <Link className="wordmark" href="/" aria-label={t("{brand} home").replace("{brand}",brand.name)}><Image src="/mascot/logo.webp" alt="" width={987} height={168} priority unoptimized /></Link>
        <nav aria-label={t("Main menu")}>{navigation.map(item => <button key={t(item.label)} aria-current={view === item.label ? "page" : undefined} onClick={() => navigate(item.label)}><Icon name={item.icon} /><span>{t(item.label)}</span></button>)}</nav>
        <div className="mast-controls"><LanguageSettings prefs={prefs} save={savePreferences} /><WorldControl /><button className="theme" suppressHydrationWarning aria-label={t("Toggle color mode")} onClick={() => setDark(!dark)}><Icon name="moon" /></button></div>
      </div>
    </header>
    <main id="main" className="shell">
      {!hosted && <p className="local-mode"><span /> {t(fixtures || snap?.posts.some(post => isSample(post.id)) ? "Local development · Includes labeled sample data" : "Local development · Shared on this machine only")}</p>}
      {message && <div className={errorState ? "notice error" : "notice"} role={errorState ? "alert" : "status"}>
        <Mascot mood={errorState ? "confused" : posted ? "celebrate" : "waiting"} size={42} />{t(message)}
        <button onClick={() => setMessage("")} aria-label={t("Dismiss message")}>×</button></div>}
      {showRecoveryReminder && <aside className="notice" aria-label={t("Recovery reminder")}>
        <p>{t("Keep your jokes and laughs. Set up optional recovery in case you clear your browser data.")}</p>
        <button className="plain" onClick={openRecoverySettings}>{t("Recovery settings")}</button>
        <button aria-label={t("Dismiss recovery reminder")} onClick={dismissRecoveryReminder}>×</button>
      </aside>}
      <div>
        <section className="main-column">
          {view === "Feed" && (focus ? <>
            <Link className="back" href="/">{t("← Back to the comedy feed")}</Link>
            <h1 className="page-title">{t(commentsOn ? "Joke & replies" : "Jokes")}</h1>
            {postById(focus) ? cards([postById(focus)!]) : <p className="empty">{t(snap ? "This joke is unavailable." : "Loading joke…")}</p>}
          </> : <>
            <form id="compose" className="composer" onSubmit={publish}>
              <h1 className="composer-title"><label htmlFor="joke">{t(answer ? "Your take on today’s challenge" : "Make a stranger laugh.")}</label></h1>
              {answer && <div className="answer-prompt"><span>{snap?.challenge.body}</span>
                <button type="button" className="plain" onClick={() => { setChallengeView(true); requestAnimationFrame(() => document.getElementById("feed-heading")?.scrollIntoView({ block:"nearest" })); }}>{t("Explore submissions")}</button>
                <button type="button" onClick={leaveChallenge} aria-label={t("Remove Daily Comedy Challenge")}>×</button></div>}
              <textarea ref={composer} id="joke" dir="auto" placeholder={t("Go on, make us laugh…")} maxLength={jokeCharacters} value={draft} onChange={event => { setDraft(event.target.value); }} required />
              <div className="composer-tools">
                <button className="plain" type="button" aria-pressed={answer} disabled={!snap} onClick={() => { if (answer) leaveChallenge(); else { setAnswer(true); composer.current?.focus(); } }}>{t("Challenge")}</button>
                <label className="check-setting composer-country"><input type="checkbox" checked={showCountry} disabled={!detected || pending} onChange={event => void toggleCountry(event.target.checked)} /> {t("Show my country")}</label>
                {snap && <AuthorLabel country={showCountry ? detected : null} />}
              </div>
              <div className="composer-actions"><small><Icon name="lock" /> {t("Public and anonymous")}</small><span className={countWords(draft)>jokeWords ? "warning" : undefined}>{t("{count}/{limit} words").replace("{count}",countWords(draft).toLocaleString(prefs.language)).replace("{limit}",jokeWords.toLocaleString(prefs.language))}</span><button className="primary" disabled={!snap || pending || !draft.trim() || countWords(draft)>jokeWords}>{t("Drop the joke 😂")}</button></div>
            </form>
            <div className="section-heading" id="feed-heading"><h2>{t(challengeView ? "Challenge submissions" : filter === "Surprise Me" ? "Surprise Me" : "Comedy Feed")}</h2>{challengeView && <button className="plain" onClick={()=>setChallengeView(false)}>{t("Back to feed")}</button>}</div>
            {<div className="feed-filters" aria-label={t("Comedy filters")}>{feedFilters.map(item => <button key={item} aria-pressed={!challengeView && filter === item} onClick={()=>switchFilter(item)}>{t(item)}</button>)}<button aria-pressed={isSurprise} onClick={()=>void surprise()}>{t("Surprise me")}</button></div>}
            {filter === "Surprise Me" && !challengeView && <button className="plain" onClick={()=>void surprise()}>{t("Surprise me again")}</button>}
            <div className="feed-scroll" ref={feedScroller} tabIndex={0} role="region" aria-label={t("Comedy Feed")}>
              {snap && feed.length ? cards(feed) : <div className="empty"><Mascot mood={snap ? "sleeping" : "waiting"} size={54} /><h3>
                {t(!snap || (!isSurprise && !feedPage) ? "Finding something worth laughing at…" :
                  feedPage?.error && !isSurprise ? "The feed is unavailable." : challengeView ? "No challenge submissions yet." :
                  filter === "Latest" || isSurprise ? "Nobody’s cracked a joke yet. Tough crowd." : "No jokes in this view yet.")}</h3></div>}
              {!isSurprise && feedPage?.next != null && <div className="feed-more" ref={feedEnd}>
                <button className="plain" type="button" onClick={loadMore}>{t(feedPage.error ? "Retry loading jokes" : "Load more jokes")}</button>
              </div>}
            </div>
          </>)}
          {view === "The Pulse" && <><h1 className="page-title">{t("The Pulse")}</h1>{pulsePanel}</>}
          {view === "My Space" && <>
            <h1 className="page-title">{t("My Space")}</h1><p className="muted">{t("Your private history of jokes, laughs, replies and bookmarks in this browser.")}</p>
            {!snap?.session && account}
            <div className="space-tabs" aria-label={t("Activity type")}>{tabs.filter(item => commentsOn || item !== "Replies").map(item => <button key={item} aria-pressed={item === tab} onClick={() => setTab(item)}>{t(item)}</button>)}</div>
            {(() => {
              if (!snap) return <p className="empty">{t("Loading activity…")}</p>;
              if (tab === "Settings") return <>{snap.session && account}<PrivateSettings session={snap.session} detectedCountry={snap.detectedCountry ?? null}
                countryPrivacy={{ aggregate:!!aggregateCountry,disclose:session ? !!snap.countryPrivacy?.disclose : countryChoice }}
                changeCountry={(field,enabled)=>field === "disclose" ? toggleCountry(enabled,false) : change({ action:"country-privacy",field,enabled })} prefs={prefs} save={savePreferences}
                refresh={reload} send={send} /></>;
              if (tab === "Received") return snap.received.length ? snap.received.map(item => <a className="activity" key={item.id} href={"/p/"+item.id}>{postById(item.id)?.body}<small>{item.count.toLocaleString(language)} {t(item.count === 1 ? "reaction" : "reactions")}</small></a>) : <p className="empty">{t(emptyActivity.Received)}</p>;
              if (tab === "Notifications" && snap.decisions.length && !snap.notifications.length) return <Decisions decisions={snap.decisions} change={change} pending={pending} />;
              const activity = tab === "Replies" ? snap.comments : tab === "Notifications" ? snap.notifications : tab === "Pulse" ? snap.appearances : null;
              if (activity) return activity.length ? <>{tab === "Notifications" && <Decisions decisions={snap.decisions} change={change} pending={pending} />}{activity.map(item => <a className="activity" key={item.id} href={"/p/"+item.post}>{tab === "Notifications" && <Mascot mood={item.id.startsWith("pulse-") ? "celebrate" : "crying"} size={30} />}{tab === "Replies" ? item.body : t(item.body)}<small>{date(item.created,language)}</small></a>)}</> : <p className="empty">{t(emptyActivity[tab])}</p>;
              const list = tab === "Jokes" ? snap.mine : tab === "Laughs" ? snap.laughed : snap.saved;
              const selected = list.map(postById).filter((post): post is Post => !!post);
              return selected.length ? cards(selected) : <p className="empty">{t(emptyActivity[tab])}</p>;
            })()}
          </>}
        </section>
        <footer><p className="rail-foot">{brand.name} <span>·</span> {t(brand.tagline)}<br /><a href="/privacy">{t("Privacy")}</a> · <a href="/terms">{t("Terms")}</a> · <a href="/guidelines">{t("Guidelines")}</a></p></footer>
      </div>
    </main>
  </>;
}

function AuthorLabel({ country }: { country?: string | null }) {
  const t = useText();
  const { language } = useInterface();
  const identity = authorIdentity(country,language);
  return <span className="author-label"><AuthorFlag country={identity.country} />
    {identity.country ? t("Someone from {country}").replace("{country}",identity.label.slice("Someone from ".length)) : t(identity.label)}</span>;
}

// The flag shows which culture inspired the story. It never says where an author is. A joke from no culture in particular (001, the world) carries our name.
function OriginalLabel({ country }: { country: string }) {
  const t = useText();
  const { language } = useInterface();
  return <span className="author-label original-label"><AuthorFlag country={isCountry(country) ? country : null} /><span>{isCountry(country) ? t("Inspired by {country}").replace("{country}",countryName(country,language)) : "JustKiddingBro"}</span></span>;
}

function PostCard({ post, snap, change, tell, pending, initialOpen, prefs }: {
  post: Post; snap: Snapshot; change: (action: Record<string,unknown>, success?: string) => Promise<boolean>;
  tell: (value: string) => void; pending: boolean; initialOpen: boolean; prefs: Preferences;
}) {
  const t = useText();
  const { language } = useInterface();
  const [open,setOpen] = useState(initialOpen);
  const [share,setShare] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  const [editing,setEditing] = useState(false);
  const [deleting,setDeleting] = useState(false);
  const [editText,setEditText] = useState(post.body);
  const [editLanguage,setEditLanguage] = useState<Language | "">(isLanguage(post.language) ? post.language : "");
  const [report,setReport] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const [reason,setReason] = useState("Harassment");
  const [replyAction,setReplyAction] = useState<{ id:string; kind:"report" | "delete" } | null>(null);
  const [parent,setParent] = useState<string | null>(null);
  const [reply,setReply] = useState("");
  const commentInput = useRef<HTMLTextAreaElement>(null);
  const reaction = snap.myReactions[post.id];
  const owned = snap.mine.includes(post.id);
  const house = post.comments.find(comment => comment.house && !comment.removed);
  // Shares carry the words on screen: the link, its preview and the pictures all use this text and language.
  const [shown,setShown] = useState<Shown>({ body:post.body });
  const shareLanguage = !shown.language ? language : isInterfaceLocale(shown.language) ? shown.language : "";
  const publicLink = () => new URL("/p/"+post.id+(shareLanguage && "?lang="+shareLanguage),window.location.origin).href;
  async function react(kind: Reaction) {
    await change({ action:"reaction",post:post.id,kind,active:reaction !== kind });
  }
  const shareCard = useRef<{ key: string; file: Promise<File | null>; ready?: File | null }>(null);
  const picture = (format: CardFormat) => jokeCardFile({ ...post,body:shown.body },format,t,language);
  function wideCard() {
    const key = [language,post.country,shown.body].join("\0");
    if (shareCard.current?.key === key && shareCard.current.ready !== null) return shareCard.current;
    const card: NonNullable<typeof shareCard.current> = { key,file:picture("wide").catch(() => null) };
    void card.file.then(file => { card.ready = file; });
    return shareCard.current = card;
  }
  // iOS opens the share sheet only straight after a tap, so the picture is drawn as soon as the joke is on screen.
  const prepareCard = useRef(() => {});
  useEffect(() => { prepareCard.current = () => void wideCard(); });
  useEffect(() => {
    if (!shareButton.current || !("IntersectionObserver" in window) || !sharesPictures()) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); prepareCard.current(); }
    });
    observer.observe(shareButton.current);
    return () => observer.disconnect();
  },[language,post.country,shown.body]);
  async function prepareLink() {
    // A translation made on this device is not on the server yet, and the preview needs it there.
    if (shown.language === language && shown.body !== post.body) await fetch("/api/translate",{ method:"POST",
      headers:{ "Content-Type":"application/json","X-NoBio-Translate":"1" },body:JSON.stringify({ target:language,items:[{ kind:"post",id:post.id }] }) });
    await fetch("/p/"+post.id+(shareLanguage && "."+shareLanguage)+".png");
  }
  function toggleShare() {
    if (!share) {
      // Both are ready by the time they are needed: the picture for the share sheet, and the one social sites fetch for the link.
      wideCard();
      if (process.env.NODE_ENV === "production") void prepareLink().catch(() => {});
    }
    setShare(!share);
  }
  async function card(format: CardFormat) {
    // An image cannot hold a link, so the link goes to the clipboard with it.
    const copied = navigator.clipboard?.writeText(publicLink()).then(() => true,() => false);
    try {
      download(await picture(format));
      if (await copied) tell("Image saved and joke link copied. Paste the link next to it.");
    } catch { tell("The joke card could not be made. Try again."); }
  }
  async function nativeShare() {
    // Some desktop browsers have no share sheet. Copying is the closest thing there.
    if (typeof navigator.share !== "function") return copy();
    const card = wideCard();
    const file = card.ready ?? await Promise.race([card.file,new Promise<null>(resolve => setTimeout(() => resolve(null),3500))]);
    try { await navigator.share(file && sharesPictures() ? { files:[file] } : { title:brand.name,url:publicLink() }); }
    catch(error) { if (!(error instanceof DOMException && error.name === "AbortError")) tell("Device sharing is unavailable. Try copying the link."); }
  }
  const saved = snap.saved.includes(post.id);
  const children = new Map<string | null,Comment[]>();
  for (const comment of post.comments) {
    const group = children.get(comment.parent) ?? [];
    group.push(comment);
    children.set(comment.parent,group);
  }
  const ownReplies = new Set(snap.comments.map(item => item.id));
  function reportForm(comment: string | null, close: () => void) {
    return <form className="inline-actions" onSubmit={async event => {
      event.preventDefault();
      if (await change({ action:"report",post:post.id,reason,...(comment ? { comment } : {}) },"Report sent for review.")) close();
    }}>
      <label>{t("Reason")} <select value={reason} onChange={event => setReason(event.target.value)}>{reportReasons.map(item => <option key={item} value={item}>{t(item)}</option>)}</select></label>
      <button className="primary" disabled={pending}>{t("Submit report")}</button>
      <button className="plain" type="button" onClick={close}>{t("Cancel")}</button>
    </form>;
  }
  function thread(id: string | null): ReactNode {
    return children.get(id)?.map(comment => <div key={comment.id} className="comment">
      {comment.removed ? <p>{t("Reply removed.")}</p> : <>
        <small>{comment.house ? <strong>JustKiddingBro</strong> : <AuthorLabel country={comment.country} />} · {date(comment.created,language)}</small>
        {comment.country && snap.comments.some(item => item.id === comment.id) && <button className="plain remove-country" disabled={pending}
          onClick={() => void change({ action:"remove-reply-country", post:post.id, comment:comment.id }, "Country removed from this reply.")}>{t("Remove country")}</button>}
        <ContentText id={comment.id} body={comment.body} kind="comment" language={comment.language} translation={comment.translation} prefs={prefs} />
      </>}
      {comment.depth < 4 && <button className="plain" onClick={() => { setParent(comment.id); commentInput.current?.focus(); }}>{t("Reply")}</button>}
      {!comment.removed && replyAction?.id !== comment.id && <button className="plain reply-tool" onClick={() => setReplyAction({ id:comment.id,kind:ownReplies.has(comment.id) ? "delete" : "report" })}>
        {t(ownReplies.has(comment.id) ? "Delete reply" : "Report")}</button>}
      {replyAction?.id === comment.id && replyAction.kind === "delete" && <div className="inline-actions">
        <button className="plain warning" disabled={pending} onClick={async () => {
          if (await change({ action:"delete-reply",post:post.id,comment:comment.id },"Reply deleted.")) setReplyAction(null);
        }}>{t("Confirm delete reply")}</button>
        <button className="plain" onClick={() => setReplyAction(null)}>{t("Cancel")}</button></div>}
      {replyAction?.id === comment.id && replyAction.kind === "report" && reportForm(comment.id,() => setReplyAction(null))}
      {thread(comment.id)}
    </div>);
  }
  async function addReply(event: FormEvent) {
    event.preventDefault();
    if (await change({ action: "comment", post: post.id, parent, body: reply })) { setReply(""); setParent(null); }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(publicLink());
      tell("Joke link copied.");
    } catch { tell("Clipboard unavailable. Open the joke link and copy it from the address bar."); }
  }
  return <article className="post">
    <div className="post-meta">{isSample(post.id) && <small className="challenge-tag">{t("Sample joke")}</small>}{post.inspired ? <OriginalLabel country={post.inspired} /> : <AuthorLabel country={post.country} />}<a href={"/p/"+post.id}>{date(post.created,language)}</a>
      {post.challenge?.startsWith(challengePrefix) && <small className="challenge-tag">{t("Daily Comedy Challenge")}</small>}
      {post.country && owned && <button className="plain" disabled={pending}
        onClick={() => void change({ action:"remove-country", post:post.id }, "Country removed from this joke.")}>{t("Remove country")}</button>}
      {post.reactions === 0 && !reaction && !owned && <button className="plain first-laugh" disabled={pending} onClick={() => void react("laugh")}>{t("Be the first to laugh 😂")}</button>}
    </div>
    {post.prompt && <p className="challenge-prompt" dir="auto">{post.prompt}</p>}
    {post.edited && <small className="post-edited">{t("Edited")}</small>}
    {editing ? <form className="post-edit" onSubmit={async event => {
      event.preventDefault();
      if (await change({ action:"edit",post:post.id,body:editText,language:editLanguage || null },"Joke updated.")) setEditing(false);
    }}>
      <textarea aria-label={t("Edit joke text")} maxLength={jokeCharacters} value={editText} onChange={event=>setEditText(event.target.value)} required />
      <label>{t("Joke language")} <select value={editLanguage} onChange={event=>setEditLanguage(event.target.value as Language | "")}><option value="">{t("Unspecified")}</option><LanguageOptions /></select></label>
      <div className="inline-actions"><button className="primary" disabled={pending || !editText.trim() || countWords(editText)>jokeWords}>{t("Save joke")}</button><button className="plain" type="button" onClick={()=>setEditing(false)}>{t("Cancel")}</button></div>
    </form> : <ContentText key={post.edited ?? post.id} id={post.id} body={post.body} language={post.language} translation={post.translation} kind="post"
      prefs={prefs} whole={initialOpen} onShown={setShown} />}
    <div className="post-actions">
      <ReactionControl reaction={reaction} count={post.reactions} disabled={pending || owned} react={react} />
      {commentsOn && <button aria-label={t("Replies")} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="reply" />{post.comments.filter(comment => !comment.house).length}</button>}
      <button className="share-trigger" ref={shareButton} aria-label={t("Share")} aria-expanded={share} onClick={toggleShare}><Icon name="share" /></button>
      <button aria-label={t(saved ? "Remove bookmark" : "Bookmark")} aria-pressed={saved} disabled={pending} onClick={() => void change({ action: "bookmark", post: post.id, active: !saved })}><Icon name="bookmark" /></button>

      <div className="post-end"><details className="post-menu" ref={menu}>
        <summary aria-label={t("More joke actions")} title={t("More joke actions")}>···</summary>
        <div className="post-menu-items">
          <button type="button" onClick={()=>{void copy();menu.current?.removeAttribute("open");}}>{t("Copy joke link")}</button>
          {owned && <>
            <button type="button" onClick={()=>{setEditText(post.body);setEditLanguage(isLanguage(post.language) ? post.language : "");setEditing(true);menu.current?.removeAttribute("open");}}>{t("Edit joke")}</button>
            <button type="button" className="warning" onClick={()=>{setDeleting(true);menu.current?.removeAttribute("open");}}>{t("Delete joke")}</button>
          </>}
          <button type="button" onClick={()=>{setReport(true);menu.current?.removeAttribute("open");}}>{t("Report")}</button>
        </div>
      </details>
      <a className="post-on-x" href={xPost(publicLink())} target="_blank" rel="noopener noreferrer" onPointerDown={() => { if (process.env.NODE_ENV === "production") void prepareLink().catch(() => {}); }}><Logo name="X" />{t("Post on X")}</a></div>
    </div>
    {/* Our own one-liner, signed with our name and left out of the reply count. */}
    {commentsOn && !open && house && <button className="plain house-comment" dir="auto" onClick={() => setOpen(true)}><strong>JustKiddingBro</strong> {house.translation?.value ?? house.body}</button>}
    {share && <ShareMenu link={publicLink()} trigger={shareButton} close={() => setShare(false)} copy={() => void copy()} send={() => void nativeShare()} save={format => void card(format)} />}
    {deleting && <div className="inline-actions">
      <button className="plain warning" disabled={pending} onClick={()=>void change({ action:"delete",post:post.id },"Joke deleted.")}>{t("Confirm delete joke")}</button>
      <button className="plain" onClick={()=>setDeleting(false)}>{t("Keep joke")}</button>
    </div>}
    {report && reportForm(null,() => setReport(false))}
    {commentsOn && open && <div className="thread">{thread(null)}<form onSubmit={addReply}>
      {parent && <div className="inline-actions">{t("Replying to a comment")} <button className="plain" type="button" onClick={() => setParent(null)}>{t("Cancel")}</button></div>}
      <textarea dir="auto" aria-label={t("Write a reply")} ref={commentInput} value={reply} maxLength={400} onChange={event => setReply(event.target.value)} placeholder={t("A comeback, a callback or a good riff…")} required />
      <button className="primary" disabled={pending || !reply.trim()}>{t("Post reply")}</button>
    </form></div>}
  </article>;
}
