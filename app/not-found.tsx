import { Mascot } from "./mascot";

export default function NotFound() {
  return <main className="shell"><div className="empty"><Mascot mood="confused" size={72} /><h1 className="page-title">This page isn’t here. No joke.</h1>
    {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Reached outside the app router. */}
    <a className="text-action" href="/">Back to the jokes</a></div></main>;
}
