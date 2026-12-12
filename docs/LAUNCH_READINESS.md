# JustKiddingBro public beta launch readiness

**Decision: hold public launch.** The repository builds and runs a loopback SQLite application. The hosted adapter, migration and authenticated database boundary are implemented. Hosted provider acceptance and staffed moderation remain release gates. No service was provisioned, purchased or deployed for this audit.

## Feature and release matrix

| Area | Verified local status | Production gate |
| --- | --- | --- |
| Database integration and migrations | SQLite WAL and additive startup schema changes. The live application uses SQLite directly. | Apply the versioned migration to approved staging and repeat PostgreSQL checks through Supabase Auth and PostgREST. Decide explicitly whether any local data should be imported. |
| Anonymous auth and private activity | Opaque cookie credentials, per-guest private views, same-instance single-use recovery, export and deletion. Cross-guest and recovery tests exercise the actual local routes. | The hosted adapter implements native anonymous Auth, email recovery, Google linking and key recovery. Configure providers and verify each flow end to end. |
| Multi-user feed | Separate guests can post, react, reply, save and report. Existing UI tests cover Latest, Trending, The Pulse, challenges and Surprise Me. | Run the same workflows with real hosted sessions, concurrency and guest/owner/other-account checks. Latest, Trending and challenge feeds paginate locally. Bound reply payloads and measure hosted paging under concurrent activity. |
| The Pulse | Deduplicated reaction per guest and joke, four eligible kinds, event-time windows, original reaction timestamps on changes, deterministic order and self-reaction checks. | Hosted and local ranking implementations are committed. Test cutoff/tie behavior under concurrency and run coordinated voting, account-farming and duplicate-event drills. Local guest issuance is insufficient evidence of one genuine visitor. |
| Country labels and globe | Separate opt-ins for edge-detected author labels and delayed country aggregates, removal of historical labels, and anonymous fallback in local development. | Verify trusted production headers and the application-to-database proof key on staging. Review repeated aggregate queries, joins, consent withdrawal and bot inflation. |
| Translation | On-device browser integration and original-text fallback. Automated provider checks use an isolated mock. The local server adapter accepts loopback provider URLs only. The loopback M2M-100 provider was tested with real offline translations. Azure Translator is required for production startup and is still unverified on an approved hosted resource. | Evaluate native-speaker quality and browser coverage. Either leave server fallback disabled or approve a trusted provider, retention, regional routing, authenticated quotas and redaction. No live translation provider is verified. |
| Reporting and moderation | Private post reports, a SQLite operator CLI and a PostgreSQL operator function with hide/restore and audit events. Hidden jokes are suppressed from cards and server translation. | Launch requires reply-level reporting and moderation, staffed review queue, scoped roles/MFA, audit trail, appeals, doxxing escalation and rate limits. Exercise deletion and emergency containment. |
| Spam and bot protection | Bounded mutation input, content limits, fixed-window instance/session quotas and per-author posting limits. Local origin checks and cookie credentials. | Verify Supabase Turnstile at guest issuance and recovery, PostgreSQL quotas, and defenses for high-risk writes. Test accessibility, proxy behavior, denial-of-service exposure and Pulse abuse. |
| Joke links, images and OG | Public-shaped local URLs, original-content cards in two sizes, locale-independent author labels and OG metadata. The card renderer no longer requests text-dependent CDN assets. | Verify canonical HTTPS URLs, crawler rendering, representative multilingual glyph coverage, resource budgets, and revocation/cache behavior. Local bundled fonts do not cover every script or emoji. |
| Mobile and accessibility | Responsive, light/dark, labeled actions, keyboard globe controls, static fallback and reduced motion. Chromium suite covers representative mobile layouts and no horizontal overflow in key flows. | Establish mobile performance budgets, check real iOS/Android, screen readers, keyboard focus, zoom/contrast, and constrained-network translation/globe behavior. No field performance evidence. |
| Database authorization | Parameterized SQLite queries, explicit projections, server-side ownership and no-store private responses. | Verify PostgreSQL RLS and grants through both direct API and app paths. Deny roles by default. Test anonymous, guest, recovered, other-account, and staff access. Assess metadata, cards and cache isolation. |
| Privacy policy, guidelines and terms | Drafts linked below. | Founder and counsel approve scope, age eligibility, regions, identity/contact, licensing, terms, moderation process and privacy disclosures before collecting beta data. Publish and link approved versions. |
| Secrets and environments | Local env template; hosting guard rejects loopback backend on Vercel and rejects public host authorities. No hosted credentials used in review. | Put sensitive settings in per-environment secret stores, apply least-privilege scope, rotate credentials and run a secret scan on the actual committed release. |
| Vercel | Next.js production build verified locally. No hosted project or preview was created. Local mode is intentionally incompatible with Vercel. | Validate hosted code with Next preset, Node 24, correct regions, production DNS/TLS and deployment protection. The hosted configuration remains unverified on Vercel. |
| Backups and recovery | Isolated SQLite WAL backup reopened successfully and passed integrity check. Prior local rebuild/restart evidence does not establish hosted recovery. | Configure managed backups, approve retention/RPO/RTO and restore to a separate project using synthetic fixtures. Verify credentials, access, migrations, deletion reconciliation, and application recovery before relying on backups. |
| Monitoring and analytics | No exception vendor or analytics collection configured. | Configure redacted errors, uptime and baseline aggregates with alert ownership. Disable replay, user identifiers and request bodies. Confirm analytics consent/retention rules and test redaction before enabling. |

Drafts for review: [Privacy policy](legal/PRIVACY_POLICY_DRAFT.md), [Community guidelines](legal/COMMUNITY_GUIDELINES_DRAFT.md), [Terms of service](legal/TERMS_OF_SERVICE_DRAFT.md). Confirm launch-age and jurisdiction obligations with counsel rather than copying a default. [FTC privacy and COPPA context](https://www.ftc.gov/system/files/ftc_gov/pdf/Social-Media-6b-Report-9-11-2024.pdf)

## Required services and estimated beta costs

Illustrative USD per month at low traffic, one Vercel seat and one production database. Vendor usage limits, staging, taxes and labor can change the estimate.

| Service | Role and baseline |
| --- | --- |
| Vercel Pro | Next.js hosting, roughly $20 base plus applicable usage. [Vercel pricing](https://vercel.com/pricing) |
| Supabase Pro | PostgreSQL, Auth and daily backups from about $25 for one small project. Pro offers seven days of daily backups. Separate staging compute, upgrades, additional egress and PITR can add charges. [Pricing](https://supabase.com/pricing) · [Backups](https://supabase.com/docs/guides/platform/backups) |
| Recovery mail | Custom SMTP with domain verification. Example Resend $0 within its free tier or $20/month for Pro. [Resend pricing](https://resend.com/pricing) |
| Bot protection | Turnstile free tier is a candidate. Application verification and durable quotas are required. [Turnstile plans](https://developers.cloudflare.com/turnstile/plans/) |
| Monitoring and analytics | Start with redacted error monitoring and platform uptime logs. Optional analytics stays off until reviewed. Budget $0–$20 as a planning allowance, pending vendor selection and volume. [Sentry Developer plan](https://www.sentry.help/en/articles/16738709-changes-to-legacy-developer-plans-september-2026) |
| Translation | Start with no hosted fallback. Optional Google NMT is about $20 per million characters in the documented paid band. Set quotas before enabling. [Translation pricing](https://cloud.google.com/products/translate/pricing) |
| Domain | Own and verify one domain. Planning allowance $10–$30/year, confirm registrar and renewal rates. |

**Planning baseline: roughly $45–$85/month**, before domains, optional translation, overages, extra database projects, legal review and staffed moderation. These are estimates for approval, not a commitment.

## Environment and secret plan

The working local modes are listed in [the local environment template](../.env.example). `NOBIO_LOCAL_MODE`, `NOBIO_LOCAL_DB`, and the existing loopback translation URL/key belong only on a loopback runner. `NOBIO_PUBLIC_URL` is a canonical origin; set an exact HTTPS origin once hosted. Never use a privileged Supabase key via `NEXT_PUBLIC_*`.

Follow the [Supabase setup guide](SUPABASE_SETUP.md) for hosted variables. Configure Turnstile, SMTP and Google secrets directly in Supabase. Use CLI auth or CI secrets for database migration credentials, separate from web runtime. Rotate credentials before launch and redact JWTs, cookies, recovery values, post text, free-form search terms, report bodies, IPs and URLs containing tokens from telemetry.

## Exact deployment procedure after approval

1. Verify hosted recovery, abuse and staff controls. Approve the legal drafts and the services/budget. Stage a clean commit with a reviewed lockfile. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm run test:unit`, `npm test`, and `npm run build` on Node 24. Run hosted RLS/security tests in addition to this local suite.
2. Create separate Supabase staging and production projects in the approved region. For staging, run `supabase login`, `supabase link --project-ref <staging-ref>`, `supabase db push --dry-run --remote`, then `supabase db push --remote` only after reviewing the plan. Configure anonymous auth, verified recovery, exact redirect allowlist, custom SMTP and bot verification. Run integration and policy checks. [Supabase migration workflow](https://supabase.com/docs/guides/local-development/cli-workflows)
3. In the authorized Vercel team, create the Next.js project with the repo root, Node 24, install command `npm ci`, build command `npm run build`, and framework-managed output. Protect previews and set Preview values for staging only. Keep all local backend variables unset. Link locally with `vercel link` and run `vercel deploy` for a protected preview. Verify frontend and API on the preview URL, external origins/headers, crawler metadata, alert redaction and load tests. [Vercel environments](https://vercel.com/docs/deployments/environments) · [Vercel deploy](https://vercel.com/docs/cli/deploy)
4. For production, confirm the backup and restore drill, release owner and rollback target. Run `supabase link --project-ref <production-ref>`, dry-run again, and apply only the reviewed backward-compatible migrations. Assign only production values and canonical HTTPS URL to Production. Configure DNS and provider allowlists. Keep access protected until the founder approves public exposure.
5. After sign-off, run `vercel deploy --prod`. Smoke-test two independent guests, recovery, post visibility/cards, reports, deletion, ranking, analytics redaction and alerts. If critical checks fail, pause traffic and use `vercel rollback <known-good-deployment-url>`. App rollback does not revert the database. Use a separately reviewed migration or restore a separate project and reconcile deletion requests before switching traffic. [Vercel rollback](https://vercel.com/docs/deployments/rollback-production-deployment)

Run hosted staging acceptance before considering a production release. Hosting uses immutable instances with transient scratch space, so moving SQLite to `/tmp` is not a persistence solution. [Vercel function filesystem](https://vercel.com/docs/functions/runtimes)

## Operational acceptance

Set beta traffic limits and a real device budget for p75 LCP, INP and CLS. Test throttled networks and stress the feed, replies, reactions, rank ordering, card generation and moderation, with no personal records in fixtures. Propose RPO 24 hours and RTO four hours for a small beta based on daily backups, subject to a timed restore drill. Assign a primary and backup owner for alerts, data requests and moderation. Track request failure/latency, queue age, quota denials, recoveries and backup age with aggregates or redacted counters. Test an alert and incident handoff before opening.

See [provider review](production-review.md), [database design](database.md) and [trust and safety](trust-and-safety.md) for supporting detail.

## Audit evidence

ESLint, TypeScript, the production build, four unit tests and 12 Playwright tests passed. The isolated suite exercised cross-account reads and writes, single-use recovery and prior-cookie revocation, origin and host restrictions, presence throttling, hidden content, share cards, translation mocks, and Pulse ranking order, ties, windows and reaction eligibility. The final production dependency audit returned zero reports from the npm advisory registry.

A separate loopback production-build instance retained private posts, reactions, bookmarks, replies and notifications after a browser refresh and a full process restart. A small synthetic SQLite WAL file successfully backed up and reopened with `integrity_check` returning `ok`. Neither check used a hosted service. The globe downloads about 980 KiB on disk for its color and country-ID maps when opened, before other assets and overhead. This is a payload inspection, with actual device/network performance left to the beta gate.

## Supabase integration evidence

The isolated PostgreSQL 17 suite applied the checked-in migration, denied direct table access and cross-account changes, rejected an unlinked permanent identity, exercised key revocation and restored ownership, and reopened the same history after a PostgreSQL restart. The fixture supplies claims directly to PostgreSQL. The 13-test Playwright suite exercised the SQLite development backend, including browser closure/reopen, a separate browser profile for recovery, and replay rejection using a local mail fixture. Hosted Supabase Auth, PostgREST, SMTP, Google and Turnstile still need end-to-end acceptance. Follow the [Supabase setup guide](SUPABASE_SETUP.md).

## Current local review

The ten labeled feed fixtures live in an isolated SQLite file. They cover ten country flags, eight content languages, five sample comments and ranked reactions. All 20 interface locales share the same posts and engagement. Arabic and Urdu use right-to-left layout. The current local checks passed ESLint, TypeScript, a Supabase-mode production build, four unit tests, 16 Playwright tests, and the isolated PostgreSQL suite. The fixture feed served all ten requested countries on port 3000, with Pulse scores of 12, 11, 10, 9 and 8. Existing on-device translation, provider fallback, geolocation, recovery and Turnstile still need live acceptance where applicable. See [the deployment runbook](DEPLOYMENT.md).
