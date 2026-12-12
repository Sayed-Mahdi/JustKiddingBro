# Launch readiness (2026-12-12)

Built for free Cloudflare plans. Setup and release steps: [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md).

## Blocking the public launch

| Blocker | Who |
| --- | --- |
| Operator name, contact, minimum age, governing law and date in `lib/legal.ts` | Sayed |
| Approval for the remote migration and first deploy, then a smoke test on the real domain | Sayed |

Ready: Wrangler OAuth, empty production D1 with one pending migration, Turnstile widget, production secrets, domain in the same account with no conflicting records.

## Only provable after the first deploy

Cloudflare's country value on real requests, real Turnstile challenges, translation through the Workers AI binding, D1 latency and CPU time on Cloudflare's hardware.

## After launch

Google and email sign-in credentials (see CLOUDFLARE_SETUP.md), remaining wording in 17 interface languages, humor quality of translations, legal review of the policy pages, error alerts.
