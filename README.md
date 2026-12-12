# JustKiddingBro

**No faces. Just funny.**  
**Seriously unserious.**

JustKiddingBro is a global anonymous comedy platform. We want to make the world laugh, regardless of identity, nationality or language. The feed is for jokes, sharp observations, relatable comedy, funny stories and satire.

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

Tests use isolated loopback servers and a temporary database. `npm run test:worker` runs the browser tests against the release build in the Cloudflare Workers runtime with a local D1 database.

Local moderation is available to a workspace operator.

```sh
npm run moderate -- queue
npm run moderate -- hide <post-id>
npm run moderate -- restore <post-id>
```

## Development status

Ready for a first deployment once the settings in [launch readiness](docs/LAUNCH_READINESS.md) exist.

| Document | Scope |
| --- | --- |
| [Product specification](docs/product.md) | Current comedy-first scope, voice and compatibility |
| [System architecture](docs/architecture.md) | How the static app, Worker and D1 fit together |
| [Database design](docs/database.md) | Migrations, triggers and free-plan budgets |
| [The Pulse](docs/pulse.md) | Laugh ranking and eligibility |
| [Trust and safety](docs/trust-and-safety.md) | Production security, privacy and moderation |
| [World and language](docs/world-and-language.md) | Presence, country consent and translation |
| [Milestone 0](docs/milestone-0.md) | Historical planning baseline and roadmap |
| [Cloudflare setup](docs/CLOUDFLARE_SETUP.md) | Production settings, release, rollback and restore |

The masthead name defaults to **JustKiddingBro**.

### Review the populated feed locally

The local sample corpus is stored in the ignored `.local-fixtures/feed.json` file and is intentionally excluded from Git. With that file present, run `npm run fixtures:seed` to add or refresh ten labeled multilingual jokes, comments and reactions in the default `.nobio/development.sqlite` database. The same jokes appear alongside your own posts when you run `npm run dev`, including after a browser, server or WSL restart. The command uses fixed IDs and leaves your posts in place. Production uses Supabase and receives none of these records.

Run `npm run fixtures:cleanup` to remove the fixture posts and the interactions on them. Other posts and activity are preserved. `npm run fixtures:dev` combines seeding and starting the default loopback development server.

### Interface translations

The 20 built-in interface dictionaries live in `lib/interface-messages/`. The interface matches the browser locale on first visit and preserves manual selections. Arabic and Urdu use right-to-left layout. The static catalogs were generated offline with the MIT-licensed [M2M-100 model](https://huggingface.co/facebook/m2m100_418M), then edited for key product controls. Run `npm run test:unit` for coverage and placeholder checks before adding copy. User-generated content uses the separately configured translation provider.
