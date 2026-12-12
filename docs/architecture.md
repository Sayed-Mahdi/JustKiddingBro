# Architecture

- `next build` exports static files to `out/`. Cloudflare serves them free and without running code.
- `worker/index.ts` answers `/api/*` and `/p/*` only. `/p/<id>` is one static page with that joke's preview text added. A daily cron clears expired rows.
- `lib/api.ts` is the whole API, written against standard `Request` and `Response`. Next development (`app/api/[...path]/route.ts`) and the Worker share it.
- `lib/database.ts` is the slice of the D1 interface the app uses. `lib/dev-database.ts` supplies it over SQLite in `.nobio/d1.sqlite`, running the same `migrations/`.
- D1 has no interactive transactions. A rule that must hold under simultaneous requests belongs inside the SQL statement (`INSERT … SELECT … WHERE`, `UPDATE … WHERE`, `RETURNING`), not in a check before it.
- Public pages are cached in `page_cache` for one to five minutes per language. Removing content or a country label clears the cache at once. A guest's own jokes always come from the tables.
- Sessions: a random token in a `__Host-` HttpOnly cookie. D1 stores its SHA-256 hash. Staff sign in at `/staff` with `STAFF_KEY` and an authenticator code.
- Optional sign-in (`lib/accounts.ts`): recovery key, Google or emailed link. An account is still a guest, and nothing requires one.
  - Google uses the authorization code flow with PKCE, state and nonce, and asks only for `openid`. The return is tied to the starting browser by a cookie. `/recover` finishes it with a same-origin request.
  - An emailed link acts only on the guest that asked for it. A link requested without a guest never touches an existing one, which stops a stranger's link from attaching their address to your guest.
  - Signing in where another guest is active asks first, then moves its activity in one transaction. A guest with its own Google or email link never merges.
  - A recovery key ends every other session. Google and email do not. Signing out with no way back asks for confirmation.
- Translation reserves twice the text from shared daily, monthly and per-minute counters before anything is sent, then returns what was not used. Retries, spares and parallel readers cannot exceed the daily cap.
- Joke cards and the globe are drawn in the visitor's browser.
- Link previews: `/p/<id>.png` is the joke's card. Cloudflare's browser photographs `/card?id=<id>` once, and D1 keeps the newest 2,000 (`lib/cards.ts`). Opening the share menu starts it, so it is usually ready before a social site asks. A trigger deletes the card when the joke is edited, hidden, deleted or loses its country. If the free limit (10 minutes a day, one picture every 10 seconds) is reached or drawing fails, the general `og.png` is served instead.
