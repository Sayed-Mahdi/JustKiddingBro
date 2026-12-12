"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { accountTaken } from "../../lib/brand";
import { useText } from "../../lib/i18n";

// Finishes a sign-in that left the site: an emailed link, or the way back from Google.
export default function RecoverPage() {
  const t = useText();
  const [link,setLink] = useState<{ action: string; purpose?: string } & Record<string,string>>();
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [complete,setComplete] = useState(false);
  const started = useRef(false);

  const redeem = useCallback(async (request: Record<string,string>, bring = false) => {
    setBusy(true);
    try {
      const response = await fetch("/api/nobio",{ method:"POST",credentials:"same-origin",headers:{ "Content-Type":"application/json" },body:JSON.stringify({ ...request,bring }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(request.purpose === "verify" && !bring ? "Recovery email verified." : "You’re signed in.");
      setLink(undefined);
      setComplete(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The request could not be completed.");
    } finally { setBusy(false); }
  },[]);

  useEffect(() => {
    if (started.current) return;
    const mail = new URLSearchParams(location.hash.slice(1)), google = new URLSearchParams(location.search);
    const token = mail.get("token"), purpose = mail.get("purpose"), state = google.get("state"), code = google.get("code");
    if (!state && (!token || !["verify","restore"].includes(purpose ?? ""))) return;
    started.current = true;
    // One-time values leave the address bar and the history at once.
    history.replaceState(null,"",location.pathname);
    requestAnimationFrame(() => {
      if (!state) return setLink({ action:"redeem-email",token:token!,purpose:purpose! });
      if (!code) return setMessage("Couldn’t sign in with Google. Please try again.");
      const request = { action:"google-finish",state,code };
      setLink(request);
      void redeem(request);
    });
  },[redeem]);

  return <main className="shell">
    <section className="settings" aria-labelledby="recover-title">
      <h1 id="recover-title" className="page-title">{t("Guest recovery")}</h1>
      {link?.purpose && message !== accountTaken && <button className="primary" disabled={busy} onClick={() => void redeem(link)}>
        {t(link.purpose === "verify" ? "Verify recovery email" : "Sign in")}</button>}
      {link && message === accountTaken && <button className="primary" disabled={busy} onClick={() => void redeem(link,true)}>{t("Move my activity there")}</button>}
      {!link && !complete && !message && <p>{t("Open your latest recovery email to continue.")}</p>}
      {message && <p role="status">{t(message)}</p>}
      <Link className="text-action" href="/#recovery-settings">{t("Go to My Space")}</Link>
    </section>
  </main>;
}
