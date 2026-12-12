# JustKiddingBro product specification

**No faces. Just funny.**  
**Seriously unserious.**

JustKiddingBro is a global anonymous comedy and entertainment platform. The mission is to make the world laugh, regardless of identity, nationality or language. Jokes, witty observations, satire, funny stories and replies that build on the bit belong in the feed. There are no public profiles, usernames or follower counts.

## MVP

- **Write and publish.** Start with an empty composer and a direct publishing action. Keep the Challenge button and the “Show my country” switch in the composer, with the same choice in private settings. Start the homepage with the composer below the compact sunshine-yellow masthead. Keep jokes unclassified. The MVP has no categories, tags, categorized feeds or personalized recommendation algorithm. Revisit categories only if observed use demonstrates a need.
- **Discover.** Latest shows recent visible jokes. Trending shows jokes with eligible laughs over the rolling daily window. Surprise Me draws a random visible community joke and offers a clear empty state. The editor’s homepage quotations are separately labeled and never enter community discovery.
- **React.** One active reaction per guest per joke, with replacement instead of accumulation. One tap gives a ❤️ heart. Holding, hovering or the down arrow opens six emojis. The heart, 😂 Made me laugh, 🤣 Absolutely hilarious, 💀 I’m dead and 😭 Too funny qualify for Pulse. 🤡 Clown moment and 🫠 Painfully relatable are contextual reactions and count in the total shown on the joke.
- **The Pulse.** Reached only through its own tab. Each ranked joke appears once, as a full card. Up to five jokes, ordered by eligible laughs with stronger visual emphasis for first place. Today and This Week are rolling 24-hour and seven-day windows. All Time aggregates eligible reactions. The full view supports direct reactions, replies, bookmarks and sharing. The local app records one private entry notice per joke when it first enters a window due to a reaction change.
- **Daily Comedy Challenge.** Opened with the Challenge button in the composer. Explore submissions appears only in that mode. One prompt per UTC day, the same for everyone, from 100 written in `lib/challenges.json` in all 20 languages. Submissions show the prompt they answer. Submit anonymously or view genuine submissions.
- **Share.** Keep stable public joke links, device sharing where available, intent links for X and WhatsApp, wide and Story-format joke cards in one "Share a laugh" menu (`app/share-menu.tsx`), and Open Graph and X Card metadata. A shared link shows that joke's own yellow card and opens that joke. The device share sheet gets the card and the link together where it accepts files. Saving an image also copies the link, because an image cannot hold one. Links, previews and pictures use the words and language on screen when the reader shares. View original shares the original. Cards omit account details. Public preview delivery requires a configured, reachable URL.
- **My Space.** Keep published jokes, reacted-to jokes, replies, bookmarks, received counts, Pulse appearances, notifications and preferences private. Authors can edit or delete their jokes. A one-time recovery key, Google or an emailed link can bring a guest back on another device. All are optional, and names, photos and addresses are never shown. JSON export and deletion require the active guest.
- **Language and world.** Choose from 20 interface languages using a searchable global picker. On first visit, match the browser’s languages and fall back to English. Persist an explicit choice without registration. Automatically translate visible jokes, comments and replies into the reader’s language by default across all feeds, challenges and The Pulse. Use a configured server provider with an installed browser model as fallback. Retain View original and an optional off setting. Bound concurrent work and show the original with retry on failure. Preserve translation caching and the optional server provider. Keep the rotating flag-textured globe and genuine delayed country aggregates. Any unsupported translation should leave the original readable. Country is detected from the trusted edge. Public labels and country-level globe activity require separate opt-ins under My Space.

## Brand and moderation

Use Sunshine & Midnight. The core palette is sunshine yellow `#FFDF59`, midnight `#171717`, warm cream `#FFF8DD` and white `#FFFFFF`. Use the original seven-expression SVG mascot, handwritten accents and readable editorial typography. Keep safety, privacy and recovery messages direct. Red is reserved for errors, destructive actions and selected illustration details.

The comedy-only scope is editorial and can be enforced through reports and review. Humor does not change rules about doxxing, harassment, threats or abuse. Editorial material has no author account, country, fabricated engagement or other community metadata.

## Compatibility and release scope

The local SQLite path preserves stored post IDs, guest ownership, legacy `likes` records and prompt associations. Existing likes default to the eligible laugh reaction and retain their first timestamps. New local schema fields are additive, and old local endpoints remain compatible. Supabase migrations, hosted recovery, production rate and abuse controls, and operational moderation remain pending.

Public author labels use **Someone from [country]** for an explicit joke or reply disclosure, or **Someone somewhere** otherwise. The label describes a single item and never identifies a public account. Quote cards use the same public joke label. An author can remove the country from their own joke or reply.
