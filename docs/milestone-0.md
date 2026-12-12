# Milestone 0 engineering report

This is a historical planning baseline. The [product specification](product.md) records the current comedy-first direction.

**Review requested from ChatGPT, product and technical lead. Founder decisions belong to Sayed.**

NoBio can start as one web application backed by a managed PostgreSQL database. The hardest work is enforcing public anonymity across every output, preserving ownership through guest recovery and operating moderation. Build those boundaries alongside the first public write path.

## Workspace and environment

| Check | Observed |
| --- | --- |
| Working directory | `/home/sayed/projects/nobio`, which resolves to `~/projects/nobio` |
| Git | 2.43.0. Unborn `master` branch and no configured remotes. The initial workspace had no tracked application files. |
| OS | Linux on WSL2, kernel 6.18.33.2 |
| Runtime and package tools | Node.js 24.20.0, npm 11.19.0 and Corepack present. No pnpm or Yarn on PATH. |
| Containers | Docker 29.7.2 and Compose 5.5.0 installed. Docker socket access denied in this session. Container startup remains unverified. |
| Other CLIs | Supabase, psql and Vercel CLIs absent from PATH. |
| Framework baseline | Local Node clears the documented Next.js minimum. Select exact supported versions and pin them after review. [Next.js installation](https://nextjs.org/docs/app/getting-started/installation) |

Keep the repository on the Linux filesystem for development. The first implementation milestone should verify WSL Docker connectivity, bring up the pinned Supabase CLI stack, and confirm local email capture and Auth verification through a browser. Record reproducible npm commands and a lockfile during scaffolding. This milestone added Markdown only.

## Recommended decisions

| Decision | Rationale and review point |
| --- | --- |
| Adopt Next.js App Router, TypeScript, Tailwind, Supabase Auth and PostgreSQL | A modular monolith keeps writes, moderation and ranking in one transactional system. Keep SQL migrations, grants and Auth assumptions explicit to contain provider coupling. Confirm hosting settings and region after the launch market is selected. |
| Create a guest identity at first write | Public readers can browse without an account. Stable internal ownership supports private activity and limits, and email verification upgrades the same UID. Test current Auth behavior with real configuration before inviting users. |
| Use rolling Pulse windows and count laugh reactions by event time | The feed already covers recency. Event-time ranking gives old posts a route back into Pulse and bounded windows can be explained in the UI. All time favors existing leaders by definition. Keep Daily and Weekly prominent. |
| Launch with text, in-app notifications and generated PNG cards | This covers the core user loop while keeping abuse review, rendering and data retention tractable. Defer uploaded media, real-time push, search indexing and AI discovery. |
| Use one public content projection with live visibility checks | Feed, direct links and share cards must reflect removal. Start without a CDN cache for content and measure the resulting load. Externally cached previews and downloaded files can persist. |

See the [architecture](architecture.md), [database contract](database.md), [Pulse specification](pulse.md) and [trust and safety requirements](trust-and-safety.md) for implementation detail.

## Product and design direction

Prototype the reading, composing and replying flow in a narrow mobile viewport first. Use editorial typography, generous line spacing, restrained color and a clear distinction between content and actions. On desktop, use available width for navigation and a Pulse or Daily Comedy Challenge rail while keeping the reading column comfortable. Use the share card as a recognizable expression of the same typographic system. Do a keyboard, screen-reader, contrast and reduced-motion pass before beta. Use real empty states for the initial feed, Pulse and My Space.

## Main weaknesses and mitigations

| Weakness | Mitigation and verification |
| --- | --- |
| Public anonymity can be mistaken for untraceability | Use clear user-facing copy and verify that every public payload omits internal identity and recovery data. Users may still reveal their identity through writing and context. |
| Guest sessions are fragile, and an existing email creates a conflict | Explain session loss at a relevant moment. Verify same-UID upgrade in browser tests and preserve guest sessions on identity conflicts. Defer merging. |
| Low-friction accounts make fake engagement cheap | Apply layered limits and reversible ranking holds. Monitor concentrated voting and establish moderator coverage. Email verification alone is an incomplete signal of unique people. |
| A public feed amplifies harmful content and can overrun review capacity | Require staffed report handling before broad release. Provide reversible visibility controls and practice emergency response during invite-only beta. |
| Ranking can entrench early leaders or encourage low-quality viral posts | Offer rolling windows and keep a separate chronological feed. Review the initial ranking distribution from actual use before changing eligibility. |
| All-time aggregation and live visibility reads can become hotspots | Set a beta load envelope and test query plans and response times. Introduce summaries only after profiling, and test removal against every public entry point. |
| Auth delivery, backup and scheduling depend on vendor configuration | Verify OTP delivery, expiry, service quotas, restore and bounded job recovery in staging. Track the cost envelope and avoid provider commitments during Milestone 0. |
| AI discovery can re-expose removed content or surface sensitive associations | Gate on a dedicated privacy review, limited data scope, removal propagation and quality evaluation. |

## Roadmap and exit criteria

| Milestone | Deliverables and exit criteria |
| --- | --- |
| 0 · Review | Review these documents. Settle user-facing anonymity language, recovery and collision behavior, Pulse semantics and beta operating scope. |
| 1 · Foundations | Pin dependencies and launch local Supabase. Build migrations, scoped data access and guest upgrade/recovery. Prove UID continuity, account isolation, direct-API permissions and session edge cases. Establish repository CI and accessible design foundations. |
| 2 · Private alpha | Ship chronological feed, publishing, threaded replies, laughs, share links and PNG joke cards, bookmarks and My Space with in-app notifications. Include reporting and staff hide/restore before allowing outside alpha testers. Exercise mobile and desktop flows, retries and removal across public and private surfaces. |
| 3 · Invite-only beta | Add Pulse, Daily Comedy Challenge scheduling, abuse controls, account deletion and export workflow, moderation and appeals operations. Verify exact rankings, operational telemetry, load limits and restore and incident drills. Use invited participation with real empty states. |
| 4 · Public readiness | Review launch jurisdictions and age policy, approve terms, moderation coverage, infrastructure costs and operational thresholds. Obtain explicit founder authorization for public release. |
| Later · AI discovery | Define discovery affordances, embedding eligibility, provider boundaries, evaluation criteria and removal propagation. Run a controlled evaluation before any launch decision. |

## Review decisions to record

1. Confirm rolling laugh windows, exclusion of self-reactions and one effective laugh per account per joke.
2. Confirm verified email OTP as the initial recovery method, in-place guest upgrades and the explicit existing-account switch.
3. Confirm initial audience, age policy, jurisdictions, moderation staffing and escalation ownership.
4. Approve initial retention targets, region and vendor settings when the operational footprint is known.
5. Set the beta traffic envelope, latency and recovery targets, and support review cadence before beta acceptance.

At the Milestone 0 handoff, application scaffolding and infrastructure provisioning had yet to begin. See the README for current local status.
