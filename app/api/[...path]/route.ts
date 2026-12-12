import { after } from "next/server";
import { handleApi } from "../../../lib/api";
import { setDatabase } from "../../../lib/database";
import { openDatabase } from "../../../lib/dev-database";
import { localBackendAllowed, simulatedCountry } from "../../../lib/local-config";

// Development only. The production build leaves route files out and worker/index.ts answers /api instead.
export const runtime = "nodejs";
const shared = globalThis as typeof globalThis & { jkbDatabase?: ReturnType<typeof openDatabase> };

async function handle(request: Request) {
  const host = request.headers.get("host");
  if (!localBackendAllowed(host)) return Response.json({ error:"Local storage is disabled." },{ status:503 });
  setDatabase(shared.jkbDatabase ??= openDatabase());
  return handleApi(request,{ country:simulatedCountry(request),ip:null,defer:work => after(() => work),localStaff:process.env.NOBIO_LOCAL_STAFF === "1" });
}
export { handle as GET, handle as POST };
