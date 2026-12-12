# Architecture

- `next build` exports static files to `out/`. Cloudflare serves them free and without running code.
- `worker/index.ts` answers `/api/*` and `/p/*` only. `/p/<id>` is one static page with that joke's preview text added. A daily cron clears expired rows.
- `lib/api.ts` is the whole API, written against standard `Request` and `Response`. Next development (`app/api/[...path]/route.ts`) and the Worker share it.
- `lib/database.ts` is the slice of the D1 interface the app uses. `lib/dev-database.ts` supplies it over SQLite in `.nobio/d1.sqlite`, running the same `migrations/`.
- D1 has no interactive transactions. A rule that must hold under simultaneous requests belongs inside the SQL statement (`INSERT … SELECT … WHERE`, `UPDATE … WHERE`, `RETURNING`), not in a check before it.
- Public pages are cached in `page_cache` for one to five minutes per language. Removing content or a country label clears the cache at once. A guest's own jokes always come from the tables.
- Sessions: a random token in a `__Host-` HttpOnly cookie. D1 stores its SHA-256 hash. Staff sign in at `/staff` with `STAFF_KEY` and an authenticator code.
- Translation reserves twice the text from shared daily, monthly and per-minute counters before anything is sent, then returns what was not used. Retries, spares and parallel readers cannot exceed the daily cap.
- Joke cards and the globe are drawn in the visitor's browser.
