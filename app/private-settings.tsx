"use client";

import { useText } from "../lib/i18n";

import { useState } from "react";
import type { Preferences } from "./world-controls";
import { defaults, InterfaceOptions } from "./world-controls";
import type { CountryPrivacy } from "../lib/model";
import type { InterfaceLocale } from "../lib/interface-locale";
import { countryName } from "../lib/world";

export function PrivateSettings({ session, detectedCountry, countryPrivacy, changeCountry, prefs, save, refresh, send }: {
  session: boolean;
  detectedCountry: string | null;
  countryPrivacy: CountryPrivacy;
  changeCountry: (field: keyof CountryPrivacy,enabled: boolean) => Promise<boolean>;
  prefs: Preferences;
  save: (prefs: Preferences) => void;
  refresh: () => Promise<void>;
  send: (input: Record<string,unknown>) => Promise<unknown>;
}) {
  const t = useText();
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
    {session && <>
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
          setConfirmation(""); save(defaults); await refresh();
          setMessage("Your guest data was deleted from this instance.");
        });
      }}>
        <label className="warning">{t("Type DELETE to delete your guest and its content")}
          <input value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" />
        </label>
        <button className="warning" disabled={busy || confirmation !== "DELETE"}>{t("Delete guest data")}</button>
      </form>
    </>}
    {message && <p role="status">{t(message)}</p>}
  </section>;
}
