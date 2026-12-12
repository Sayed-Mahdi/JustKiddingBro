import { handleApi } from "../lib/api";
import { brand } from "../lib/brand";
import { setDatabase, type Database } from "../lib/database";
import { simulatedCountry } from "../lib/local-config";
import { cleanUp, publicText } from "../lib/store";
import { setWorkersAI, type WorkersAI } from "../lib/translation-provider";

type Env = { DB: Database; AI?: WorkersAI; ASSETS: { fetch(request: Request | string): Promise<Response> } };
type Context = { waitUntil(work: Promise<unknown>): void };

const local = () => process.env.NODE_ENV === "development";
const connect = (env: Env) => {
  setDatabase(env.DB);
  setWorkersAI(env.AI);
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
    const description = escape([...joke.body].slice(0,170).join(""));
    html = html.replace(/<meta (name|property)="((?:og:|twitter:)?description)" content="[^"]*"\/>/g,(_,kind,name) => `<meta ${kind}="${name}" content="${description}"/>`)
      .replace("</head>",() => `<link rel="canonical" href="${escape(url.origin+"/p/"+id)}"/><meta property="og:url" content="${escape(url.origin+"/p/"+id)}"/></head>`);
  }
  return new Response(html,{ status:joke ? 200 : 404,headers });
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
    return url.pathname.startsWith("/p/") && request.method === "GET" ? jokePage(request,env) : env.ASSETS.fetch(request);
  },
  async scheduled(_event: unknown, env: Env) {
    connect(env);
    await cleanUp();
  },
};
export default worker;
