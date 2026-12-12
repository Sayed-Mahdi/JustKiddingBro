"use client";

import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";

// An internal tool, kept in English on purpose.
type Item = { kind:"post" | "comment"; id:string; post:string; body:string; hidden:boolean };
type Open = Item & { reports:number; reasons:string[]; since:number };
type Recent = Item & { note:string; decided:number; decided_hide:boolean };
type State = { staff:boolean; verified:boolean; open?:Open[]; recent?:Recent[] };
type Factor = { enrolled:boolean; secret?:string; qr?:string };

async function call(body?: Record<string,unknown>) {
  const response = await fetch("/api/staff",body ? { method:"POST",headers:{ "Content-Type":"application/json" },body:JSON.stringify(body) } : { cache:"no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function Review({ item, decide, children }: { item: Item; decide: (item: Item, decision: string, note: string) => void; children: React.ReactNode }) {
  const [note,setNote] = useState("");
  return <article className="post">
    <div className="post-meta"><span>{item.kind === "post" ? "Joke" : "Reply"}{item.hidden && " · hidden"}</span><a href={"/p/"+item.post}>Open thread</a></div>
    <p className="post-body" dir="auto">{item.body || "Removed by its author."}</p>
    {children}
    {item.body && <div className="inline-actions">
      <input aria-label="Reason for this decision" placeholder="Reason for this decision" maxLength={500} value={note} onChange={event => setNote(event.target.value)} />
      {item.hidden ? <button className="primary" disabled={!note.trim()} onClick={() => decide(item,"restore",note)}>Restore</button> : <>
        <button className="primary" disabled={!note.trim()} onClick={() => decide(item,"hide",note)}>Hide</button>
        {"reports" in item && <button className="plain" disabled={!note.trim()} onClick={() => decide(item,"keep",note)}>Keep visible</button>}</>}
    </div>}
  </article>;
}

export function StaffQueue() {
  const [state,setState] = useState<State>();
  const [factor,setFactor] = useState<Factor>();
  const [code,setCode] = useState("");
  const [message,setMessage] = useState("");
  const attempt = useCallback(async (run: () => Promise<void>) => {
    try { setMessage(""); await run(); } catch (error) { setMessage(error instanceof Error ? error.message : "The request could not be completed."); }
  },[]);
  const load = useCallback(() => attempt(async () => {
    const next: State = await call();
    setState(next);
    if (next.staff && !next.verified) setFactor(await call({ action:"factor" }));
  }),[attempt]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => void load());
    return () => cancelAnimationFrame(frame);
  },[load]);
  const decide = ({ kind,id }: Item, decision: string, note: string) => void attempt(async () => {
    await call({ action:"decide",kind,id,decision,note });
    await load();
  });
  async function verify(event: FormEvent) {
    event.preventDefault();
    await attempt(async () => { await call({ action:"factor",code }); setCode(""); setFactor(undefined); await load(); });
  }
  return <main className="shell"><section className="main-column">
    <h1 className="page-title">Staff review</h1>
    {message && <p role="alert" className="notice error">{message}</p>}
    {state && !state.staff && <p className="empty">This account is not on the staff list.</p>}
    {state?.staff && !state.verified && factor && <form className="settings" onSubmit={verify}>
      {!factor.enrolled && <><p>Scan this in an authenticator app, or enter the key by hand.</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- A one-time data URI from the auth provider. */}
        {factor.qr && <img src={factor.qr} alt="Two-factor setup code" width={180} height={180} />}<code>{factor.secret}</code></>}
      <label>Six-digit code <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required value={code} onChange={event => setCode(event.target.value)} /></label>
      <button className="primary">Verify</button>
    </form>}
    {state?.verified && <>
      <h2>Open reports ({state.open?.length ?? 0})</h2>
      {state.open?.map(item => <Review key={item.id} item={item} decide={decide}>
        <p className="muted">{item.reports} {item.reports === 1 ? "report" : "reports"} · {item.reasons.join(", ")} · since {new Date(item.since).toLocaleString("en")}</p></Review>)}
      {!state.open?.length && <p className="empty">Nothing to review.</p>}
      <h2>Recent decisions</h2>
      {state.recent?.map((item,index) => <Review key={item.id+index} item={item} decide={decide}>
        <p className="muted">{item.decided_hide ? "Hidden" : "Kept or restored"} {new Date(item.decided).toLocaleString("en")} · {item.note}</p></Review>)}
    </>}
  </section></main>;
}
