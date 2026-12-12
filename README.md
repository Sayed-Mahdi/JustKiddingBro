# NoBio

**No faces. Just funny.**  
**Seriously unserious.**

NoBio is a global anonymous comedy platform. We want to make the world laugh, regardless of identity, nationality or language. The feed is for jokes, sharp observations, relatable comedy, funny stories and satire.

Post anonymously, leave a comedy reaction, add a witty reply or share a joke card. Latest, Trending and Surprise Me make discovery simple. The MVP does not classify jokes or personalize the feed. The Pulse collects the five jokes getting the most laughs, and Daily Comedy Challenges give everyone a new premise. My Space keeps your activity private. Choose a translation language or view the original, and explore actual country activity on the flag-textured globe.

## Run locally

Node.js 24+ is required.

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The server binds to `127.0.0.1` and uses a persistent local SQLite database. The feed starts empty. Try the Daily Comedy Challenge, then open a separate browser profile to leave a laugh or reply. Clearing an unlinked guest's browsing data loses access to that guest’s activity. Joke links and downloadable cards are served by the same local server.

```sh
npm run lint
npm run typecheck
npm run build
npm run test:unit
npx playwright install chromium
npm test
```

Tests use isolated loopback servers and a temporary database. `npm start` serves a production build. Set `NOBIO_LOCAL_MODE=1` only when running that build locally with the development backend enabled. The local API is disabled in production by default.

Local moderation is available to a workspace operator.

```sh
npm run moderate -- queue
npm run moderate -- hide <post-id>
npm run moderate -- restore <post-id>
```

## Development status

Local guest sessions, anonymous posting, owner edits and deletion, six reactions, replies, joke sharing and Story exports, Daily Comedy Challenges, Pulse, My Space, one-time recovery codes, data export, reporting and World Activity are available. Translation uses supported on-device models by default. A reader can opt into an explicitly configured local server fallback. The Supabase backend is available for provider acceptance. Hosted Auth, email, Google and Turnstile require configuration and end-to-end verification. Staffed moderation remains a release gate. Set `NOBIO_PUBLIC_URL` to a trusted origin for canonical URLs and branded share-card URLs when a public deployment is authorized.

| Document | Scope |
| --- | --- |
| [Product specification](docs/product.md) | Current comedy-first scope, voice and compatibility |
| [System architecture](docs/architecture.md) | Target components, feature flows and recovery |
| [Database design](docs/database.md) | Target PostgreSQL tables, constraints and access policies |
| [The Pulse](docs/pulse.md) | Laugh ranking and eligibility |
| [Trust and safety](docs/trust-and-safety.md) | Production security, privacy and moderation |
| [World and language](docs/world-and-language.md) | Presence, country consent and translation |
| [Milestone 0](docs/milestone-0.md) | Historical planning baseline and roadmap |
| [Technical handover](docs/TECHNICAL_HANDOVER.md) | Historical implementation review and cost estimates |

See the [production readiness review](docs/production-review.md) for open launch blockers and translation candidates. For labeled screenshots and restart verification, build the app and run `node scripts/review-capture.mjs /tmp/nobio-review` with Playwright Chromium installed. The script uses a separate loopback port and a temporary SQLite database.

See the [launch readiness audit](docs/LAUNCH_READINESS.md) for the release decision, environment setup, and gated deployment runbook.

See [Supabase setup and acceptance](docs/SUPABASE_SETUP.md) for project configuration, environment variables, migrations and provider tests.

The compact public masthead defaults to **JustKiddingBro**. See the [deployment runbook](docs/DEPLOYMENT.md) for Cloudflare, Supabase, Resend and Vercel setup, costs and launch acceptance.

### Review the populated feed locally

The local sample corpus is stored in the ignored `.local-fixtures/feed.json` file and is intentionally excluded from Git. With that file present, run `npm run fixtures:seed` to add or refresh ten labeled multilingual jokes, comments and reactions in the default `.nobio/development.sqlite` database. The same jokes appear alongside your own posts when you run `npm run dev`, including after a browser, server or WSL restart. The command uses fixed IDs and leaves your posts in place. Production uses Supabase and receives none of these records.

Run `npm run fixtures:cleanup` to remove the fixture posts and the interactions on them. Other posts and activity are preserved. `npm run fixtures:dev` combines seeding and starting the default loopback development server.

### Interface translations

The 20 built-in interface dictionaries live in `lib/interface-messages/`. The interface matches the browser locale on first visit and preserves manual selections. Arabic and Urdu use right-to-left layout. The static catalogs were generated offline with the MIT-licensed [M2M-100 model](https://huggingface.co/facebook/m2m100_418M), then edited for key product controls. Run `npm run test:unit` for coverage and placeholder checks before adding copy. User-generated content uses the separately configured translation provider.
