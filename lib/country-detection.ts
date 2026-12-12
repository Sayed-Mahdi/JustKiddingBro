import { createHmac, timingSafeEqual } from "node:crypto";
import { isCountry } from "./world";

type CountryEnvironment = { VERCEL?: string; NOBIO_GEO_PROVIDER?: string; NOBIO_CLOUDFLARE_ORIGIN_SECRET?: string };

export function detectedCountry(headers: Headers, config: CountryEnvironment = {
  VERCEL:process.env.VERCEL,
  NOBIO_GEO_PROVIDER:process.env.NOBIO_GEO_PROVIDER,
  NOBIO_CLOUDFLARE_ORIGIN_SECRET:process.env.NOBIO_CLOUDFLARE_ORIGIN_SECRET,
}) {
  const provider = config.NOBIO_GEO_PROVIDER ?? (config.VERCEL === "1" ? "vercel" : "off");
  let country: string | null = null;
  if (provider === "vercel" && config.VERCEL === "1") {
    country = headers.get("x-vercel-ip-country");
  } else if (provider === "cloudflare") {
    const secret = config.NOBIO_CLOUDFLARE_ORIGIN_SECRET;
    const credential = headers.get("x-nobio-geo-origin");
    if (secret && credential && /^[a-f0-9]{64}$/.test(secret) && /^[a-f0-9]{64}$/.test(credential) &&
        timingSafeEqual(Buffer.from(secret,"hex"),Buffer.from(credential,"hex"))) {
      country = headers.get("cf-ipcountry");
    }
  }
  return isCountry(country) ? country : null;
}

export function publicationCountry(headers: Headers) {
  return /^[a-f0-9]{64}$/.test(process.env.NOBIO_GEO_PROOF_KEY ?? "") ? detectedCountry(headers) : null;
}

export function signedCountry(uid: string, operation: string, country: string|null) {
  const key = process.env.NOBIO_GEO_PROOF_KEY;
  if (!country || !key || !/^[a-f0-9]{64}$/.test(key)) return {};
  const countryTime = String(Math.floor(Date.now()/1000));
  const countryProof = createHmac("sha256",key).update(["country",uid,operation,country,countryTime].join(":")).digest("hex");
  return { country, countryTime, countryProof };
}
