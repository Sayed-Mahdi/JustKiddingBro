# System architecture

The system supports the [comedy-first product specification](product.md). Use joke and laugh terminology in public interfaces and keep storage compatibility intact.

Use a TypeScript modular monolith. Next.js App Router serves the web application and request handlers. Tailwind implements shared typography, spacing, color and component tokens. Supabase provides Auth and PostgreSQL. Vercel is the proposed web host after approval. Keep ranking, ownership and moderation rules in the database transaction layer so concurrent requests share the same invariants. Public navigation should remain usable before JavaScript loads.

```mermaid
flowchart LR
  B[Browser] --> W[Next.js web and request handlers]
  W --> A[Supabase Auth]
  W --> R[Restricted public and viewer APIs]
  W --> S[Restricted staff API]
  R --> P[(PostgreSQL)]
  S --> P
  J[Scheduled bounded jobs] --> P
```

| Surface | Contract |
| --- | --- |
| Comedy Feed | Latest is chronological and Trending is driven by eligible laughter. Surprise Me selects a random visible community joke. The MVP skips categories and personalization. |
| Joke and replies | Public opaque URL at `/p/:id`. Plain text with accessible wrapping. Comments use cursor-paginated top-level threads and paginated child replies with a proposed maximum depth of four. Removed comments can render an author-free tombstone to preserve visible replies. Removed posts suppress the entire public thread. |
| Joke cards and links | Copy canonical URL or use Web Share where supported. A wide or Story-format server-rendered PNG joke card and social preview use only the currently public post projection. Render Unicode and long text predictably, with a bounded excerpt and canonical URL. |
| Daily Comedy Challenge | One staff-scheduled comedy prompt per UTC date. Entries appear in the feed with an optional challenge ID. Show a deliberate empty state if no prompt is scheduled. |
| The Pulse | Global top five by eligible laughs under the [ranking contract](pulse.md). |
| My Space | Server-authorized, independently paginated tabs for jokes, laughs, replies, bookmarks and notifications. Show status on owned moderated content. Use generic unavailable states for removed content encountered through activity elsewhere. |
| Notifications | In-app alerts for replies and moderation outcomes. Omit self-replies, collapse retries with event keys and resolve current visibility at read time. Poll on entry and focus. |
| Staff | Separate access-controlled review surface for queue triage, content actions, appeals and prompt scheduling. |
| AI discovery | Later opt-in product review. Eligible public text only, with deletion propagation to embeddings and provider review before processing. Shared feeds and rankings remain independent of discovery. |

## Request and deployment boundaries

Public reads run without viewer cookies through a narrow database API and an explicit projection. Start with uncached content-dependent responses, including cards and metadata, so a moderation action takes effect on the next read. Keep viewer overlays, My Space, auth and staff routes dynamic and private with `Cache-Control: no-store`. Public links and downloaded copies can be retained by recipients or external preview caches. Feed and Pulse empty states use real available content only.

Browser requests use same-origin Next.js handlers. Supabase Auth uses a server-managed cookie session with refresh handling, secure production cookies and session verification on protected actions. Public pages may hydrate a private per-viewer action overlay through a separate request. Use scoped database roles, expose only the API schema through PostgREST, derive viewer identity from the validated JWT and apply durable limits inside callable mutations because direct API access may bypass web middleware. See [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security).

Use isolated local, staging and production credentials and data. Keep preview deployments gated and disconnected from production. Choose co-located web compute and database regions after launch-market review. Schedule cleanup and reconciliation as bounded, retryable database jobs with leases or a single-run lock, checkpoints and recorded outcomes. Keep online requests independent of schedule delivery. Validate runtime limits before selecting any external scheduler. [Vercel runtimes](https://vercel.com/docs/functions/runtimes)

Measure request duration and errors, auth failures, mutation throttles, ranking query load, job age and moderation queue age using aggregate telemetry and redacted correlation IDs. Apply backward-compatible migrations before dependent web releases. Rehearse restore and reapply outstanding deletion requests before reopening a restored environment.

## Anonymous identity and recovery

1. Browsing creates no account. On the first action requiring ownership, challenge as needed and create a Supabase anonymous session. Serialize bootstrap in the client, reconcile tabs using the current session, and provision the private account row idempotently from the validated auth UID before the write.
2. Store all ownership against that UID. Public posts and replies have independent opaque IDs, with no cross-thread author handles. Explain that clearing browser data or signing out can strand guest activity.
3. From My Space, a guest can add a verified email to the live identity. Use Supabase identity upgrade and email verification. Prefer email OTP entered in the originating browser for upgrade. After verification, refresh the session, confirm the same UID and reload activity. Verify this sequence against the pinned local Auth release before shipping. [Supabase conversion guide](https://supabase.com/docs/guides/auth/auth-anonymous/convert)
4. Returning users recover with an email OTP with account creation disabled on the sign-in path. Use generic responses to discourage enumeration and rate-limit by network and destination. Reauthenticate for identity changes and account deletion. Use verified email only for authentication and required account notices.
5. An already-used email is an identity conflict. Keep the current guest session intact and offer another email or a clearly confirmed switch to the existing account. Automatic transfer would affect ownership, bans and laugh uniqueness. Defer any merge until a separate dual-proof design is approved.
6. A lost unlinked session has no supported ownership recovery. Registered sign-in on a device that already has guest activity requires a clear choice before replacing the active session. In-place upgrade preserves jokes, laughs, replies, bookmarks and notifications.

## Global participation

The [world presence and language design](world-and-language.md) defines aggregate country cohorts, post-level consent and on-device translation with original text retained. The globe uses locally measured activity while the Supabase path is pending.

The local MVP supports additive SQLite reaction types, owner edits/deletion, first-entry Pulse notices and single-use same-instance guest recovery. These local contracts do not establish hosted RLS or production readiness. See [the product specification](product.md).
