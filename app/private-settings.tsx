"use client";

import { useText } from "../lib/i18n";

import { useState } from "react";
import type { Preferences } from "./world-controls";
import { defaults, InterfaceOptions } from "./world-controls";
import type { CountryPrivacy } from "../lib/model";
import { turnstileToken } from "../lib/turnstile";
import type { InterfaceLocale } from "../lib/interface-locale";
import { countryName } from "../lib/world";

export function PrivateSettings({ session, recovery, detectedCountry, countryPrivacy, changeCountry, prefs, save, refresh, send }: {
  session: boolean;
  recovery: { key:boolean; email:boolean; available:boolean; google?:boolean; hosted?:boolean; captchaSiteKey?:string };
  detectedCountry: string | null;
  countryPrivacy: CountryPrivacy;
  changeCountry: (field: keyof CountryPrivacy,enabled: boolean) => Promise<boolean>;
  prefs: Preferences;
  save: (prefs: Preferences) => void;
  refresh: () => Promise<void>;
  send: (input: Record<string,unknown>) => Promise<unknown>;
}) {
  const t = useText();
  const [code,setCode] = useState("");
  const [input,setInput] = useState("");
  const [email,setEmail] = useState("");
  const [confirmation,setConfirmation] = useState("");
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try { await action(); } catch (error) {
      setMessage(error instanceof Error ? error.message : "This request could not be completed.");
    } finally { setBusy(false); }
  }

  async function verifyHuman() {
    return recovery.captchaSiteKey ? { captchaToken:await turnstileToken(recovery.captchaSiteKey,t,prefs.language) } : {};
  }

  return <section className="settings" aria-label={t("Private settings")}>
    <h2>{t("Language & privacy")}</h2>
    <label>{t("Preferred language")} <select value={prefs.language} onChange={event => save({ ...prefs, language:event.target.value as InterfaceLocale })}><InterfaceOptions /></select></label>
    <p className="muted">{detectedCountry ? t("Detected country: {country}").replace("{country}",countryName(detectedCountry,prefs.language)) : t("Country detection is unavailable.")}</p>
    <label className="check-setting"><input type="checkbox" disabled={busy || !detectedCountry && !countryPrivacy.disclose} checked={countryPrivacy.disclose}
      onChange={event => { const enabled=event.target.checked; void perform(async()=>{ await changeCountry("disclose",enabled); }); }} /> {t("Show my detected country on jokes and replies")}</label>
    <p className="muted">{t("Turning this off hides country labels from your previous jokes and replies, too.")}</p>
    <label className="check-setting"><input type="checkbox" disabled={busy || !detectedCountry && !countryPrivacy.aggregate} checked={countryPrivacy.aggregate}
      onChange={event => { const enabled=event.target.checked; void perform(async()=>{ await changeCountry("aggregate",enabled); }); }} /> {t("Include my country in aggregate activity")}</label>
    {session && !countryPrivacy.disclose && <button className="plain" disabled={busy} onClick={()=>void perform(async()=>{
      if (await changeCountry("disclose",false)) setMessage("Country removed from your previous jokes and replies.");
    })}>{t("Hide country on previous jokes and replies")}</button>}
    <h2>{t("Guest recovery")}</h2>
    <p className="muted">{t("Recovery is optional. Clearing browser data without setting it up may permanently lock you out of your previous activity.")}</p>
    <h3>{t("Private email recovery")}</h3>
    {recovery.email && <p>{t("Recovery email verified.")}</p>}
    {!recovery.available ? <p className="muted">{t("Email delivery is unavailable on this instance.")}</p> :
      <form onSubmit={event => {
        event.preventDefault();
        void perform(async()=>{
          await send({ action:session ? "verify-recovery-email" : "request-recovery-email",email,...(!session ? await verifyHuman() : {}) });
          setEmail("");
          setMessage(session ? "Check your inbox and open the verification link in this browser." :
            "If that email is linked, you’ll receive a recovery link. Open it in a browser without an active guest session.");
        });
      }}>
        <label>{t("Private recovery email")} <input type="email" autoComplete="email" required value={email}
          onChange={event=>setEmail(event.target.value)} /></label>
        <button className="primary" disabled={busy || !email.trim()}>
          {t(session ? "Send verification link" : "Send magic link")}
        </button>
      </form>}
    {session && recovery.email && !recovery.hosted && <button className="plain" disabled={busy} onClick={()=>void perform(async()=>{
      await send({action:"remove-recovery-email"}); await refresh(); setMessage("Recovery email removed.");
    })}>{t("Remove recovery email")}</button>}
    {session && recovery.hosted && <div>
      <h3>{t("Google")}</h3>
      {recovery.google ? <p>{t("Google account linked.")}</p> : <button className="primary" disabled={busy} onClick={()=>void perform(async()=>{
        const result=await send({action:"link-google"}) as { url:string };
        window.location.assign(result.url);
      })}>{t("Link Google account")}</button>}
    </div>}
    <h3>{t("Recovery key")}</h3>
    <p className="muted">{t("A recovery key works without email. It expires after one year and can be used once. Anyone with the key can restore your activity, so keep it somewhere private.")}</p>
    {session ? <>
      <button className="primary" disabled={busy} onClick={() => void perform(async () => {
        const result = await send({ action:"issue-recovery" }) as { code:string };
        setCode(result.code);
        await refresh();
        setMessage("Save this key now. Generating another key replaces it.");
      })}>{t("Generate recovery key")}</button>
      {recovery.hosted && recovery.key && <button className="plain" disabled={busy} onClick={()=>void perform(async()=>{
        await send({action:"revoke-recovery"}); setCode(""); await refresh(); setMessage("Recovery key revoked.");
      })}>{t("Revoke recovery key")}</button>}
      {code && <label>{t("Recovery key")} <input value={code} readOnly onFocus={event => event.target.select()} /></label>}
      <h2>{t("Your data")}</h2>
      <button className="primary" disabled={busy} onClick={() => void perform(async () => {
        const response = await send({ action:"export" }) as object;
        const url = URL.createObjectURL(new Blob([JSON.stringify({ ...response,preferences:prefs },null,2)],{ type:"application/json" }));
        const link = document.createElement("a");
        link.href=url; link.download="nobio-export.json"; link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
        setMessage("Your private export is ready.");
      })}>{t("Download my data")}</button>
      <form onSubmit={event => {
        event.preventDefault();
        void perform(async()=> {
          await send({ action:"delete-guest",confirm:confirmation });
          setCode(""); setConfirmation(""); save(defaults); await refresh();
          setMessage("Your guest data was deleted from this instance.");
        });
      }}>
        <label className="warning">{t("Type DELETE to delete your guest and its content")}
          <input value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" />
        </label>
        <button className="warning" disabled={busy || confirmation !== "DELETE"}>{t("Delete guest data")}</button>
      </form>
    </> : <form onSubmit={event => {
      event.preventDefault();
      void perform(async()=> {
        await send({ action:"restore-guest",code:input,...await verifyHuman() });
        setInput(""); await refresh();
        setMessage("Guest activity restored. Generate a new key if you need to recover again.");
      });
    }}>
      <label>{t("Recovery key")} <input value={input} onChange={event => setInput(event.target.value)} autoComplete="off" /></label>
      <button className="primary" disabled={busy || !input.trim()}>{t("Restore guest")}</button>
    </form>}
    {message && <p role="status">{t(message)}</p>}
  </section>;
}
