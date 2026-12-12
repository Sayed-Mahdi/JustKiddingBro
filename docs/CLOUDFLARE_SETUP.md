# Cloudflare setup and release

Everything runs on free plans: static files, one Worker, D1, Workers AI and Turnstile. Going over a free limit returns errors until 00:00 UTC. It never bills.

Production commands use your `npx wrangler login` session through `scripts/wrangler.mjs`. Plain `npx wrangler` in this folder would pick up the translation token in `.env.local` instead, and fail.

1. **Secrets and Turnstile** (done 2026-12-12): `npm run secrets:setup` created the widget, put its public site key in `wrangler.jsonc`, and wrote the secrets to `~/.config/justkiddingbro/production-secrets.json`. Keep a copy in a password manager. Losing `APP_SECRET` unlinks every recovery email.
2. **Operator facts.** Fill in `lib/legal.ts`.
3. **Database.** `npm run db:remote`.
4. **Release.** `npm run deploy`. It refuses while a required setting is missing, uploads the secrets, and attaches the domain.

To review reports, open `/staff` with `STAFF_KEY` and an authenticator app set up with `STAFF_TOTP_SECRET` (time based, 6 digits).

## Optional sign-in

Recovery keys need no setup. Google and email stay hidden or say they are unavailable until their values exist. Each command asks for the value, so it never appears in the shell history.

**Google** (free). In Google Cloud Console, create a project, then set up Google Auth Platform:
- Branding: app name, support email, home page `https://justkiddingbro.com`, privacy policy `https://justkiddingbro.com/privacy`, terms `https://justkiddingbro.com/terms`, authorized domain `justkiddingbro.com`.
- Audience: External, then Publish app. While it is in Testing, only listed test users can sign in.
- Data access: only `openid`.
- Clients: type Web application, authorized redirect URI exactly `https://justkiddingbro.com/recover`. No JavaScript origin is needed.
- `node scripts/wrangler.mjs secret put GOOGLE_CLIENT_ID`, then the same for `GOOGLE_CLIENT_SECRET`.

**Email** (Resend free plan). Cloudflare's own email sending to any address needs the paid Workers plan, so it is not used.
- Add and verify the sending domain in Resend, and add the DNS records it shows to Cloudflare DNS. Create an API key limited to sending.
- `node scripts/wrangler.mjs secret put NOBIO_RECOVERY_MAIL_KEY`, then `NOBIO_RECOVERY_MAIL_FROM`, for example `JustKiddingBro <signin@justkiddingbro.com>`.
- The free plan pauses sending at its daily limit. The app then asks the visitor to try later.

**Undo a release:** `node scripts/wrangler.mjs rollback`. It cannot go back past the release that added the `Clock` Durable Object (2026-12-12). **Restore the database:** `node scripts/wrangler.mjs d1 time-travel restore justkiddingbro --timestamp=<ISO time>` (last 7 days). **Hide a joke from a terminal:** `npm run moderate -- hide <id> --remote`. Everyday review is at `/staff`.
