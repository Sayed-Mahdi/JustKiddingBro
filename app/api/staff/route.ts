import { NextRequest, NextResponse } from "next/server";
import { localBackendAllowed } from "../../../lib/local-config";
import { RequestError } from "../../../lib/local";
import { localDecision, localQueue, localStaffEnabled } from "../../../lib/local-staff";
import { hostedBackend, hostedRequestAllowed, hostedStaff, hostedStaffFactor } from "../../../lib/supabase-server";

const send = (data: unknown, status = 200) => NextResponse.json(data,{ status,headers:{ "Cache-Control":"private, no-store" } });

async function run(request: NextRequest, action: (hosted: boolean) => Promise<unknown>) {
  const hosted = hostedBackend();
  try {
    if (hosted ? !hostedRequestAllowed(request) : !localStaffEnabled() || !localBackendAllowed(request.headers.get("host"))) {
      return send({ error:"Staff access required." },404);
    }
    return send(await action(hosted));
  } catch (error) {
    return error instanceof RequestError ? send({ error:error.message },error.status) : send({ error:"The request could not be completed." },500);
  }
}

export function GET(request: NextRequest) {
  return run(request,async hosted => {
    if (!hosted) return { staff:true,verified:true,...localQueue() };
    const status = await hostedStaff({ action:"status" }) as { staff:boolean; verified:boolean };
    return status.verified ? { ...status,...await hostedStaff({ action:"queue" }) as object } : status;
  });
}

export function POST(request: NextRequest) {
  return run(request,async hosted => {
    if (request.headers.get("origin") !== request.nextUrl.protocol+"//"+request.headers.get("host") ||
        !request.headers.get("content-type")?.startsWith("application/json")) throw new RequestError("Invalid request.",403);
    if (Number(request.headers.get("content-length") ?? Infinity)>4096) throw new RequestError("Request too large.",413);
    const input = JSON.parse(await request.text()) as Record<string,unknown>;
    if (input.action === "factor") {
      if (!hosted || !(await hostedStaff({ action:"status" }) as { staff:boolean }).staff) throw new RequestError("Staff access required.",404);
      return hostedStaffFactor(input.code);
    }
    const { kind,id,decision,note } = input;
    return hosted ? hostedStaff({ action:"decide",kind,id,decision,note }) : localDecision({ kind,id,decision,note });
  });
}
