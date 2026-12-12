import { db, sql } from "./database";
import { consumeQuota, digest, publicText } from "./store";

// Cloudflare's browser. The free plan allows 10 minutes a day and one picture every 10 seconds, then answers 429. It never bills.
export type Browser = { quickAction(name: "screenshot", options: Record<string,unknown>): Promise<Response> };
let browser: Browser | undefined;
export const setBrowser = (value: Browser | undefined) => { browser = value; };

type Joke = { body: string; country?: string | null };
const kept = 2000;
const pause = (time: number) => new Promise(resolve => setTimeout(resolve,time));

// The version changes with the joke, so social sites fetch the new card after an edit.
export const cardPath = (id: string, joke: Joke) => `/p/${id}.png?v=${digest(JSON.stringify([joke.body,joke.country ?? null])).slice(0,10)}`;

async function draw(home: string, id: string, wait: number) {
  if (!browser) return null;
  for (let attempt = 0; attempt<2; attempt++) {
    const response = await browser.quickAction("screenshot",{ url:home+"/card?id="+id,viewport:{ width:1200,height:630 },selector:"canvas",
      waitForSelector:{ selector:"canvas[data-ready]",timeout:10000 },screenshotOptions:{ type:"png" } });
    if (response.status === 429 && !attempt) { await pause(wait); continue; }
    const image = Buffer.from(await response.arrayBuffer());
    if (response.ok && image.length<1_000_000 && image.subarray(1,4).toString("latin1") === "PNG") return image;
    console.error("[cards] not drawn",response.status);
    return null;
  }
  return null;
}

const saved = async (id: string) => {
  const row = await sql("SELECT image FROM cards WHERE post=?",id).first<{ image: string }>();
  return row && Buffer.from(row.image,"base64");
};

// Returns null when there is no card yet. The caller then shows the general one.
export async function jokeCard(home: string, id: string, joke: Joke, wait = 11000): Promise<Buffer | null> {
  const ready = await saved(id);
  if (ready) return ready;
  // One drawing at a time. Everyone else waits for that one.
  const mine = await consumeQuota("card:"+id,1,30).then(() => true,() => false);
  if (!mine) {
    for (let tries = 0; tries<6; tries++) {
      await pause(wait/11);
      const card = await saved(id);
      if (card) return card;
    }
    return null;
  }
  const image = await draw(home,id,wait);
  if (!image) return null;
  // The joke may have changed while it was being drawn.
  const now = await publicText("post",id);
  if (now?.body !== joke.body || (now.country ?? null) !== (joke.country ?? null)) return null;
  await db().batch([
    sql("INSERT OR REPLACE INTO cards(post,image,made) SELECT id,?,? FROM posts WHERE id=? AND hidden=0 AND body=? AND country IS ?",image.toString("base64"),Date.now(),id,joke.body,joke.country ?? null),
    sql("DELETE FROM cards WHERE made<(SELECT made FROM cards ORDER BY made DESC LIMIT 1 OFFSET ?)",kept-1),
  ]);
  return image;
}
