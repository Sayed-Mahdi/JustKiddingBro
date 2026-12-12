# PostgreSQL design

Public terminology follows the [product specification](product.md). Existing table and column names for likes and questions are retained for compatibility. In product terms they store laughs and comedy challenge associations.

This is the migration contract for implementation review. Use UUID primary keys for public objects and timezone-aware timestamps assigned by PostgreSQL. All relationships below are foreign keys unless identified as historical audit references. Use checked values for bounded states and explicit column lists for every external response.

| Table | Fields and invariants |
| --- | --- |
| `accounts` | `id` PK → Auth UID with restricted deletion, `created_at`, `last_active_at`, `status` (active, suspended, deleting), optional `suspended_until`. Recovery data stays in Auth. |
| `daily_questions` | `id`, unique `utc_date`, `body`, `status` (draft, published, withdrawn), `published_at`. Only published prompts whose date has arrived appear publicly. |
| `posts` | `id`, `author_id`, optional `question_id`, `body`, `state`, `pulse_eligible`, `created_at`, nullable `published_at`, `updated_at`. Publication time is set once on first publication and retained on restoration. Public content is plain text. Editing is deferred for the first release. |
| `comments` | `id`, `post_id`, `author_id`, optional `parent_id`, `depth`, `body`, `state`, `created_at`, nullable `published_at`. Unique `(post_id,id)` supports composite parent FK. Parent and post IDs are immutable. Root depth is zero. Child depth derives from its existing parent in the write transaction. |
| `post_likes` | PK `(post_id, account_id)`, `active`, immutable `first_liked_at`, `rank_state` (eligible, held, excluded). An active row is a laugh. Preserve inactive rows while the account and post exist so removing and adding a laugh cannot reset its timestamp. |
| `bookmarks` | PK `(account_id, post_id)`, `created_at`. Private per account. |
| `notifications` | `id`, `recipient_id`, `kind`, `event_key`, typed nullable references to post or comment, `created_at`, nullable `read_at`. Unique `(recipient_id,event_key)`. Store no actor handle or content excerpt. |
| `reports` | `id`, `reporter_id`, optional `post_id` and `comment_id` with exactly one populated, `reason`, bounded optional `details`, `created_at`, `state`. Partial uniqueness per reporter and target while open. |
| `moderation_cases` | `id`, exactly one typed target (post, comment or account), `priority`, `status`, optional `assignee_id`, `opened_at`, `closed_at`. At most one open case per target. Multiple reports can reference a case. |
| `moderation_actions` | `id`, `case_id`, staff actor, action, reason, prior and next status, `created_at`. Append-only for application roles. Appeals create review records with case ID, appellant, state, decision and reviewer. |
| `staff_memberships` | Staff Auth UID, role, active state, grant and revoke timestamps. Check live membership and stronger authentication on each privileged action. |
| `rate_buckets` | PK `(scope,subject_key,bucket_start)`, atomic count, `expires_at`. Subject keys are scoped account identifiers or short-lived keyed network hashes from trusted ingress. |
| `mutation_requests` | PK `(account_id,operation,request_id)`, request digest, result reference, `expires_at`. Reject key reuse with different input. Store IDs and result codes only. |
| `deletion_jobs` | Private request ID, account reference while active, phase, retry metadata and timestamps. Keep completion receipts minimal and clear the account reference before final removal. |
| `job_runs` | PK `(job_name,scheduled_for)`, state, lease expiration, checkpoint and timestamps. |

## Access and transactional rules

Place base tables in a non-exposed schema, enable RLS, revoke implicit access and allow only named operations through an exposed API schema. Public operations expose visible text, dates, opaque object IDs and aggregate counts. Viewer operations derive UID from Auth, require active status for engagement and scope private data by ownership. Suspended users can access account controls, moderation notices and appeals. Staff never inherit blanket public API privileges. Use hardened, narrowly scoped definer functions only where needed, with an empty search path, qualified references, dedicated ownership and explicit execution grants. Maintenance uses a separate privileged path. Test grants and serialized response fields as well as RLS.

States for posts and comments are pending, published, hidden and deleted. A public post must be published. A public comment must also belong to a published post. Render permitted descendants through redacted tombstones, with filtered counts matching visible comments. Enforce body limits and allowed transitions in the database. Cascade or explicitly purge per the deletion workflow. Keep active support evidence in a restricted store with expiry and minimize retained audit fields.

Process content creation, parent validation, notification insertion and idempotency recording in one transaction. Laugh and bookmark endpoints set a desired state, with idempotency keys protecting retries of earlier requests. Lock or conditionally update the relevant account and target rows around stateful writes. Use a fixed lock order for multi-row operations and retry transient serialization or deadlock failures. Rank from committed reactions and eligibility state. A moderation transaction changes visibility, case state and audit together. Queue external work after commit through durable jobs when needed.

## Indexes and verification

- Partial published feed index on `(published_at DESC,id DESC)`. Index posts by author and timestamp and prompts by question ID and publication timestamp.
- Index comments by `(post_id,parent_id,created_at,id)` and separately by author and timestamp.
- Start Pulse with partial indexes over active eligible reactions on `(first_liked_at,post_id)` and `(post_id)`. Index reactions and bookmarks by account and recency for My Space. Index notifications by recipient and recency with an unread partial index.
- Add queue indexes by case status, priority and age and indexes on referencing FK columns when not covered by the above. Add expiry indexes on temporary records.
- Test two independent guest UIDs, an upgraded UID, suspended users, anonymous API requests and staff scopes. Include removed-content reads across cards and notifications, cross-post reply rejection, duplicate writes, concurrent changes to laughs, visibility races and deletion retries.

SQLite adds `likes.kind`, `posts.edited`, `pulse_entries`, `recovery`, and `guest_tokens` for the local MVP. Recovery and session tokens are random and only digests persist. Challenge IDs, ownership, bookmarks and reaction timestamps remain compatible. The MVP does not persist or query joke categories. Hosted RLS remains specified above.
