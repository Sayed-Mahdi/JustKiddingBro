# Supabase setup and acceptance

The production backend uses native Supabase Auth and PostgreSQL. People can read without a session. Their first write obtains an anonymous session after verification. The server stores Supabase session cookies with HttpOnly, SameSite=Lax and a persistent expiration. Use HTTPS for secure cookies. Revocation, expired refresh tokens and cleared browser data can end access. Recovery remains optional.

The migration maps Supabase identities to a private account that owns jokes, discussions, reactions, bookmarks, notifications and Pulse appearances. Email verification and Google linking are designed to keep the initiating Supabase identity. Recovery keys are generated in PostgreSQL from 32 random bytes, stored as SHA-256 digests, expire after a year and are revocable and single-use. Key redemption moves access to the new anonymous identity in one transaction. There is no direct API access to the private tables. Explicit RPC grants, verified claims, ownership checks and explicit public projections form the access boundary.

## Provision an approved test project

1. In the Supabase dashboard, create a Free project in the approved region. Generate a unique database password and put it in your password manager. Use synthetic records for staging. Leave Data API exposed schemas at their defaults and keep `nobio_private` out of exposed schemas and search paths.
2. From the repo root, log in with the Supabase CLI. Verify the ref in the dashboard before linking. Review the dry run before applying the migration.

   ```sh
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   npx supabase db push --dry-run --remote
   npx supabase db push --remote
   ```

3. In Authentication, enable anonymous sign-ins and the Email provider with email confirmation. Enable manual identity linking. Keep refresh-token rotation enabled. Set the Site URL to the exact app origin, with no trailing slash and no path. Add only `<origin>/recover` and `<origin>/auth/callback` to the redirect allowlist. For loopback acceptance use `http://127.0.0.1:3000` end to end. Use a separate origin/project for production so test links never target production.
4. In Cloudflare Turnstile, create a Managed widget for the permitted hostname. Use Cloudflare's official test keys for loopback test runs. In Supabase Authentication's attack protection settings, enable CAPTCHA, select Cloudflare Turnstile and set its secret. Set the corresponding public site key in the app. Keep production and test keys separate. [Supabase CAPTCHA setup](https://supabase.com/docs/guides/auth/auth-captcha) · [Turnstile testing](https://developers.cloudflare.com/turnstile/troubleshooting/testing/)
5. In Google Cloud, configure OAuth consent and create a Web application OAuth client. Use `https://YOUR_PROJECT_REF.supabase.co/auth/v1/callback` as the authorized Google redirect URI. Add approved testers while the consent app is in testing. Enable Google in Supabase Authentication providers and enter the client ID and secret there. Test that an already-linked Google identity cannot take over a different guest. [Supabase Google setup](https://supabase.com/docs/guides/auth/social-login/auth-google) · [Identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking)
6. Configure an approved custom SMTP provider in Supabase Authentication with a verified sending domain. Disable link tracking. The default Supabase sender is restricted to project team addresses and new Free projects cannot customize templates with that sender. Retain Secure Email Change for verified addresses and test first enrollment and later changes. Set the email OTP expiry to 900 seconds. Use the following template links. The browser removes the fragment and waits for a button press before POSTing the token to NoBio. [Auth SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Free template restrictions](https://supabase.com/changelog/46599-changes-to-email-template-customisation-on-free-tier) · [Template variables](https://supabase.com/docs/guides/auth/auth-email-templates)

   Magic Link:

   ```html
   <a href="{{ .SiteURL }}/recover#token={{ .TokenHash }}&amp;purpose=supabase-restore">Restore my NoBio guest</a>
   ```

   Change Email Address:

   ```html
   <a href="{{ .SiteURL }}/recover#token={{ .TokenHash }}&amp;purpose=supabase-verify">Verify my NoBio recovery email</a>
   ```

7. Copy these values into `.env.local` for loopback staging. Set the same names separately in the approved hosting environment when a deployment is authorized. The app accepts a Supabase publishable key. It needs no service-role or secret key. Dashboard and migration credentials stay outside the application.

   ```dotenv
   NOBIO_BACKEND=supabase
   NOBIO_PUBLIC_URL=http://127.0.0.1:3000
   NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_REPLACE_ME
   NEXT_PUBLIC_TURNSTILE_SITE_KEY=REPLACE_ME
   ```

8. Run `npm ci` and `npm run dev`, and open `http://127.0.0.1:3000`. Do not use any SQLite, local fixture mailer or loopback translation variables in hosting. Point preview builds at staging. Use the canonical HTTPS origin for hosted requests.

## Acceptance before exposing a beta

- Confirm browsing creates no Auth user and first engagement requires Turnstile with no login screen. Reject absent, expired and replayed tokens using real Auth endpoints. Verify persistent credentials across browser and app restarts and across an access-token refresh.
- With two independent profiles, test publish, edit and delete, comments and replies, reaction changes, daily responses, rankings, saved posts, notifications, public links and data export. Test explicit other-account and unauthenticated API access. Confirm recovery details and owner IDs never appear in public content, metadata, images or globe aggregates.
- Verify an enrollment link from the originating guest, and redeem a magic link from a clean browser on another device. Check the same My Space history and no additional private account. Test replay, expiry, wrong browser, and secure email changes. Link Google from the active guest and confirm the same ownership. Attempt linking an already linked address and confirm NoBio never merges accounts implicitly.
- Verify revoked/replaced keys, a single redemption under concurrency, retained private history, and old session denial after key redemption. Verify a stale credential cannot reclaim a revoked account. Exercise a new verified sign-in after recovery. Use `bash scripts/test-postgres.sh` for the isolated database checks, then repeat the scenarios through Supabase Auth and PostgREST.
- Keep the initial project on Free and monitor Auth MAU, database size, storage, compute and egress along with SMTP limits. Set alerts and agree a pause threshold. Schedule cleanup of expired recovery keys, stale quotas and historical presence buckets through an approved maintenance process. Preserve guests with content when reviewing Auth cleanup. Establish backup retention and demonstrate a restore into an isolated project. [Supabase pricing](https://supabase.com/pricing) · [Database backups](https://supabase.com/docs/guides/platform/backups)
- Review launch gates in [LAUNCH_READINESS.md](LAUNCH_READINESS.md). The SQLite database remains a separate development backend. A transfer of local accounts or content would require an explicitly reviewed migration. Hosted moderation operations, provider acceptance, live abuse testing and a restore drill remain release gates.
