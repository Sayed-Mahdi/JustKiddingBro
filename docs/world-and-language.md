# World presence and language

## Implemented locally

The header globe opens a keyboard-accessible dialog with actual aggregate data from the local SQLite instance. The geographic globe rotates slowly using an orthographic Canvas 2D projection. Drag, touch and arrow keys rotate the view. Pause and reduced-motion controls keep the view still. A static textured globe appears if Canvas or map data is unavailable. Each flag is mapped onto its country's polygon. The surface and hit testing share a country mask with island components and interior holes. The default view uses muted flag colors. Qualifying activity brightens the corresponding country's surface and animates its illumination. Active Countries dims other land for context. Arcs illustrate connections between qualifying countries using fixed map points. Hover or tap the country itself to get its available rounded stats. The table offers keyboard access to reported countries. The dialog refreshes every 15 seconds while open.

An active guest is a distinct existing guest session that sends a visible-tab heartbeat. Passive browsing still creates no identity. Count the last 30 completed one-minute buckets. Visible guest sessions send heartbeats every 20 seconds. At the country level, also show recent guest joins and public posts over the 24 hours ending at the same bucket boundary. A join is first guest issuance and can be attributed only when the guest chooses country presence. Posts need at least five distinct authors in a country for their volume to appear. Every positive metric requires at least five guests or posts as applicable and is rounded down in fives. Country rows are ordered using displayed counts. Joins are aggregates, with no per-user join stream. The reported active-country total includes only countries meeting the active threshold.

Country choices are self-reported. No service resolves IPs, coordinates, device locale or time zones into a location. The browser stores the preference locally. Enabling aggregate country activity sends the country to the presence endpoint during visible sessions. Switching it off clears the stored presence country when the server receives the update. Posting country is independent and off per post. Authors can later remove the country from their own post. Public pages must avoid adding any other cross-post identifier. External copies of public content and country labels may persist.

The language settings store the default target and original, preferred or manual display mode in browser storage. Fresh sessions prefer on-device translation into the browser language when supported, with English as the default target otherwise. Existing preferences are preserved. A shared translation component handles jokes, comments and threaded replies. Authors can declare a post language. Automatic display modes use declared language or on-device detection when the models are ready. Readers can explicitly request a translation to start a model download, choose the original language manually and switch back to the original. Browser translation runs on the complete text to give the model the full context of the setup and punchline. Translation quality for humor, sarcasm, slang and code switching varies by model and language. Originals remain the source for moderation, links and cards. [Chrome Translator API](https://developer.chrome.com/docs/ai/translator-api) · [Chrome Language Detector](https://developer.chrome.com/docs/ai/language-detection)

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
