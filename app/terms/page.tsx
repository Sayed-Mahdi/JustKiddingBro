import type { Metadata } from "next";
import { LegalPage } from "../legal-page";
import { operator } from "../../lib/legal";

export const metadata: Metadata = { title:"Terms of service — JustKiddingBro" };
export default function Page() {
  return <LegalPage title="Terms of service">
    <p>By using JustKiddingBro you agree to these terms and to the <a href="/guidelines">community guidelines</a>.</p>
    <h2>Taking part</h2>
    <p>You must be at least {operator.minimumAge || "[age]"}. You take part as an anonymous guest. Keep your recovery key private. If you clear your browser without setting up recovery, we cannot give you your activity back.</p>
    <h2>Your jokes</h2>
    <p>You own what you write. By posting, you let us store, show, translate, format and share it as part of the service, including on joke cards and link previews, at no charge. That permission ends when you delete it, except for copies other people already made. Post only what you have the right to share.</p>
    <h2>Moderation</h2>
    <p>We may hide content or limit access that breaks these terms, the guidelines or the law. You can appeal under Notifications in My Space. If that does not settle it, or someone has copied your work, write to us{operator.contact && " at "+operator.contact}.</p>
    <h2>The service</h2>
    <p>Jokes are written by visitors, and automatic translations can be wrong. We work to keep the service running but cannot promise it will always be available, and we may change or stop parts of it. As far as the law allows, we are not liable for what visitors post or for indirect losses. Nothing here limits rights the law says you cannot give up.</p>
    <h2>Law</h2>
    <p>These terms follow the law of {operator.governingLaw || "[place]"}. If you are a consumer, you keep the protections of the country you live in.</p>
  </LegalPage>;
}
