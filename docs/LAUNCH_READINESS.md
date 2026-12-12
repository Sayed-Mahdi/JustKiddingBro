# Launch readiness (2026-12-12)

Built for free Cloudflare plans. Setup and release steps: [CLOUDFLARE_SETUP.md](CLOUDFLARE_SETUP.md).

## Blocking the public launch

| Blocker | Who |
| --- | --- |
| API token lacks D1 and Turnstile permissions (last checked: 401 and 403) | Sayed |
| Turnstile widget and site key | Sayed |
| Operator name, contact, minimum age, governing law and date in `lib/legal.ts` | Sayed |
| Production secrets (`npm run secrets:setup`) | Sayed, in a private terminal |
| Remote migration, first deploy, then smoke test on the real domain | After approval |

`npm run release:check` fails until the first three settings exist.

## Only provable after the first deploy

Cloudflare's country value on real requests, real Turnstile challenges, translation through the Workers AI binding, D1 latency and CPU time on Cloudflare's hardware.

## After launch

Email recovery (needs Resend), remaining wording in 17 interface languages, humor quality of translations, legal review of the policy pages, error alerts.
