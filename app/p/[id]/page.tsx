import { headers } from "next/headers";
import { hostedBackend,hostedText } from "../../../lib/supabase-server";
import { localBackendAllowed } from "../../../lib/local-config";
import type { Metadata } from "next";
import NoBio from "../../nobio";
import { brand } from "../../../lib/brand";
import { publicText } from "../../../lib/local";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!hostedBackend() && !localBackendAllowed((await headers()).get("host"))) return {};
  const post=hostedBackend() ? await hostedText("post",id) : publicText("post",id);
  if (!post) return { title:"Joke unavailable — "+brand.name };
  const description=Array.from(String(post.body)).slice(0,170).join("");
  const root=process.env.NOBIO_PUBLIC_URL ?? "http://localhost:3000";
  return {
    title:"A joke from "+brand.name,
    description,
    alternates:{ canonical:new URL("/p/"+id,root) },
    openGraph:{
      type:"website",siteName:brand.name,title:brand.tagline,description,url:new URL("/p/"+id,root),
      images:[{url:new URL("/api/card/"+id,root),width:1200,height:630,alt:brand.name+" joke card"}],
    },
  };
}

export default async function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <NoBio focus={id} hosted={hostedBackend()} fixtures={process.env.NODE_ENV === "development" && process.env.NOBIO_LOCAL_FIXTURES === "1"} />;
}
