import { readFile } from "node:fs/promises";
import { join } from "node:path";
import satori from "satori";
import sharp from "sharp";
import { authorIdentity } from "../../../../lib/world";
import { brand } from "../../../../lib/brand";
import { hostedBackend,hostedRequestAllowed,hostedText } from "../../../../lib/supabase-server";
import { localBackendAllowed } from "../../../../lib/local-config";
import { publicText } from "../../../../lib/local";

export const runtime = "nodejs";
let cardFont: Promise<Buffer> | undefined;
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (hostedBackend() ? !hostedRequestAllowed(request) : !localBackendAllowed(request.headers.get("host"))) return new Response(null,{status:503});
  const { id }=await params;
  const post=hostedBackend() ? await hostedText("post",id) : publicText("post",id);
  if (!post) return new Response(null,{status:404,headers:{"Cache-Control":"no-store"}});
  const story = new URL(request.url).searchParams.get("format") === "story";
  const lines = String(post.body).split(/\r?\n/);
  const joke = (lines.length > 10 ? [...lines.slice(0,5),"…",...lines.slice(-4)] : lines).join("\n");
  const contentWidth = story ? 780 : 1020;
  const contentHeight = story ? 1180 : 300;
  const widths = joke.split("\n").map(line => Array.from(line).reduce((total,char) =>
    total + (/[^\u0000-\u00ff]|[MW@]/.test(char) ? 1 : .61),0));
  let fontSize = story ? 82 : 50;
  while (fontSize > 20 && widths.reduce((total,line) => total + Math.max(1,Math.ceil(line*fontSize/contentWidth)),0)*fontSize*1.16 > contentHeight) {
    fontSize -= 2;
  }
  const author = authorIdentity(post.country);
  const badgeSize = story ? 44 : 34;
  const flag = author.country ? await readFile(join(process.cwd(),"public/flags",author.country.toLowerCase()+".svg"))
    .then(source => sharp(source).resize(badgeSize,badgeSize,{fit:"cover"}).ensureAlpha().composite([{
      input:Buffer.from(`<svg width="${badgeSize}" height="${badgeSize}"><circle cx="${badgeSize/2}" cy="${badgeSize/2}" r="${badgeSize/2-1}" fill="#fff"/></svg>`),
      blend:"dest-in",
    }]).png().toBuffer())
    .then(png => png.toString("base64")).catch(() => null) : null;
  const domain = process.env.NOBIO_PUBLIC_URL;
  cardFont ??= readFile(join(process.cwd(),"node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf"));
  const svg = await satori(
    <div style={{ display:"flex", flexDirection:"column", width:"100%",height:"100%",background:"#ffdf59",color:"#171717",padding:story ? 88 : 52,justifyContent:story ? "center" : "space-between",gap:story ? 62 : 18 }}>
      <div style={{ display:"flex",alignItems:"center",justifyContent:"space-between",fontSize:story ? 58 : 37,fontWeight:700 }}>
        <span>{brand.name}</span>
        <svg width={story ? "150" : "75"} height={story ? "150" : "75"} viewBox="0 0 120 120" fill="none" stroke="#171717" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M59 16c24-3 43 15 46 37 4 24-11 46-35 51-25 6-48-9-53-34-6-25 12-52 42-54Z" fill="#fff8dd"/>
          <path d="m37 48 14-3-10 12m38-8-14-5 9 13m-60-28-8-8m94 8 8-9"/>
          <path d="M37 67q20 10 45-3c-3 26-14 38-28 33-11-4-17-18-17-30Z" fill="#171717"/>
          <path d="M43 71q17 6 33-2l-4 8q-13 6-26 1Z" fill="#fff8dd" stroke="none"/>
          <path d="M53 91q9-8 16 2-10 5-16-2Z" fill="#ed624f" stroke="none"/>
        </svg>
      </div>
      <div style={{ display:"flex",background:"#fff8dd",border:"3px solid #171717",padding:story ? 58 : 30,fontSize,lineHeight:1.16,wordBreak:"break-word",whiteSpace:"pre-wrap" }}>{joke}</div>
      <div style={{ display:"flex",alignItems:"center",gap:11,fontSize:story ? 34 : 22,fontWeight:600 }}>
        {flag ?
          // eslint-disable-next-line @next/next/no-img-element -- Satori renders bundled artwork into the card.
          <img alt="" src={"data:image/png;base64,"+flag} width={badgeSize} height={badgeSize} style={{border:"1px solid #171717",borderRadius:badgeSize/2}} /> :
          <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#171717" strokeWidth="1.6"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg>}
        <span>{author.label}</span>
      </div>
      <div style={{display:"flex",justifyContent:"space-between",fontSize:story ? 34 : 23, fontWeight:600}}><span>{brand.tagline}</span>{domain && <span>{domain}</span>}</div>
    </div>,
    { width:story ? 1080 : 1200,height:story ? 1920 : 630,
      fonts:[{name:"Geist",data:await cardFont,weight:400,style:"normal"}] },
  );
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return new Response(Uint8Array.from(png),{headers:{
    "Cache-Control":"no-store",
    "Content-Type":"image/png",
    "Content-Disposition":"attachment; filename=nobio-joke"+(story ? "-story" : "")+".png",
  }});
}
