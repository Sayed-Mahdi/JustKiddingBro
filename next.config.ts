import type { NextConfig } from "next";

if ((process.env.VERCEL || process.env.VERCEL_ENV) && process.env.NOBIO_LOCAL_MODE === "1") {
  throw new Error("NOBIO_LOCAL_MODE is for loopback testing and must be unset on Vercel.");
}

if ((process.env.VERCEL || process.env.VERCEL_ENV) && process.env.NOBIO_BACKEND !== "supabase") {
  throw new Error("Vercel requires NOBIO_BACKEND=supabase.");
}

if (process.env.VERCEL_ENV === "production") {
  // A missing setting should stop the release, not surface later as a failed sign-in or an unlabeled country.
  const proof = /^[a-f0-9]{64}$/;
  const required: Record<string,RegExp> = {
    NOBIO_PUBLIC_URL:/^https:\/\/[^/]+$/, NEXT_PUBLIC_SUPABASE_URL:/^https:\/\/[^/]+$/, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:/^sb_publishable_/,
    NEXT_PUBLIC_TURNSTILE_SITE_KEY:/./, TURNSTILE_SECRET_KEY:/./, NOBIO_TURNSTILE_PROOF_KEY:proof,
    CLOUDFLARE_ACCOUNT_ID:/^[a-f0-9]{32}$/, CLOUDFLARE_API_TOKEN:/./, NOBIO_TRANSLATION_PROOF_KEY:proof, NOBIO_GEO_PROOF_KEY:proof,
  };
  const invalid = Object.keys(required).filter(name => !required[name].test(process.env[name] ?? ""));
  if (invalid.length) throw new Error("Production settings are missing or malformed: "+invalid.join(", "));
}

const config: NextConfig = {
  agentRules: false,
  outputFileTracingIncludes: { "/api/card/*": ["./public/flags/*.svg"] },
  devIndicators: false,
  experimental: { useTypeScriptCli: false },
  distDir: process.env.NOBIO_DIST_DIR ?? ".next",
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" },
        { key: "Permissions-Policy", value: "geolocation=()" },
      ],
    }];
  },
};
export default config;
