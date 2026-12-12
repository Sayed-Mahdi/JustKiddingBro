# NoBio technical handover

This document captures the initial implementation handoff. The [product specification](product.md) records the current comedy-first direction.

**Audience:** ChatGPT, independent architectural reviewer. **Founder:** Sayed.

This report updates the Milestone 0 design with the subsequent instruction to start implementation. The application now runs locally at [http://localhost:3000](http://localhost:3000). The shared local backend uses SQLite and browser-bound guest credentials. Supabase, verified recovery and production controls remain pending. No remote deployment or paid infrastructure was created.

## 1. Architecture and stack

| Component | Implemented locally | Target |
| --- | --- | --- |
| Application | Next.js 16.4.6 App Router, React 19.3.1, strict TypeScript 5.9.3, Tailwind CSS 4.3.3 and Node.js 24 | Same modular monolith, with Vercel Node runtime after approval |
| Data | SQLite WAL through Node's built-in SQLite API, with synchronous, short mutation transactions | Supabase PostgreSQL, migrations, scoped PostgREST RPC and SQL transactions |
| Auth | Random guest token in an HttpOnly cookie, hashed at rest | Supabase anonymous Auth, cookie session refresh and optional in-place email upgrade |
| UX | Responsive root and post routes, client interaction components, generated PNG card route | Server-render public content projection, hydrate private viewer overlay separately, add keyset pagination and public sharing metadata |
| Operations | Local report queue and workspace-operator moderation commands | Restricted roles, live membership and MFA, durable maintenance jobs and telemetry |

The browser calls same-origin Route Handlers. Public browsing can read visible content without creating a session. Local read requests return a combined snapshot with public content and the cookie holder's private overlay, marked private and no-store. Local post pages resolve visible content by opaque UUID. The target uses dedicated public and private endpoints so public content can be rendered without a cookie, and keeps share metadata and image generation on the same visibility contract. Realtime, uploads, public search indexing and AI discovery are deferred. Discovery requires a separate privacy review and removal propagation to embeddings.

## 2. Schema and relationships

### Implemented in SQLite

- `sessions(id, expires)` holds the hash of the guest credential as primary key. `posts(id, owner, body, created, question, hidden)` references that key. The feed index is `(hidden, created DESC, id)`.
- `comments(id, post, owner, parent, body, created, depth)` references posts, sessions and parent comments. The transaction rejects cross-post parents. Depth is constrained to 0–4. The thread index is `(post, created, id)`.
- `likes(post, owner, first, active)` has a composite primary key, a checked active flag and indexes on `(active, first, post)` and `(owner, active)`. It keeps the first activation timestamp across laugh removal and reactivation.
- `bookmarks(post, owner)` has a composite primary key and an owner index. `reports(post, owner, reason, created)` has a composite primary key and accepts only the API's allow-listed reasons. Hidden posts are absent from public reads and viewer activity projections. Reply notifications derive from visible comments at read time.

### Proposed PostgreSQL contract

| Table | Ownership and constraints |
| --- | --- |
| `accounts` | PK references `auth.users.id`; state active, suspended or deleting, with activity and suspension timestamps. Recovery data stays in Auth. |
| `daily_questions` | UUID PK, unique UTC date, body, draft/published/withdrawn state and publication time. |
| `posts` | UUID PK, account FK, optional question FK, plain body, visibility, Pulse eligibility, revision timestamps. Set initial publication time once. |
| `comments` | UUID PK, account and post FK, composite parent FK `(post_id,parent_id)` to `(post_id,id)`. Immutable parent/post relationship and depth derived from the parent within the write transaction. |
| `post_likes` | PK `(post_id,account_id)`, active flag, immutable first activation and eligible/held/excluded state. |
| `bookmarks` | PK `(account_id,post_id)`, created timestamp. |
| `notifications` | Recipient FK, event kind, typed object references, read timestamp; unique recipient/event key. Exclude self-replies and project safe text at read time. |
| `reports` | Reporter FK, exactly one post/comment target, controlled reason, bounded details and state. Partial uniqueness on open reporter/target pairs. |
| `moderation_cases` | Exactly one typed post/comment/account target, priority, state, staff assignment and one open case per target. Reports may link to a case. |
| `moderation_actions`, appeals, `staff_memberships` | Append-only application decision history, linked appeals, and live privileged membership. Require MFA for privileged actions. |
| `rate_buckets`, `mutation_requests` | Scoped subject/time keys, atomic quotas, expiration and per-actor request idempotency with payload digests. |
| `deletion_jobs`, `job_runs` | Retryable deletion phases and lease/checkpoint state. Remove Auth identity last. |

Use PostgreSQL-assigned timestamptz values and opaque UUIDs. Proposed indexes include partial published feed `(published_at DESC,id DESC)`, post and comment history by author and time, prompt responses by question and publication time, threads by `(post_id,parent_id,created_at,id)`, eligible active reactions by `(first_liked_at,post_id)` and `(post_id)`, owner and recency indexes for activity, recipient/time and unread indexes for notifications, and queue/expiry indexes. Lock affected rows in consistent order and handle retries. Validate grants, schema exposure and field projections alongside RLS.

## 3. Authentication and recovery

Locally, the first protected action obtains a 256-bit cookie credential with a 30-day lifetime and a stored SHA-256 digest. HttpOnly and SameSite Strict are set, with Secure on HTTPS. Browsing creates no account. Clearing browser data loses access to the guest's history. Local sessions have no email recovery.

The target creates a Supabase anonymous account on first write with appropriate challenge and quotas. The application derives identity from a validated Supabase JWT and provisions the app account idempotently. Use server-managed refresh handling. A guest can add a verified email through an identity upgrade and verification, then refresh the session and confirm the original UID. A signed-out registered user can request an OTP with account creation disabled. An already-used email leaves the active guest intact until an explicit switch. Lost unlinked credentials are unrecoverable. Validate the pinned Auth release, refresh propagation, concurrent tabs, email conflict, expiry and throttling before inviting users. [Supabase anonymous account conversion](https://supabase.com/docs/guides/auth/auth-anonymous/convert)

## 4. Public, viewer and staff boundaries

Public responses include approved text, public time, object IDs and aggregate counts. Ownership identifiers, email, reporter identities, individual reactions and bookmarks remain private. Use a non-exposed PostgreSQL base schema, default-revoked grants and a narrow API schema. Enable RLS on base tables, using the verified UID for viewer-only reads and active-account requirements for mutations. Published objects require ancestor visibility where applicable. Staff operations check live role and MFA independently and have separate execution grants. Limit definer functions to scoped owners, qualified references, empty search paths and explicit grants. Direct API access must satisfy the same validation and write quotas as app-handler access. SQLite currently enforces these local boundaries through server queries and route authorization. [Supabase row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)

## 5. Pulse and social workflows

Pulse counts active laugh reactions whose first activation is in `(as_of-window, as_of]`. Daily is rolling 24 hours, Weekly is rolling seven days and All time has no lower bound. Show up to five visible posts with nonzero scores, ordered by score descending, publication time descending and UUID ascending. Reject self-reactions. A unique reaction per guest/post and preserved first activation prevent timestamp refreshes when a laugh is removed and re-added. The target also applies account and vote eligibility, challenge-backed signup, durable rate limits, reversible ranking holds and review of abnormal vote concentration. Start with indexed aggregation and measure before adding exact summary counts.

Posting accepts trimmed plain text up to 500 characters and optionally attaches the current UTC prompt. Locally, prompts rotate deterministically from authored comedy prompts. The target stores one staff-scheduled prompt per UTC date. Laughs and bookmarks are set to the explicitly desired state. Comments accept up to 400 characters and validate the same-post parent at write time. Share actions open a permalink, copy it or download a PNG generated from currently visible text. My Space lists the guest's jokes, laughs, replies, bookmarks and reply notifications. Shared links resolve only where this local server is accessible.

## 6. Moderation and threat model

The local report action accepts controlled categories and deduplicates by reporter and post. Operators can inspect counts, hide or restore by post ID with `npm run moderate`. Hidden posts disappear from feed, Pulse, public lookup and PNG requests. The target adds comment reports, cases, staffed queues, role and MFA checks, case-scoped evidence, action audit, appeals and account restrictions.

Local defenses include cookie digest storage, bounded request parsing, strict origin and content-type checks, session-gated writes, parameterized SQL, plain-text rendering, database uniqueness, short write transactions, per-session post and comment limits and no-store responses. Open production risks include guest cycling and coordinated vote manipulation, abuse of account creation, persisted abuse evidence, credential loss, external share copies, admin privileges, dependency risks and unbounded growth. Before handling real-user data, verify RLS and direct API access, implement durable quotas and session revocation, complete deletion/export, incident drills and recovery, and approve privacy/retention and staffed moderation. Initial design proposes up to seven days for abuse buckets, 30 days for ops logs and 90 days after case closure for routine evidence.

## 7. Frontend and design system

The local UI uses an editorial serif display scale and neutral sans-serif controls, ivory surfaces, charcoal type, muted green actions, and one responsive reading column with a desktop Pulse and Daily Comedy Challenge rail. Theme tokens, navigation, focus states, composer, post actions and feedback patterns are reused across the views. Dark mode persists locally. The responsive layout stacks discovery below the reading column on mobile. The next accessibility pass covers announcements, keyboard flows, contrast across both themes, long text and screen-reader use. Public server rendering, skeleton/loading states and pagination need a performance pass.

## 8. Infrastructure cost model

Illustrative monthly USD planning estimates as of December 10, 2026. These are modeled loads. Assume 30 days, one Vercel deployer and one production Supabase project, 12 edge/CDN requests and 8 function requests per DAU/day, 20 ms active CPU and 100 ms at 0.5 GB per invocation, 0.25 MB client transfer and 0.08 MB database egress per DAU/day, and billed Supabase auth MAU equal to 2× DAU. Anonymous browsing without Auth does not create an Auth user. Guest identities that sign in or refresh contribute to billed distinct users. Assume Fast Origin Transfer is at most the modeled client transfer for this scenario. Region example uses Vercel San Francisco rates. [Vercel Pro](https://vercel.com/docs/plans/pro-plan) · [Vercel regional rates](https://vercel.com/docs/pricing/regional-pricing/sfo1) · [Supabase pricing](https://supabase.com/pricing) · [Supabase compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute) · [Auth MAU billing](https://supabase.com/docs/guides/platform/manage-your-usage/monthly-active-users)

| DAU | Auth MAU | Monthly CDN / functions | Client / DB transfer | Production core estimate | Planning envelope |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1,000 | 2,000 | 0.36M / 0.24M | 7.5 / 2.4 GB | ~$45 with Supabase Micro | $45–$60 |
| 10,000 | 20,000 | 3.6M / 2.4M | 75 / 24 GB | ~$50–$95 with Small–Medium | $50–$110 |
| 100,000 | 200,000 | 36M / 24M | 750 / 240 GB | ~$540–$600 with Large and variable origin transfer | $550–$750 |

Base fees are $20 Vercel and $25 Supabase. Supabase adds compute above its $10 credit and $325 for 100,000 over-quota MAU in the largest case. Vercel overage at 100,000 DAU is dominated by about $62 in CDN requests above the 10M allocation, approximately $43 CPU/memory/service before any applicable usage allocations, and $0–$45 modeled origin transfer, offset by the $20 usage credit. Compute sizes are budget placeholders pending load tests. Excludes staging, staff time, email delivery, domains, long-term observability, paid challenge capacity, AI, backup add-ons, taxes and bot traffic. Each additional 100,000 over-quota Auth MAU adds $325. Set alerts and revise with staging load measurements and actual auth conversion.

## 9. Milestone 1 completion plan

1. Keep the pinned scaffold, package scripts, local database isolation and test harness reproducible. Verify Docker and Supabase startup without changing socket permissions.
2. Add versioned PostgreSQL migrations and an exposed RPC schema. Implement explicit grants, RLS and typed public/viewer projections. Run reset and migration upgrade tests.
3. Add server-side Supabase session create/verify/refresh and the in-place email recovery flow. Test UID continuity, conflicts, cross-browser recovery and invalid or expired credentials.
4. Connect publishing, threads, reactions, bookmarks, private history, reporting and Pulse to the same Supabase transaction contracts. Add cursor pagination and exact ranking tests, including boundary timestamps, separation of private data and hidden-card behavior.
5. Add security and operational acceptance for inviting testers. Verify direct API limits, test two guest identities and staff MFA roles, add a restricted queue with audit, and run restore and removal checks. Keep paid services and public deployment behind explicit authorization.

The local build provides real flows for step 1 and a development implementation of the flows in step 4. The Supabase work and production acceptance remain open.

## 10. Docker and repository status

The sandbox reports permission denied for `/var/run/docker.sock`. In that view the socket is mode 0660 and mapped to `nobody:nogroup`; the session omits the host's configured Docker group among its effective groups. A read-only `docker info` outside the sandbox returned Engine 29.7.2. This establishes daemon availability outside the sandbox. It does not isolate filesystem namespace mapping from other sandbox network/socket enforcement. Use a trusted host terminal or approved execution for Docker, verify which WSL distro Docker Desktop integrates with, then use a fresh host login if group membership changed. For a native Engine, use the documented group setup only with the owner's approval. The group is privileged. Avoid permission broadening or alternate unauthenticated daemon listeners. [WSL integration](https://docs.docker.com/desktop/features/wsl/) · [Docker Engine permissions](https://docs.docker.com/engine/install/linux-postinstall/)

The repository is on unborn `master` with no remote or commits. The implementation created `.gitignore`, `package.json`, `package-lock.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.mjs`, `eslint.config.mjs`, `playwright.config.ts`, `app/layout.tsx`, `app/page.tsx`, `app/nobio.tsx`, `app/globals.css`, `app/p/[id]/page.tsx`, `app/api/nobio/route.ts`, `app/api/card/[id]/route.tsx`, `lib/model.ts`, `lib/local.ts`, `scripts/moderate.mjs` and `tests/social.spec.ts`. Milestone 0 created `AGENTS.md`, `README.md`, `docs/architecture.md`, `docs/database.md`, `docs/milestone-0.md`, `docs/pulse.md` and `docs/trust-and-safety.md`. This file consolidates the review and the README now includes local run instructions.

## 11. Verification at handoff

The homepage and empty feed API returned successfully on port 3000. Lint, standalone TypeScript checking and the webpack production build passed. Two Playwright tests passed against a separate temporary database on port 3100. They exercised desktop and mobile layouts, guest ownership, publishing a Daily Comedy Challenge answer, laughs and Pulse, private bookmarks across sessions and reloads, nested replies and notifications, post links, PNG generation, local reporting, hide/restore and rejection of invalid or unauthenticated requests. The development feed remained empty.

The local Supabase CLI reached Docker with approved execution and reported that the NoBio database container did not exist. Local Supabase startup, migrations and Auth integration remain unverified. No Docker permissions were changed.
