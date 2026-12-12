import { NextRequest, NextResponse } from "next/server";
import { hostedBackend, hostedRequestAllowed, supabaseServer } from "../../../lib/supabase-server";

export async function GET(request: NextRequest) {
  if (!hostedBackend() || !hostedRequestAllowed(request)) return new Response(null,{status:404});
  const origin=process.env.NOBIO_PUBLIC_URL!;
  const redirect=(status:string)=>NextResponse.redirect(new URL("/?auth="+status+"#recovery-settings",origin),{
    headers:{ "Cache-Control":"private, no-store","Referrer-Policy":"no-referrer" },
  });
  const code=request.nextUrl.searchParams.get("code");
  if (!code) return redirect("link-failed");
  const client=await supabaseServer();
  const previous=(await client.auth.getUser()).data.user;
  if (!previous) return redirect("link-failed");
  const result=await client.auth.exchangeCodeForSession(code);
  if (result.error) return redirect("link-failed");
  if (result.data.user?.id!==previous.id || !result.data.user.identities?.some(identity=>identity.provider==="google")) {
    await client.auth.signOut({scope:"local"});
    return redirect("link-failed");
  }
  return redirect("google-linked");
}
