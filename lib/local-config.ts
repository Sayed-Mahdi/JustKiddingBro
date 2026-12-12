const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function localBackendAllowed(host: string | null) {
  if (!host) return false;
  if (process.env.NODE_ENV !== "development" && process.env.NOBIO_LOCAL_MODE !== "1") return false;
  // Accept only literal loopback host authorities, with an optional numeric port.
  return loopback.has(host.toLowerCase().replace(/:\d+$/, ""));
}

export function localTranslationEndpoint(value: string | undefined) {
  if (!value) return null;
  try {
    const endpoint = new URL(value);
    return loopback.has(endpoint.hostname) && ["http:", "https:"].includes(endpoint.protocol) &&
      !endpoint.username && !endpoint.password ? endpoint : null;
  } catch {
    return null;
  }
}

// Development only. NOBIO_DEV_COUNTRY is a country code, or "header" so tests can choose one per browser.
export function simulatedCountry(request: Request) {
  const value = process.env.NOBIO_DEV_COUNTRY;
  return value === "header" ? request.headers.get("x-simulated-country") : value ?? null;
}
