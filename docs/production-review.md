# Production readiness review

The current app is a loopback SQLite MVP. Its production build can run locally with the local mode flag. A successful build or UI test provides no evidence that a hosted security boundary exists.

| Area | Release blockers |
| --- | --- |
| Database | Select and provision an authorized hosted project. Implement versioned PostgreSQL migrations, default-deny grants and RLS, and scoped transactional RPCs. Explicitly project public fields, including opt-in country, and keep owner records, exports, settings, presence, reports, recovery and notifications private. Exercise guest, anonymous, recovered, unrelated account and staff access through both application and direct database APIs. Verify pagination, indexes, transactions, backups, restore, migration compatibility and concurrency. |
| Authentication and abuse | Replace instance-local cookies and recovery digests with hosted anonymous auth and a verified recovery flow that preserves ownership. Test revocation, rotation, expiry, refresh and cross-device recovery. Establish rate limits for guest issuance, reactions, posting, reporting and recovery, plus bot challenges, duplicate handling and abuse telemetry. Audit HTTPS, cookie scope, origin/CSRF rules and secrets. |
| Moderation | The local CLI can review reports and hide or restore jokes. Launch needs secure staff roles and MFA, individual reply reports, an accountable review queue, audit logs, abuse and doxxing escalation, an appeal process and reply-level moderation. Define response ownership, retention of evidence and coordinated voting investigation. |
| Privacy | Obtain approval for privacy notices, regional handling, age policy, vendor terms and retention schedules. Independently test aggregation floors, delayed country cohorts, differencing and fake participation. Rehearse export, deletion, backup expiry and purging of derived previews and translation caches. Explain that public copies and third-party shares can outlive the original. Audit CDN caching, headers, logging, telemetry, accessible reporting and incident response. |

A country-based label is attached to an individual joke or reply only after an explicit share choice. It is self-reported. Private choices, browser language, geography inferred from networks, and aggregate participation never supply that field. Removing a public country label changes subsequent application reads and new joke cards. It cannot change a previously downloaded image.

## Translation candidates

No live content was submitted during this review. Keep on-device translation as the first choice, with an original-text view. Treat a hosted fallback as a separate, opt-in integration. Its credentials, endpoint allowlist, routing and quotas belong on the server.

| Candidate | Documented handling and qualification |
| --- | --- |
| Google Cloud Translation Advanced | Google describes brief in-memory processing and no use of submitted content for model training. Advanced has regional endpoints. A first broad-coverage candidate, subject to native-speaker testing of actual required language pairs and region terms. [Cloud Translation data usage](https://docs.cloud.google.com/translate/data-usage) |
| Azure Translator text API | Microsoft documents a no-trace text policy and regional endpoint controls. Evaluate alongside Google on the same privacy and translation-quality fixture set. [Azure Translator secure deployment](https://learn.microsoft.com/en-us/azure/ai-services/translator/secure-deployment) |
| DeepL API Pro | DeepL states contractual text deletion after processing. Evaluate supported pairs and data residency terms before selecting it, then compare humor quality rather than relying on general fluency claims. [DeepL privacy policy](https://www.deepl.com/en/privacy) |
| Self-hosted LibreTranslate | Compatible with the existing opt-in adapter and supports a provider under NoBio's operational control. Adds model hosting, patching, scaling and language-quality work. It is a separate operational choice, not a reason to use a public mirror. [LibreTranslate documentation](https://docs.libretranslate.com/) |

Before using a provider, approve contract, privacy terms, residency, retention, supported languages and cost controls. Test synthetic or editorial multilingual examples for punchline, slang, sarcasm, dialect and line-break preservation. Measure latency, availability, throttling and error cases, and verify that provider calls omit guest IDs, IP addresses and public-country choices. Verify that hidden or deleted jokes cannot be translated through cached output. No provider has been connected to the running app for this review.
