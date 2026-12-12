import type { Metadata } from "next";
import { LegalPage } from "../legal-page";
import { operator } from "../../lib/legal";

export const metadata: Metadata = { title:"Community guidelines — JustKiddingBro" };
export default function Page() {
  return <LegalPage title="Community guidelines">
    <p>Be funny without making someone a target. Satire and criticism of ideas and public actions are welcome.</p>
    <ul>
      <li>Keep private details private, yours and other people’s.</li>
      <li>No threats, targeted harassment, hateful attacks, sexual content involving minors, or illegal content. Calling it a joke does not change that.</li>
      <li>No impersonation, spam or attempts to rig reactions or The Pulse.</li>
    </ul>
    <p>Use Report on any joke or reply. We review reports and may hide content. To appeal, write to us{operator.contact && " at "+operator.contact}. If someone is in danger, contact your local emergency service first.</p>
  </LegalPage>;
}
