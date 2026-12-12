import type { Metadata } from "next";
import { LegalPage } from "../legal-page";
import { operator } from "../../lib/legal";

export const metadata: Metadata = { title:"Privacy policy — JustKiddingBro" };
export default function Page() {
  return <LegalPage title="Privacy policy" contact={operator.privacyContact}>
    <p>You can read JustKiddingBro without an account. We do not ask for your name, and we run no advertising or analytics trackers.</p>
    <h2>What we keep</h2>
    <ul>
      <li><strong>Your guest session.</strong> When you first post, reply or react, we set one essential cookie that lasts up to a year. Our database holds only a scrambled form of it, linked to your jokes, replies, reactions, bookmarks, reports and settings.</li>
      <li><strong>What you publish.</strong> Jokes and replies are public. Please leave out anything that identifies you or someone else.</li>
      <li><strong>Your country, if you turn it on.</strong> Cloudflare estimates a country, and nothing more precise, from your connection. “Show my country” is off until you switch it on. While it is on, your new jokes and replies, and cards made from them, say “Someone from” that country. We store the country with each one, and your choice with your guest session. Switch it off at any time in the joke composer, and remove it from earlier jokes and replies one by one or all together in My Space. We never show or store your city or exact location. The World Activity globe marks countries whose visible jokes show a country. A separate setting counts you as an active guest in your country, shown only when enough people take part.</li>
      <li><strong>Recovery and sign-in, if you set them up.</strong> Recovery keys and email addresses are stored only in scrambled form. An email provider receives your address to deliver the link you ask for. If you continue with Google, Google learns that you use this site and gives us one account number, which we store scrambled. We do not ask Google for your name, photo, email or contacts. A second essential cookie lasts 10 minutes while you sign in. None of this is ever shown to other people.</li>
      <li><strong>Abuse limits.</strong> We turn your network address into a scrambled counter that changes daily and is cleared by a daily cleanup once it expires. We do not store the address itself in our database.</li>
      <li><strong>Safety checks.</strong> New jokes, replies and edits are checked automatically for threats, hate, private details, spam and illegal content, partly by an AI model Cloudflare runs. We keep what the checks and reports found, our decisions, any pause on posting and your appeals. Staff see what you posted, its date, the country only if you showed it, and a short code in place of a name.</li>
      <li><strong>On your device.</strong> Your language, theme, display and “Show my country” choices stay in your browser’s storage.</li>
    </ul>
    <h2>Who helps us run it</h2>
    <p>Cloudflare hosts the site and database, handles security logs, runs the “are you human” check (Turnstile) and translates public jokes and replies. Cloudflare may process data outside your country. Some browsers translate on your device instead. We do not sell your data.</p>
    <h2>Why we use it</h2>
    <p>We use this information to provide the service you ask for, to prevent abuse, and, for your country and your recovery or sign-in details, because you chose to share them.</p>
    <h2>Your choices</h2>
    <p>In My Space you can download your data or delete it. Deleting removes your text, reactions, bookmarks, settings and recovery details straight away. An empty placeholder can remain so other people’s replies still make sense, and database backups are overwritten within 7 days. Moderation decisions and their notes may be kept for safety. If content may have to be reported to the authorities, we can keep a private copy for up to a year even after deletion, and give it to them. Cards and links other people already saved are outside our control.</p>
    <p>You can also ask us for access, correction or deletion{operator.privacyContact && " at "+operator.privacyContact}, and you may complain to your local data protection authority.</p>
    <h2>Age</h2>
    <p>You must be at least {operator.minimumAge || "[age]"} to take part. Tell us if someone younger has posted and we will remove it.</p>
    <h2>Changes</h2>
    <p>If this policy changes in a way that matters, we will say so on the site before it applies.</p>
  </LegalPage>;
}
