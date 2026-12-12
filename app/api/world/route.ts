import { NextRequest, NextResponse } from "next/server";
import { hostedBackend,hostedHeartbeat,hostedRequestAllowed,hostedWorld } from "../../../lib/supabase-server";
import { localBackendAllowed } from "../../../lib/local-config";
import { authenticatedHeartbeat, RequestError, worldActivity } from "../../../lib/local";
import { publicationCountry } from "../../../lib/country-detection";

const send = (data: unknown, status = 200) => NextResponse.json(data, {
  status, headers: { "Cache-Control": "private, no-store" },
});

export async function GET(request: NextRequest) {
  if (hostedBackend()) {
    try { return hostedRequestAllowed(request) ? send(await hostedWorld()) : send({error:"Invalid request."},403); }
    catch { return send({error:"Presence is unavailable."},503); }
  }
  return localBackendAllowed(request.headers.get("host")) ? send(worldActivity()) : send({ error: "Presence is unavailable." }, 503);
}

export async function POST(request: NextRequest) {
  if (!hostedBackend() && !localBackendAllowed(request.headers.get("host"))) return send({ error: "Presence is unavailable." }, 503);
  const host = request.headers.get("host");
  if (!host || request.headers.get("origin") !== request.nextUrl.protocol + "//" + host ||
      request.headers.get("x-nobio-presence") !== "1") return send({ error: "Invalid request." }, 403);
  if (request.nextUrl.searchParams.has("country")) return send({error:"Country can only be detected by the server."},400);
  try {
    if (hostedBackend()) {
      if (!hostedRequestAllowed(request)) return send({error:"Invalid request."},403);
      await hostedHeartbeat(publicationCountry(request.headers));
    } else authenticatedHeartbeat(request.cookies.get("nobio_local_guest")?.value,null);
    return send({ ok: true });
  } catch (error) {
    if (error instanceof RequestError) return send({ error:error.message },error.status);
    return send({ error:"Presence is unavailable." },500);
  }
}
