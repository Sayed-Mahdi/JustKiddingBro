"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { AuthorFlag } from "../author-flag";
import { reportReasons } from "../../lib/brand";
import { countryName } from "../../lib/world";

// An internal tool, kept in English on purpose.
type Event = { id:number; decision:string; note:string; rule:string | null; auto:boolean; created:number };
type Item = { kind:"post" | "comment"; id:string; post:string; body:string; hidden:boolean; held:boolean; created:number; edited:number | null; challenge:boolean; country:string | null; history:Event[];
  author:{ code:string; jokes:number; replies:number; removed:number; restriction:{ id:string; until:number | null } | null } };
type Open = Item & { reports:number; reasons:string[]; signals:string[]; since:number };
type Appeal = { kind:"post" | "comment" | "guest"; id:string; message:string; created:number; code:string; content:Item | null };
type Restriction = { id:string; code:string; rule:string; created:number; until:number | null };
type Evidence = { id:string; kind:string; item:string; body:string; posted:number; code:string; country:string | null; note:string; created:number; expires:number };
type Entry = Event & { kind:string; item:string };
type State = { verified:boolean; total:number; open:Open[]; appeals:Appeal[]; restrictions:Restriction[]; evidence:Evidence[]; screening:{ checked:number; missed:number }; history:Entry[]; older:boolean };
type Page = { items:Item[]; more:boolean; countries:string[] };
type Decide = (input: Record<string,unknown>) => Promise<boolean>;

async function call(body?: Record<string,unknown>, query = "") {
  const response = await fetch("/api/staff"+query,body ? { method:"POST",headers:{ "Content-Type":"application/json" },body:JSON.stringify(body) } : { cache:"no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
const when = (time: number) => new Date(time).toLocaleString("en",{ dateStyle:"medium",timeStyle:"short" });
const decisionNames: Record<string,string> = { hide:"Hidden",confirm:"Kept hidden",keep:"Kept visible",restore:"Restored",erase:"Deleted for good",uphold:"Appeal turned down",restrict:"Guest restricted",lift:"Restriction lifted",preserve:"Evidence copy saved" };
const signalName = (signal: string) => signal.replace("pattern:","wording: ").replace("ai:","AI: ");
const country = (code: string | null) => code ? <span className="author-label"><AuthorFlag country={code} /> {countryName(code)}</span> : <span>Not shared</span>;
const ending = (until: number | null) => until ? "until "+when(until) : "until lifted";

function RuleSelect({ value, set }: { value: string; set: (value: string) => void }) {
  return <select aria-label="Rule" value={value} onChange={event => set(event.target.value)}>
    <option value="">Rule it breaks…</option>{reportReasons.map(reason => <option key={reason}>{reason}</option>)}</select>;
}

function Review({ item, decide, appealed = false, reviewing = false, children }: { item: Item; decide: Decide; appealed?: boolean; reviewing?: boolean; children?: ReactNode }) {
  const [note,setNote] = useState("");
  const [rule,setRule] = useState("");
  const [days,setDays] = useState("7");
  const send = async (decision: string, extra = {}) => {
    if (await decide({ kind:item.kind,id:item.id,decision,note,...(rule ? { rule } : {}),...extra })) { setNote(""); setRule(""); }
  };
  const ready = !!note.trim();
  const { author } = item;
  return <article className="post">
    <div className="post-meta">
      <strong>{item.kind === "comment" ? "Reply" : item.challenge ? "Challenge joke" : "Joke"}</strong>
      <span>{item.held ? "Held automatically" : item.hidden ? "Hidden" : "Visible"}</span>
      {country(item.country)}
      <time dateTime={new Date(item.created).toISOString()}>{when(item.created)}</time>{item.edited && <span>Edited {when(item.edited)}</span>}
      <a href={"/p/"+item.post}>Open thread</a>
    </div>
    <p className="post-body" dir="auto">{item.body || "No text kept."}</p>
    {children}
    <p className="muted">Guest {author.code} · {author.jokes} jokes · {author.replies} replies · {author.removed} removed{author.restriction && " · restricted "+ending(author.restriction.until)}</p>
    {!!item.history.length && <details><summary>History ({item.history.length})</summary>{item.history.map(event => <p className="muted" key={event.id}><Line event={event} /></p>)}</details>}
    {item.body && <div className="inline-actions staff-actions">
      <input aria-label="Reason for this decision" placeholder="Reason for this decision" maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
      <RuleSelect value={rule} set={setRule} />
      {item.hidden ? <>
        <button className="primary" disabled={!ready} onClick={() => void send("restore")}>Restore</button>
        {appealed ? <button className="plain" disabled={!ready} onClick={() => void send("uphold")}>Turn down appeal</button>
          : <>{(item.held || reviewing) && <button className="plain" disabled={!ready} onClick={() => void send("confirm")}>Keep hidden</button>}
            <button className="plain" disabled={!ready} onClick={() => { if (confirm("Delete this text for good? It cannot be restored.")) void send("erase"); }}>Delete for good</button></>}
      </> : <>
        <button className="primary" disabled={!ready || !rule} onClick={() => void send("hide")}>Hide</button>
        {reviewing && <button className="plain" disabled={!ready} onClick={() => void send("keep")}>Keep visible</button>}
      </>}
      <button className="plain" disabled={!ready} onClick={() => void send("preserve")}>Save evidence copy</button>
      {!author.restriction && <span>
        <select aria-label="Restriction length" value={days} onChange={event => setDays(event.target.value)}><option value="1">1 day</option><option value="7">7 days</option><option value="30">30 days</option><option value="0">Until lifted</option></select>
        <button className="plain" disabled={!ready || !rule} onClick={() => void send("restrict",{ days:Number(days) })}>Restrict guest</button></span>}
    </div>}
  </article>;
}

const Line = ({ event }: { event: Event }) => <>{when(event.created)} · {decisionNames[event.decision] ?? event.decision}{event.auto && " automatically"}{event.rule && " · "+event.rule} · {event.note}</>;

function RestrictionActions({ id, decide, appealed = false }: { id: string; decide: Decide; appealed?: boolean }) {
  const [note,setNote] = useState("");
  return <div className="inline-actions staff-actions">
    <input aria-label="Reason for this decision" placeholder="Reason for this decision" maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
    <button className="primary" disabled={!note.trim()} onClick={() => void decide({ kind:"guest",id,decision:"lift",note })}>Lift restriction</button>
    {appealed && <button className="plain" disabled={!note.trim()} onClick={() => void decide({ kind:"guest",id,decision:"uphold",note })}>Turn down appeal</button>}
  </div>;
}

const everything = { country:"",status:"",kind:"" };

export function StaffQueue() {
  const [state,setState] = useState<Partial<State>>();
  const [page,setPage] = useState<Page>();
  const [filters,setFilters] = useState(everything);
  const [found,setFound] = useState<Item[]>();
  const [find,setFind] = useState("");
  const [key,setKey] = useState("");
  const [code,setCode] = useState("");
  const [message,setMessage] = useState("");
  const attempt = useCallback(async (run: () => Promise<void>) => {
    try { setMessage(""); await run(); return true; } catch (error) { setMessage(error instanceof Error ? error.message : "The request could not be completed."); return false; }
  },[]);
  const browse = useCallback(async (next: typeof everything, before?: number): Promise<Page> =>
    call(undefined,"?"+new URLSearchParams({ browse:"1",...next,...(before ? { before:String(before) } : {}) })),[]);
  const load = useCallback(async () => {
    const next: State = await call();
    setState(next);
    setPage(next.verified ? await browse(filters) : undefined);
  },[browse,filters]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => void attempt(load));
    return () => cancelAnimationFrame(frame);
  },[load,attempt]);
  const search = async () => setFound(find.trim() ? (await call(undefined,"?find="+encodeURIComponent(find.trim()))).found : undefined);
  const decide: Decide = input => attempt(async () => {
    const { paused } = await call({ action:"decide",...input });
    await load();
    if (found) await search();
    if (paused) setMessage("Third removal in 30 days. This guest is now paused for 7 days.");
  });
  async function verify(event: FormEvent) {
    event.preventDefault();
    await attempt(async () => { await call({ action:"sign-in",key,code }); setCode(""); setKey(""); await load(); });
  }
  const filter = (name: keyof typeof everything) => (event: { target: { value: string } }) => setFilters({ ...filters,[name]:event.target.value });
  return <main className="shell staff"><section className="main-column">
    <h1 className="page-title">Staff review</h1>
    {message && <p role="alert" className="notice error">{message}</p>}
    {state && !state.verified && <form className="settings" onSubmit={verify}>
      <label>Staff key <input type="password" autoComplete="current-password" required value={key} onChange={event => setKey(event.target.value)} /></label>
      <label>Six-digit code <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required value={code} onChange={event => setCode(event.target.value)} /></label>
      <button className="primary">Sign in</button>
    </form>}
    {state?.verified && <>
      <button className="plain" onClick={() => void attempt(async () => { await call({ action:"sign-out" }); setFound(undefined); await load(); })}>Sign out</button>
      <p className="muted">AI checks today: {state.screening!.checked} done, {state.screening!.missed} skipped. Wording checks and reports cover everything.</p>

      <h2>To review ({state.total})</h2>
      {state.open!.map(item => <Review key={item.kind+item.id} item={item} decide={decide} reviewing>
        <p className="muted">{[item.reports ? `${item.reports} ${item.reports === 1 ? "report" : "reports"} · ${item.reasons.join(", ")}` : "",item.signals.map(signalName).join(", ")].filter(Boolean).join(" · ")} · since {when(item.since)}
          {!!item.reports && !!item.edited && item.edited>item.since && " · edited after it was reported"}</p></Review>)}
      {!state.open!.length && <p className="empty">Nothing to review.</p>}

      <h2>Appeals ({state.appeals!.length})</h2>
      {state.appeals!.map(appeal => {
        const words = <p dir="auto"><strong>Appeal, {when(appeal.created)}:</strong> {appeal.message}</p>;
        return appeal.kind === "guest" ? <article className="post" key={appeal.id}><div className="post-meta">Guest {appeal.code} asks to lift their restriction</div>{words}<RestrictionActions id={appeal.id} decide={decide} appealed /></article>
          : appeal.content && <Review key={appeal.id} item={appeal.content} decide={decide} appealed>{words}</Review>;
      })}
      {!state.appeals!.length && <p className="empty">No open appeals.</p>}

      <h2>All content</h2>
      <div className="staff-actions">
        <select aria-label="Country" value={filters.country} onChange={filter("country")}><option value="">All countries</option><option value="none">Not shared</option>
          {[...page?.countries ?? []].sort((a,b) => countryName(a).localeCompare(countryName(b))).map(item => <option key={item} value={item}>{countryName(item)}</option>)}</select>
        <select aria-label="Status" value={filters.status} onChange={filter("status")}><option value="">Any status</option><option value="visible">Visible</option><option value="hidden">Hidden</option></select>
        <select aria-label="Type" value={filters.kind} onChange={filter("kind")}><option value="">Jokes and replies</option><option value="post">Jokes</option><option value="comment">Replies</option></select>
      </div>
      <form className="staff-actions" onSubmit={event => { event.preventDefault(); void attempt(search); }}>
        <input aria-label="Find by link or ID" placeholder="Find by link or ID" value={find} onChange={event => setFind(event.target.value)} /><button className="plain">Find</button>
        {found && <button type="button" className="plain" onClick={() => { setFound(undefined); setFind(""); }}>Show all</button>}
      </form>
      {(found ?? page?.items)?.map(item => <Review key={item.kind+item.id} item={item} decide={decide} />)}
      {page && !(found ?? page.items).length && <p className="empty">Nothing matches.</p>}
      {!found && page?.more && <button className="plain" onClick={() => void attempt(async () => {
        const next = await browse(filters,page.items.at(-1)!.created);
        setPage({ ...next,items:[...page.items,...next.items] });
      })}>Load more</button>}

      <h2>Restricted guests ({state.restrictions!.length})</h2>
      {state.restrictions!.map(item => <article className="post" key={item.id}><p>Guest {item.code} · {item.rule} · since {when(item.created)}, {ending(item.until)}</p><RestrictionActions id={item.id} decide={decide} /></article>)}

      {!!state.evidence!.length && <><h2>Evidence copies ({state.evidence!.length})</h2>
        {state.evidence!.map(item => <details className="post" key={item.id}><summary>{item.kind === "post" ? "Joke" : "Reply"} from guest {item.code} · saved {when(item.created)}, kept until {when(item.expires)}</summary>
          <p className="post-body" dir="auto">{item.body}</p><p className="muted">Posted {new Date(item.posted).toISOString()} · {item.country ? countryName(item.country) : "Not shared"} · ID {item.item} · {item.note}</p></details>)}</>}

      <h2>History</h2>
      {state.history!.map(event => <p className="muted" key={event.id}><Line event={event} />{event.kind !== "guest" && <> · <button className="plain" onClick={() => { setFind(event.item); void attempt(async () => setFound((await call(undefined,"?find="+event.item)).found)); }}>Show</button></>}</p>)}
      {state.older && <button className="plain" onClick={() => void attempt(async () => {
        const next = await call(undefined,"?before="+state.history!.at(-1)!.id);
        setState({ ...state,history:[...state.history!,...next.history],older:next.older });
      })}>Older decisions</button>}
    </>}
  </section></main>;
}
