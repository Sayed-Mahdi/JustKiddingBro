# Cloudflare setup and release

Everything runs on free plans: static files, one Worker, D1, Workers AI and Turnstile. Going over a free limit returns errors until 00:00 UTC. It never bills.

1. **API token.** Dashboard → My Profile → API Tokens → edit the existing token and add: Account · D1 · Edit, Account · Workers Scripts · Edit, Account · Turnstile · Edit, Zone · Workers Routes · Edit, Zone · DNS · Edit, Zone · Zone · Read (zone `justkiddingbro.com`). The value in `.env.local` does not change.
2. **Turnstile.** Dashboard → Turnstile → Add widget → hostname `justkiddingbro.com`, mode Managed. Put the site key in `wrangler.jsonc` (`TURNSTILE_SITE_KEY`). It is public. Keep the secret key for step 4.
3. **Operator facts.** Fill in `lib/legal.ts`.
4. **Secrets.** In a private terminal: `npm run secrets:setup`. It creates the app secret and staff sign-in, and asks for the Turnstile secret key.
5. **Database.** `npm run db:remote`.
6. **Release.** `npm run deploy`. It refuses while a required setting is missing, and attaches the domain.

Optional email recovery: `npx wrangler secret put NOBIO_RECOVERY_MAIL_KEY` (a Resend key) and `NOBIO_RECOVERY_MAIL_FROM`. Without them, recovery keys still work and the email form says it is unavailable.

**Undo a release:** `npx wrangler rollback`. **Restore the database:** `npx wrangler d1 time-travel restore justkiddingbro --timestamp=<ISO time>` (last 7 days). **Hide a joke from a terminal:** `npm run moderate -- hide <id> --remote`. Everyday review is at `/staff`.
