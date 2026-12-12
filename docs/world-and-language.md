# World presence and language

## Implemented locally

The header globe opens a keyboard-accessible dialog. The Earth is drawn with WebGL and rotates slowly. Drag, touch, arrow keys and zoom buttons move it. Reduced motion holds it still, and a Pause motion button appears when reached by keyboard or screen reader. A static picture replaces it when the browser cannot draw it.

A country is active when at least one visible joke publicly says "Someone from" it. Active countries get a flag and a warm highlight. Other land keeps its natural color. Nothing is simulated.

JustKiddingBro Island is a fictional island in the open Pacific (8°N, 135°W) with the yellow mascot flag. Active countries take turns sending a thin curved arrow there, so arrows stand for real, visible, country-labeled jokes. With no such jokes the island has no arrows. The caption says the island is fictional.

The dialog refreshes every 30 seconds while visible. The server recounts at most once a minute, and less often as the site grows, to stay within free database reads. Removing a label or hiding a joke clears the count at once.

The dialog fits one laptop screen: the globe on top and exact, all-time totals below. Countries joined and total members are hidden for now at the founder’s request; the API still counts them. Countries & regions joined counts countries with a visible joke that shows one, so it always matches the flags. Total members counts guest accounts, created on a first post, reply or reaction, without deleted ones. Jokes shared counts visible jokes. Reactions worldwide counts current reactions on them. The separate aggregate setting and guest presence are still recorded but no longer shown.

Country choices are self-reported. No service resolves IPs, coordinates, device locale or time zones into a location. The browser stores the preference locally. Enabling aggregate country activity sends the country to the presence endpoint during visible sessions. Switching it off clears the stored presence country when the server receives the update. Posting country is independent and off per post. Authors can later remove the country from their own post. Public pages must avoid adding any other cross-post identifier. External copies of public content and country labels may persist.

The language settings store the default target and original, preferred or manual display mode in browser storage. Fresh sessions prefer on-device translation into the browser language when supported, with English as the default target otherwise. Existing preferences are preserved. A shared translation component handles jokes, comments and threaded replies. Authors can declare a post language. Automatic display modes use declared language or on-device detection when the models are ready. Readers can explicitly request a translation to start a model download, choose the original language manually and switch back to the original. Browser translation runs on the complete text to give the model the full context of the setup and punchline. Translation quality for humor, sarcasm, slang and code switching varies by model and language. Originals remain the source for moderation. Shared links and cards use the language on screen. [Chrome Translator API](https://developer.chrome.com/docs/ai/translator-api) · [Chrome Language Detector](https://developer.chrome.com/docs/ai/language-detection)

### Optional server translation

Set the server-only `NOBIO_TRANSLATION_URL` to a trusted LibreTranslate-compatible `/translate` endpoint. Supply `NOBIO_TRANSLATION_API_KEY` only if required by that endpoint. Restart the development server after changing either setting. The integration is disabled by default and requires the reader to enable fallback in language settings. Eligible public content is resolved at request time from its ID. The provider receives its text and language parameters. It receives no account identifiers or country data. Originals appear when neither path can translate. [LibreTranslate documentation](https://docs.libretranslate.com/api/operations/translate/)

The browser maintains bounded in-memory detection and translation caches. The fallback coalesces concurrent cache misses and keeps up to 500 translations in process for one hour. Keys include content type and ID, text, source, target and provider endpoint. It rechecks source visibility before serving cached or newly translated text, caps provider misses per minute, and times out provider calls. This local cache and quota are process-scoped. A hosted service requires shared quota enforcement and an explicit provider privacy review. Automated tests use an isolated provider double. No provider is connected to the main local app.

## Country sharing

Cloudflare supplies a country code with each request. It is used only when the guest has turned on "Show my country", which is off by default. The code is saved with each new joke or reply. Turning the composer switch off affects new content, and Settings can clear earlier labels. Cities, coordinates and raw addresses are never stored.

The choice is saved with the guest session, and in the browser until a session exists, so it is asked once and applies to every later joke and reply. The composer preview always shows the exact label the next joke will carry.

**Legal basis (reviewed 2026-12-12, not by a lawyer).** Sharing relies on consent: the visitor turns the switch on. On-by-default has no documented basis, so it stays off:

- The site is offered worldwide in 20 languages, so EU and UK visitors should be assumed. GDPR Article 25(2) requires defaults that do not make personal data public without the person's intervention.
- A switch that is already on is not consent (GDPR Recital 32; CJEU C-673/17, Planet49).
- Legitimate interests would need a written balancing test, and would still meet Article 25(2).

Before changing the default, get written advice from a privacy lawyer, record it here, and update the privacy policy first.

## Globe assets

`scripts/build-globe-earth.py` makes the satellite maps and border lines from NASA Blue Marble Next Generation (July) and Natural Earth 1:50m data, both public domain. `surface-ids.png` maps pixels to countries for selection and comes from `scripts/build-globe-textures.py`. The larger map loads only after zooming in.
