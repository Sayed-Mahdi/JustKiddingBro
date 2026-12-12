# Trust and safety

NoBio offers public anonymity. Staff and infrastructure can associate activity with internal account IDs, and people can identify themselves through what they post. Tell people this at composition and recovery. Keep public content out of search indexing initially with robots directives. Public links still work and recipients can copy content.

## Security requirements

| Threat | Requirement |
| --- | --- |
| Cross-account access or identity leakage | Allow-listed output fields and deny-by-default API grants. Verify auth server-side, enforce ownership in PostgreSQL and test public HTML, hydration, JSON, metadata, image cards and private cache headers. |
| Session and recovery abuse | Secure cookies, SameSite controls and origin/CSRF checks on mutations, including auth bootstrap. Limit and verify OTP attempts, use narrow redirect allowlists, enforce session renewal and revoke sessions during supported security events. Require staff MFA. |
| User-generated content | Render as text with framework escaping. Enforce body and request limits. Apply CSP and security headers, and keep user text away from executable markup and remote image rendering. |
| Spam and manipulation | Challenge anonymous sign-in, enforce database-side action quotas and use trusted ingress-derived network limits where available. Protect direct Auth and API paths independently of the web app. Start with text-only posts and comments. |
| Privilege and incident response | Least-privilege staff roles, separate secrets per environment, dependency review, secret rotation, audit trails and emergency feature switches for posting, signup and Pulse. Staff access to sensitive evidence requires a case. |

## Privacy and deletion

Collect recovery email only on opt-in and keep it in Auth. Omit message bodies, email, raw IPs, auth tokens and session cookies from application telemetry. Minimize vendor logging and restrict its access. Rotate keys for network rate-limit hashes and expire derived identifiers. Retention proposals for review are up to seven days for abuse buckets, 30 days for operational logs and 90 days after case closure for routine evidence, subject to configured vendor capabilities and approved exceptions. Set a verified backup expiry and restrict any exceptional retention to documented scope and access.

Deletion disables new writes and suppresses owned public content first. An idempotent job removes or redacts public objects, deletes private activity and reverses ranking contributions, purges derivatives and removes the Auth identity last. Preserve other users' visible replies under author-free tombstones where applicable. Confirm destructive deletion with a fresh authenticated session. Offer a private data-access workflow with only the requester's data and their own content. Do not expire a guest's account merely because it is old. Propose automatic cleanup only for accounts with no owned content or activity after a defined inactivity grace period. Publish deletion and backup timelines once verified.

## Moderation operations

Accept private reports for jokes and replies. Off-topic reports support the comedy-only feed. Evaluate satire and jokes in context using the same harassment, threat and privacy policies. Categories should cover harassment, hate, sexual abuse, violent threats, self-harm concerns, personal information, spam and other reasons. Deduplicate open reports and surface priority signals without exposing reporters to authors. Initial controls favor human review and reversible holds. Report volume alone should not decide visibility.

Provide a queue with case history, safe previews, triage priority and a minimal evidence snapshot when necessary. Authorized reviewers can hide or restore content, restrict accounts and exclude engagement from Pulse, recording a reason and previous state. Provide moderation notices and an appeal path with a separate reviewer where staffing allows. Define emergency escalation for imminent harm and illegal content with qualified review before launch. Review queue ownership, coverage hours, response targets, escalation authority and staffing before expanding access. Keep severity targets tied to actual capacity.

Before public launch, approve audience and age policy, launch jurisdictions, community guidelines, privacy terms, reporting and appeals operations, retention and vendor settings. Confirm incident drills, staff access, restore, deletion and end-to-end cache invalidation on any surfaces that introduce caching.
