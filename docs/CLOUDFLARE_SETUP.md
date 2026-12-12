# Cloudflare setup and release

Everything runs on free plans: static files, one Worker, D1, Workers AI and Turnstile. Going over a free limit returns errors until 00:00 UTC. It never bills.

Production commands use your `npx wrangler login` session through `scripts/wrangler.mjs`. Plain `npx wrangler` in this folder would pick up the translation token in `.env.local` instead, and fail.

1. **Secrets and Turnstile** (done 2026-12-12): `npm run secrets:setup` created the widget, put its public site key in `wrangler.jsonc`, and wrote the secrets to `~/.config/justkiddingbro/production-secrets.json`. Keep a copy in a password manager. Losing `APP_SECRET` unlinks every recovery email.
2. **Operator facts.** Fill in `lib/legal.ts`.
3. **Database.** `npm run db:remote`.
4. **Release.** `npm run deploy`. It refuses while a required setting is missing, uploads the secrets, and attaches the domain.

To review reports, open `/staff` with `STAFF_KEY` and an authenticator app set up with `STAFF_TOTP_SECRET` (time based, 6 digits).

Optional email recovery: `node scripts/wrangler.mjs secret put NOBIO_RECOVERY_MAIL_KEY` (a Resend key) and `NOBIO_RECOVERY_MAIL_FROM`. Without them, recovery keys still work and the email form says it is unavailable.

**Undo a release:** `node scripts/wrangler.mjs rollback`. **Restore the database:** `node scripts/wrangler.mjs d1 time-travel restore justkiddingbro --timestamp=<ISO time>` (last 7 days). **Hide a joke from a terminal:** `npm run moderate -- hide <id> --remote`. Everyday review is at `/staff`.
