const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function localBackendAllowed(host: string | null) {
  if (!host || process.env.VERCEL || process.env.VERCEL_ENV) return false;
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
