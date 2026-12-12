import type { ReactNode } from "react";
import { brand } from "../lib/brand";
import { legalReady, operator } from "../lib/legal";

export function LegalPage({ title, contact = operator.contact, named = true, children }: { title: string; contact?: string; named?: boolean; children: ReactNode }) {
  return <main className="shell" lang="en" dir="ltr"><article className="settings legal">
    {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- A plain document with no app state. */}
    <a className="text-action" href="/">← {brand.name}</a>
    <h1 className="page-title">{title}</h1>
    {legalReady ? <p className="muted">In effect from {operator.effective}.{named && " Run by "+operator.name+"."} Contact: {contact}</p>
      : <p className="notice error">Draft. This page is not in effect yet.</p>}
    {children}
    <p><a href="/privacy">Privacy policy</a> · <a href="/terms">Terms of service</a> · <a href="/guidelines">Community guidelines</a></p>
  </article></main>;
}
