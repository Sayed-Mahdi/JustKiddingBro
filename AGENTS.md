# JustKiddingBro repository instructions

- [Product specification](docs/product.md) defines the current direction. JustKiddingBro is a global anonymous comedy platform with the tagline **No faces. Just funny.** Keep the feed, prompts and replies focused on jokes, wit, relatable comedy, satire and funny stories.
- One tap gives a heart, and six emoji reactions sit in a floating picker. Use Daily Comedy Challenge for the daily prompt, and joke card for the downloadable share asset. Existing database and API compatibility names remain internal. Use the Sunshine & Midnight palette and the original laughing mascot. Keep the voice sophisticated and playful. The MVP has no categories, tags, categorized feeds or personalized recommendations. Preserve Latest, Trending, The Pulse and Surprise Me.
- Sayed is the founder. ChatGPT leads product and technical review. Implementation engineers should surface tradeoffs and verify behavior at the normal entry points.
- Use [Milestone 0](docs/milestone-0.md) for historical architecture context. Keep all work inside this repository and obtain explicit authorization before purchasing services or deploying publicly.
- Keep public responses free of account identifiers, recovery data and private activity. Blindly forwarding database rows to public pages, cards or metadata can expose identity. Use explicit output fields.
- Keep schema changes in versioned D1 migrations under `migrations/`. D1 has no row-level security, so every statement that touches private data must name its owner, and limits that must hold under simultaneous requests belong inside the SQL. Test public, guest, recovered account, different account and staff access.
- Keep real user content and secrets out of source control, logs, local fixtures and previews. Any future automated test records belong in isolated databases. Keep feeds and rankings free of fabricated activity.
- Preserve guest ownership when a recovery identity is added. Route stateful operations through the documented transaction boundaries. Update the relevant design when a product contract changes.
- Use mobile-first, accessible layouts with the same feature coverage on desktop. Check keyboard navigation, focus, small screens, reduced motion and long user-generated text.

- Automatically translate visible jokes, comments and replies into the reader’s application language by default, including The Pulse and challenge feeds. Preserve the original text, shared engagement and View original. Keep a setting to turn automatic translation off. Cache successful results in D1, deduplicate concurrent work and fall back to the original with a retry action. Supersedes earlier manual-first translation notes.

## Current implementation status (2026-12-12)

- Production target is Cloudflare on free plans: a static Next.js export, one Worker (`worker/index.ts`), D1, Workers AI and Turnstile. Supabase and Vercel are gone (git tag `supabase-backend-backup`). See `docs/architecture.md`, `docs/database.md` and `docs/CLOUDFLARE_SETUP.md`.
- `npm run dev` uses the same API and migrations over SQLite in `.nobio/d1.sqlite`. The pre-D1 store `.nobio/development.sqlite` is a backup. Do not delete it.
- Tests: `npm run test:unit` (API, security, translation allowance, locales), `npm test` (browser, dev server), `npm run test:worker` (same browser tests against the release build in the Workers runtime with local D1). Run the last one before a release: it caught `redirect: "error"`, which Workers rejects.
- Wrangler reads `.env.local` by itself. Keep test servers isolated from it, or tests will spend the real Workers AI allowance.
- Run production Wrangler commands through `node scripts/wrangler.mjs`, which uses the OAuth login. The translation token in `.env.local` otherwise overrides it. Production secrets live in `~/.config/justkiddingbro/`, never in the repository.
- Country sharing is opt-in and off by default, through the composer switch. Keep it off by default unless a lawful basis is documented.
- The globe marks countries with a visible, country-labeled joke and sends solid arrows only from those countries to the fictional JustKiddingBro Island. Countries that inspired a JustKiddingBro original get a round badge, a dotted arrow and their own count, always explained on screen. Never count them as visitors, and never add decorative activity.
- Blockers and post-launch work: `docs/LAUNCH_READINESS.md`. Public deployment needs Sayed's explicit approval.
- Moderation rules, limits and the automatic-hold policy are in `docs/trust-and-safety.md`, and legal escalation is in `docs/escalation.md`. The AI check only flags. Never let it remove content on its own.
- Before every push, audit the exact staged tree for credentials, user content, databases and fixture payloads.
