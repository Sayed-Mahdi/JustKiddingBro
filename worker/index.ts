import { handleApi } from "../lib/api";
import { brand } from "../lib/brand";
import { cardPath, jokeCard, setBrowser, type Browser } from "../lib/cards";
import { setDatabase, type Database } from "../lib/database";
import { simulatedCountry } from "../lib/local-config";
import { cleanUp, publicText } from "../lib/store";
import { setWorkersAI, type WorkersAI } from "../lib/translation-provider";

type Env = { DB: Database; AI?: WorkersAI; BROWSER?: Browser; ASSETS: { fetch(request: Request | string): Promise<Response> } };
type Context = { waitUntil(work: Promise<unknown>): void };

const local = () => process.env.NODE_ENV === "development";
const connect = (env: Env) => {
  setDatabase(env.DB);
  setWorkersAI(env.AI);
  setBrowser(env.BROWSER);
};
const escape = (text: string) => text.replace(/[&<>"']/g,character => `&#${character.charCodeAt(0)};`);

// Shared links get the joke in their preview. The page itself is the same static file for every joke.
async function jokePage(request: Request, env: Env) {
  const url = new URL(request.url);
  const id = url.pathname.slice(3);
  const shell = await env.ASSETS.fetch(new URL("/p/_",url).href);
  const joke = /^[\w-]{1,64}$/.test(id) ? await publicText("post",id) : null;
  const headers = new Headers(shell.headers);
  headers.delete("ETag");
  headers.set("Cache-Control","private, no-store");
  const title = joke ? "A joke from "+brand.name : "Joke unavailable — "+brand.name;
  let html = (await shell.text()).replace(/<title>[^<]*<\/title>/,() => `<title>${escape(title)}</title>`);
  if (joke) {
    const description = [...joke.body].slice(0,170).join("");
    const page = url.origin+"/p/"+id;
    const card = url.origin+cardPath(id,joke);
    const preview: Record<string,string> = { "description":description,"og:description":description,"twitter:description":description,"og:title":title,"twitter:title":title,
      "og:image":card,"twitter:image":card,"og:image:alt":description,"twitter:image:alt":description };
    html = html.replace(/<meta (name|property)="([\w:]+)" content="[^"]*"\/>/g,(tag,kind,name) => preview[name] ? `<meta ${kind}="${name}" content="${escape(preview[name])}"/>` : tag)
      .replace("</head>",() => `<link rel="canonical" href="${escape(page)}"/><meta property="og:url" content="${escape(page)}"/></head>`);
  }
  return new Response(html,{ status:joke ? 200 : 404,headers });
}

// The yellow card for one joke. Anything that stops it being ready in time falls back to the general yellow card.
async function cardImage(url: URL, id: string, env: Env, context: Context) {
  const joke = await publicText("post",id);
  if (!joke) return new Response("Not found",{ status:404 });
  const work = jokeCard(url.origin,id,joke).catch(error => { console.error("[cards]",error instanceof Error ? error.name : "failed"); return null; });
  context.waitUntil(work);
  const image = await Promise.race([work,new Promise<null>(resolve => setTimeout(() => resolve(null),8000))]);
  const headers = { "Content-Type":"image/png","X-Content-Type-Options":"nosniff" };
  if (image) return new Response(new Uint8Array(image),{ headers:{ ...headers,"Cache-Control":"public, max-age=300" } });
  return new Response((await env.ASSETS.fetch(new URL("/og.png",url).href)).body,{ headers:{ ...headers,"Cache-Control":"no-store" } });
}

const worker = {
  async fetch(request: Request, env: Env, context: Context): Promise<Response> {
    const url = new URL(request.url);
    const home = process.env.NOBIO_PUBLIC_URL;
    if (!local() && (!home?.startsWith("https://") || (process.env.APP_SECRET ?? "").length<32)) return Response.json({ error:"This instance is not configured." },{ status:503 });
    if (!local() && url.origin !== home) return Response.redirect(home+url.pathname+url.search,308);
    connect(env);
    if (url.pathname.startsWith("/api/")) {
      const country = (request as Request & { cf?: { country?: string } }).cf?.country ?? null;
      return handleApi(request,{ country:local() ? simulatedCountry(request) : country,ip:local() ? null : request.headers.get("cf-connecting-ip"),
        defer:work => context.waitUntil(work) });
    }
    // Some link checkers ask with HEAD first.
    if (!url.pathname.startsWith("/p/") || !["GET","HEAD"].includes(request.method)) return env.ASSETS.fetch(request);
    const picture = url.pathname.match(/^\/p\/([\w-]{1,64})\.png$/);
    return picture ? cardImage(url,picture[1],env,context) : jokePage(request,env);
  },
  async scheduled(_event: unknown, env: Env) {
    connect(env);
    await cleanUp();
  },
};
export default worker;
