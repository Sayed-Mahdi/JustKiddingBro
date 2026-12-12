"use client";

import { useEffect, useState } from "react";
import { accountTaken } from "../lib/brand";
import { useText } from "../lib/i18n";
import type { Snapshot } from "../lib/model";
import { turnstileToken } from "../lib/turnstile";

type Send = (input: Record<string,unknown>) => Promise<unknown>;
const noWayBack = "You have no way back in yet. If you sign out now, this guest is lost for good.";

// Everything about getting back in. Being a guest stays the default, and nothing here is required.
export function Account({ session, recovery, language, refresh, send, tell }: {
  session: boolean; recovery: Snapshot["recovery"]; language: string; refresh: () => Promise<void>; send: Send; tell: (message: string) => void;
}) {
  const t = useText();
  const [code,setCode] = useState("");
  const [masked,setMasked] = useState(false);
  const [input,setInput] = useState("");
  const [email,setEmail] = useState("");
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [leaving,setLeaving] = useState(false);
  useEffect(() => {
    if (!code || masked) return;
    const timer = setTimeout(() => setMasked(true),60000);
    return () => clearTimeout(timer);
  },[code,masked]);

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await action(); } catch (error) {
      setMessage(error instanceof Error ? error.message : "The request could not be completed.");
    } finally { setBusy(false); }
  }
  const verifyHuman = async () => recovery.captchaSiteKey ? { captchaToken:await turnstileToken(recovery.captchaSiteKey,t,language) } : {};
  const restore = (bring = false) => void perform(async () => {
    await send({ action:"restore-guest",code:input,bring,...await verifyHuman() });
    setInput("");
    await refresh();
    tell("Guest activity restored. Generate a new key if you need to recover again.");
  });
  const signOut = (extra = {}) => void perform(async () => {
    try { await send({ action:"sign-out",...extra }); } catch (error) {
      setLeaving(error instanceof Error && error.message === noWayBack);
      throw error;
    }
    setCode(""); setLeaving(false);
    await refresh();
    tell("Signed out.");
  });

  const google = recovery.googleAvailable && !recovery.google && <button type="button" className="primary" disabled={busy} onClick={() => void perform(async () => {
    const { url } = await send({ action:"google-start" }) as { url: string };
    location.assign(url);
  })}>{t("Continue with Google")}</button>;
  const emailForm = recovery.available && <form onSubmit={event => {
    event.preventDefault();
    void perform(async () => {
      await send({ action:session ? "verify-recovery-email" : "request-recovery-email",email,...(session ? {} : await verifyHuman()) });
      setEmail("");
      setMessage(session ? "Check your inbox and open the verification link in this browser." : "Check your inbox. The link signs you in and works for 15 minutes.");
    });
  }}>
    <label>{t("Private recovery email")} <input type="email" autoComplete="email" required value={email} onChange={event => setEmail(event.target.value)} /></label>
    <button className="primary" disabled={busy || !email.trim()}>{t(session ? "Send verification link" : "Continue with email")}</button>
  </form>;
  const keyForm = <form onSubmit={event => { event.preventDefault(); restore(); }}>
    <label>{t("Recovery key")} <input type="password" value={input} onChange={event => { setInput(event.target.value); setMessage(""); }} autoComplete="off" spellCheck={false} /></label>
    <button className="primary" disabled={busy || !input.trim()}>{t("Restore guest")}</button>
    {session && message === accountTaken && <button type="button" className="plain" disabled={busy || !input.trim()} onClick={() => restore(true)}>{t("Move my activity there")}</button>}
  </form>;
  const status = message && <p role="status">{t(message)}</p>;

  if (!session) return <section className="settings" aria-label={t("Restore your account")}>
    <h2>{t("Restore your account")}</h2>
    <p className="muted">{t("New browser or device? Get your jokes, replies, reactions and bookmarks back.")}</p>
    {google}{emailForm}{keyForm}
    {(google || emailForm) && <p className="muted">{t("Optional and private. Your name, photo and email are never shown.")}</p>}
    {status}
  </section>;

  return <section className="settings" aria-label={t("Guest recovery")}>
    <h2>{t("Guest recovery")}</h2>
    <p className="muted">{t("Recovery is optional. Clearing browser data without setting it up may permanently lock you out of your previous activity.")}</p>
    {(google || recovery.google) && <><h3>Google</h3>{recovery.google ? <p>{t("Google linked.")}</p> : google}
      {recovery.google && <button type="button" className="plain" disabled={busy} onClick={() => void perform(async () => {
        await send({ action:"unlink-google" }); await refresh(); setMessage("Google unlinked.");
      })}>{t("Unlink Google")}</button>}</>}
    <h3>{t("Private email recovery")}</h3>
    {recovery.email && <p>{t("Recovery email verified.")}</p>}
    {emailForm || <p className="muted">{t("Email delivery is unavailable on this instance.")}</p>}
    {recovery.email && <button type="button" className="plain" disabled={busy} onClick={() => void perform(async () => {
      await send({ action:"remove-recovery-email" }); await refresh(); setMessage("Recovery email removed.");
    })}>{t("Remove recovery email")}</button>}
    {(recovery.available || recovery.googleAvailable) && <p className="muted">{t("Optional and private. Your name, photo and email are never shown.")}</p>}

    <h3>{t("Recovery key")}</h3>
    <p className="muted">{t("A recovery key works without email. It expires after one year and can be used once. Anyone with the key can restore your activity, so keep it somewhere private.")}</p>
    {code && <div className="recovery-key">
      <label>{t("Your recovery key")} <input value={masked ? "•".repeat(12)+code.slice(-4) : code} readOnly dir="ltr" spellCheck={false} onFocus={event => event.target.select()} /></label>
      <button type="button" className="primary" onClick={() => void perform(async () => {
        try { await navigator.clipboard.writeText(code); } catch { setMasked(false); throw new Error("Copying failed. Select the key and copy it yourself."); }
        setMasked(true);
        setMessage("Recovery key copied.");
      })}>{t("Copy key")}</button>
    </div>}
    <button type="button" className={code ? "plain" : "primary"} disabled={busy} onClick={() => void perform(async () => {
      const result = await send({ action:"issue-recovery" }) as { code: string };
      setCode(result.code); setMasked(false);
      await refresh();
      setMessage("Save this key now. Generating another key replaces it.");
    })}>{t("Generate recovery key")}</button>
    {recovery.key && <button type="button" className="plain" disabled={busy} onClick={() => void perform(async () => {
      await send({ action:"revoke-recovery" }); setCode(""); await refresh(); setMessage("Recovery key revoked.");
    })}>{t("Revoke recovery key")}</button>}

    <details><summary>{t("Restore another account here")}</summary>{keyForm}</details>
    <h3>{t("Sign out")}</h3>
    <button type="button" className="plain" disabled={busy} onClick={() => signOut()}>{t("Sign out")}</button>
    <button type="button" className="plain" disabled={busy} onClick={() => signOut({ everywhere:true })}>{t("Sign out of every device")}</button>
    {leaving && <button type="button" className="warning" disabled={busy} onClick={() => signOut({ confirm:true })}>{t("Sign out anyway")}</button>}
    {status}
  </section>;
}
