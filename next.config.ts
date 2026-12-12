import type { NextConfig } from "next";

if ((process.env.VERCEL || process.env.VERCEL_ENV) && process.env.NOBIO_LOCAL_MODE === "1") {
  throw new Error("NOBIO_LOCAL_MODE is for loopback testing and must be unset on Vercel.");
}

if ((process.env.VERCEL || process.env.VERCEL_ENV) && process.env.NOBIO_BACKEND !== "supabase") {
  throw new Error("Vercel requires NOBIO_BACKEND=supabase.");
}

if (process.env.VERCEL_ENV === "production" && (
  !process.env.NOBIO_AZURE_TRANSLATOR_KEY || !/^[a-f0-9]{64}$/.test(process.env.NOBIO_TRANSLATION_PROOF_KEY ?? "")
)) {
  throw new Error("Production requires Azure Translator and the translation cache proof key.");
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
