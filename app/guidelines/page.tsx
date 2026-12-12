import type { Metadata } from "next";
import { LegalPage } from "../legal-page";
import { operator } from "../../lib/legal";

export const metadata: Metadata = { title:"Community guidelines — JustKiddingBro" };
export default function Page() {
  return <LegalPage title="Community guidelines" named={false}>
    <p>Be funny without making someone a target. Satire and criticism of ideas and public actions are welcome.</p>
    <ul>
      <li>Keep private details private, yours and other people’s.</li>
      <li>No threats, targeted harassment, hateful attacks, sexual content involving minors, or illegal content. Calling it a joke does not change that.</li>
      <li>No impersonation, spam or attempts to rig reactions or The Pulse.</li>
    </ul>
    <p>Use Report on any joke or reply. Automatic checks also point out possible threats, hate, private details and spam for a person to review. They can be wrong, so content is only held straight away when two separate checks agree on a serious danger. We may remove content, and repeated removals can pause posting. If we act on something of yours, you will find it under Notifications in My Space, where you can appeal. You can also write to us{operator.contact && " at "+operator.contact}. If someone is in danger, contact your local emergency service first.</p>
  </LegalPage>;
}
