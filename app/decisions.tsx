"use client";

import { useState } from "react";
import { useInterface, useText } from "../lib/i18n";
import type { Decision } from "../lib/model";

// Staff decisions about this guest, shown only to them. Most people never see any of this.
function DecisionNotice({ decision, change, pending }: { decision: Decision; change: (action: Record<string,unknown>, success?: string) => Promise<boolean>; pending: boolean }) {
  const t = useText();
  const { language } = useInterface();
  const [message,setMessage] = useState("");
  const { kind,id,body,rule,until,open,appeal } = decision;
  if (appeal === "accepted") return <p className="activity">{t("Your appeal was accepted.")}</p>;
  return <form className="settings" onSubmit={event => {
    event.preventDefault();
    void change({ action:"appeal",kind,item:id,message },"Appeal sent. We’ll look again.");
  }}>
    <strong>{kind === "guest" ? until ? t("You can’t post, reply, edit or react until {date}.").replace("{date}",new Date(until).toLocaleString(language,{ dateStyle:"medium",timeStyle:"short" }))
      : t("You can’t post, reply, edit or react until we lift this.") : t(kind === "post" ? "Your joke was removed." : "Your reply was removed.")}</strong>
    {body && <p dir="auto">{body}</p>}
    {rule && <p className="muted">{t("Reason")}: {t(rule)} · <a href="/guidelines">{t("Guidelines")}</a></p>}
    {appeal && <p className="muted">{t(appeal === "open" ? "Appeal sent. We’ll look again." : "We looked again and kept this decision.")}</p>}
    {open && <><label>{t("Why should we look again?")} <input value={message} maxLength={500} required onChange={event => setMessage(event.target.value)} /></label>
      <button className="primary" disabled={pending || !message.trim()}>{t("Send appeal")}</button></>}
  </form>;
}

export function Decisions({ decisions, change, pending }: { decisions: Decision[]; change: (action: Record<string,unknown>, success?: string) => Promise<boolean>; pending: boolean }) {
  return <>{decisions.map(decision => <DecisionNotice key={decision.kind+decision.id+decision.appeal} decision={decision} change={change} pending={pending} />)}</>;
}
