"use client";

import { useText } from "../../lib/i18n";

import { useEffect, useState } from "react";
import Link from "next/link";

export default function RecoverPage() {
  const t = useText();
  const [link,setLink]=useState<{ token:string; purpose:string } | null>(null);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [complete,setComplete]=useState(false);

  useEffect(()=>{
    const params=new URLSearchParams(window.location.hash.slice(1));
    const token=params.get("token");
    const purpose=params.get("purpose");
    if (!token || !["verify","restore","supabase-verify","supabase-restore"].includes(purpose ?? "")) return;
    const frame=requestAnimationFrame(()=>{
      window.history.replaceState(null,"",window.location.pathname);
      setLink({token,purpose:purpose!});
    });
    return ()=>cancelAnimationFrame(frame);
  },[]);

  async function redeem() {
    if (!link || busy) return;
    setBusy(true);
    try {
      const response=await fetch("/api/nobio",{
        method:"POST",credentials:"same-origin",headers:{ "Content-Type":"application/json" },
        body:JSON.stringify({action:"redeem-email",...link}),
      });
      const result=await response.json();
      if (!response.ok) throw new Error(result.error);
      setMessage(result.anotherConfirmation ? "One address confirmed. Open the link sent to your other address to finish." :
        link.purpose.endsWith("verify") ? "Recovery email verified." : "Guest activity restored.");
      setLink(null);
      setComplete(true);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The request could not be completed.");
    } finally { setBusy(false); }
  }

  return <main className="shell">
    <section className="settings" aria-labelledby="recover-title">
      <h1 id="recover-title" className="page-title">{t("Guest recovery")}</h1>
      {link && <button className="primary" disabled={busy} onClick={()=>void redeem()}>
        {t(link.purpose.endsWith("verify") ? "Verify recovery email" : "Restore my guest")}
      </button>}
      {!link && !complete && <p>{t("Open your latest recovery email to continue.")}</p>}
      {message && <p role="status">{t(message)}</p>}
      <Link className="text-action" href="/#recovery-settings">{t("Go to My Space")}</Link>
    </section>
  </main>;
}
