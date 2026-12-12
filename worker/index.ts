import { handleApi } from "../lib/api";
import { brand } from "../lib/brand";
import { cardJokes, cardPath, cardTitles, jokeCard, setBrowser, type Browser, type CardLanguage } from "../lib/cards";
import { setDatabase, type Database } from "../lib/database";
import { isInterfaceLocale } from "../lib/interface-locale";
import { simulatedCountry } from "../lib/local-config";
import { nextDue, publishOnSchedule } from "../lib/originals";
import { cleanUp } from "../lib/store";
import { setWorkersAI, type WorkersAI } from "../lib/translation-provider";

type Env = { DB: Database; AI?: WorkersAI; BROWSER?: Browser; ASSETS: { fetch(request: Request | string): Promise<Response> };
  CLOCK?: { idFromName(name: string): unknown; get(id: unknown): { fetch(url: string): Promise<Response> } } };
type Context = { waitUntil(work: Promise<unknown>): void };

const local = () => process.env.NODE_ENV === "development";
const connect = (env: Env) => {
  setDatabase(env.DB);
  setWorkersAI(env.AI);
  setBrowser(env.BROWSER);
};
const escape = (text: string) => text.replace(/[&<>"']/g,character => `&#${character.charCodeAt(0)};`);

const find = async (id: string, lang: string | null | undefined) => (await cardJokes([[id,isInterfaceLocale(lang) ? lang : ""]]))[0];
const failed = (error: unknown) => { console.error("[cards]",error instanceof Error ? error.name : "failed"); return null; };

// Shared links get the joke in their preview, in the language of the link. The page itself is the same static file for every joke.
async function jokePage(request: Request, env: Env, context: Context) {
  const url = new URL(request.url);
  const id = url.pathname.slice(3);
  const shell = await env.ASSETS.fetch(new URL("/p/_",url).href);
  const joke = /^[\w-]{1,64}$/.test(id) ? await find(id,url.searchParams.get("lang")) : undefined;
  const headers = new Headers(shell.headers);
  headers.delete("ETag");
  headers.set("Cache-Control","private, no-store");
  const title = joke ? cardTitles[joke.lang as Exclude<CardLanguage,""> || "en"] : "Joke unavailable — "+brand.name;
  let html = (await shell.text()).replace(/<title>[^<]*<\/title>/,() => `<title>${escape(title)}</title>`);
  if (joke) {
    const description = [...joke.body].slice(0,170).join("");
    const page = url.origin+"/p/"+id+(joke.lang && "?lang="+joke.lang);
    const card = url.origin+cardPath(joke);
    // The picture is asked for next. A head start means it is ready by then.
    context.waitUntil(jokeCard(url.origin,joke).catch(failed));
    const preview: Record<string,string> = { "description":description,"og:description":description,"twitter:description":description,"og:title":title,"twitter:title":title,
      "og:image":card,"twitter:image":card,"og:image:alt":description,"twitter:image:alt":description };
    html = html.replace(/<meta (name|property)="([\w:]+)" content="[^"]*"\/>/g,(tag,kind,name) => preview[name] ? `<meta ${kind}="${name}" content="${escape(preview[name])}"/>` : tag)
      .replace("</head>",() => `<link rel="canonical" href="${escape(page)}"/><meta property="og:url" content="${escape(page)}"/></head>`);
  }
  return new Response(html,{ status:joke ? 200 : 404,headers });
}

// The yellow card for one joke. Anything that stops it being ready in time falls back to the general yellow card.
async function cardImage(url: URL, id: string, lang: string | undefined, env: Env, context: Context) {
  const joke = await find(id,lang);
  if (!joke) return new Response("Not found",{ status:404 });
  const work = jokeCard(url.origin,joke).catch(failed);
  context.waitUntil(work);
  const image = await Promise.race([work,new Promise<null>(resolve => setTimeout(() => resolve(null),8000))]);
  const headers = { "Content-Type":"image/png","X-Content-Type-Options":"nosniff" };
  if (image) return new Response(new Uint8Array(image),{ headers:{ ...headers,"Cache-Control":"public, max-age=300" } });
  return new Response((await env.ASSETS.fetch(new URL("/og.png",url).href)).body,{ headers:{ ...headers,"Cache-Control":"no-store" } });
}

type Storage = { getAlarm(): Promise<number | null>; setAlarm(time: number): Promise<void> };
// Publishes the queue on Cloudflare's side, with no visitor and no open tab. There is one of these, it sets its own alarm for the next post, and it stops when the queue is empty or paused.
export class Clock {
  private storage: Storage;
  private env: Env;
  constructor(state: { storage: Storage }, env: Env) { this.storage = state.storage; this.env = env; }
  async fetch() {
    connect(this.env);
    const [next,alarm] = [await nextDue(),await this.storage.getAlarm()];
    if (next !== null && (alarm === null || next>Date.now() && alarm>next)) await this.storage.setAlarm(Math.max(next,Date.now()));
    return new Response(null,{ status:204 });
  }
  async alarm() {
    connect(this.env);
    const next = await publishOnSchedule();
    if (next !== null) await this.storage.setAlarm(Math.max(next,Date.now()+1000));
  }
}
// Starts the clock after a new queue is loaded, or if it ever lost its alarm.
let nextWake = 0;
function wakeClock(env: Env, context: Context) {
  if (!env.CLOCK || !local() && Date.now()<nextWake) return;
  nextWake = Date.now()+300000;
  context.waitUntil(env.CLOCK.get(env.CLOCK.idFromName("queue")).fetch("https://clock/").catch(() => console.error("[clock] unreachable")));
}

const worker = {
  async fetch(request: Request, env: Env, context: Context): Promise<Response> {
    const url = new URL(request.url);
    const home = process.env.NOBIO_PUBLIC_URL;
    if (!local() && (!home?.startsWith("https://") || (process.env.APP_SECRET ?? "").length<32)) return Response.json({ error:"This instance is not configured." },{ status:503 });
    if (!local() && url.origin !== home) return Response.redirect(home+url.pathname+url.search,308);
    connect(env);
    if (url.pathname.startsWith("/api/")) {
      wakeClock(env,context);
      const country = (request as Request & { cf?: { country?: string } }).cf?.country ?? null;
      return handleApi(request,{ country:local() ? simulatedCountry(request) : country,ip:local() ? null : request.headers.get("cf-connecting-ip"),
        defer:work => context.waitUntil(work) });
    }
    // Some link checkers ask with HEAD first.
    if (!url.pathname.startsWith("/p/") || !["GET","HEAD"].includes(request.method)) return env.ASSETS.fetch(request);
    const picture = url.pathname.match(/^\/p\/([\w-]{1,64})(?:\.([a-z]{2}))?\.png$/);
    return picture ? cardImage(url,picture[1],picture[2],env,context) : jokePage(request,env,context);
  },
  async scheduled(_event: unknown, env: Env) {
    connect(env);
    await publishOnSchedule();
    await cleanUp();
  },
};
export default worker;
