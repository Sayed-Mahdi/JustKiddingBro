import { db, RequestError, sql } from "./database";
import { interfaceLanguages, type InterfaceLocale } from "./interface-locale";
import { consumeQuota, digest, keyedDigest } from "./store";

// Cloudflare's browser. The free plan allows 10 minutes a day and one visit every 10 seconds, then answers 429. It never bills.
export type Browser = { quickAction(name: "screenshot", options: Record<string,unknown>): Promise<Response> };
let browser: Browser | undefined;
export const setBrowser = (value: Browser | undefined) => { browser = value; };

const kept = 2000;
// One visit draws this many cards, so several shares in a row never queue behind each other.
const perVisit = 12;
const pause = (time: number) => new Promise(resolve => setTimeout(resolve,time));
const allowed = (scope: string, limit: number, seconds: number) => consumeQuota(scope,limit,seconds).then(() => true,() => false);

// "" is a link without a language: the original joke on an English card.
export type CardLanguage = InterfaceLocale | "";
type Wanted = [post: string, lang: CardLanguage];
export type CardJoke = { post: string; lang: CardLanguage; body: string; country: string | null; inspired: string | null; version: string };

export const cardTitles: Record<InterfaceLocale,string> = {
  en:"A joke from JustKiddingBro",ar:"نكتة من JustKiddingBro",bn:"JustKiddingBro থেকে একটি কৌতুক",de:"Ein Witz von JustKiddingBro",es:"Un chiste de JustKiddingBro",
  fr:"Une blague de JustKiddingBro",hi:"JustKiddingBro से एक चुटकुला",id:"Lelucon dari JustKiddingBro",it:"Una battuta da JustKiddingBro",ja:"JustKiddingBroのジョーク",
  ko:"JustKiddingBro의 농담",nl:"Een grap van JustKiddingBro",pl:"Żart z JustKiddingBro",pt:"Uma piada do JustKiddingBro",ru:"Шутка с JustKiddingBro",
  th:"มุกตลกจาก JustKiddingBro",tr:"JustKiddingBro'dan bir şaka",ur:"JustKiddingBro سے ایک لطیفہ",vi:"Một câu chuyện cười từ JustKiddingBro",zh:"来自 JustKiddingBro 的笑话",
};

// What a reader of that language sees: the saved translation, or the original when there is none or it is already in that language.
export async function cardJokes(wanted: Wanted[]): Promise<CardJoke[]> {
  const { results } = await sql(`SELECT p.id post,json_extract(w.value,'$[1]') lang,p.country,p.inspired,
      COALESCE(CASE WHEN p.language IS NOT json_extract(w.value,'$[1]') THEN t.value END,p.body) body
    FROM json_each(?) w JOIN posts p ON p.id=json_extract(w.value,'$[0]') AND p.hidden=0
    LEFT JOIN translations t ON t.kind='post' AND t.item=p.id AND t.target=json_extract(w.value,'$[1]')`,JSON.stringify(wanted)).all<Omit<CardJoke,"version">>();
  // The version changes with the text, so social sites fetch a new card after an edit or a new translation.
  return results.map(row => ({ ...row,version:digest(JSON.stringify([row.body,row.country,row.lang,...(row.inspired ? [row.inspired,"inspired-only"] : [])])).slice(0,10) }));
}
export const cardPath = ({ post,lang,version }: CardJoke) => `/p/${post}${lang && "."+lang}.png?v=${version}`;

// The drawing page is public, so only a list signed here may be read or filled in.
const sign = (cards: Wanted[]) => {
  const list = Buffer.from(JSON.stringify({ until:Date.now()+60000,cards })).toString("base64url");
  return list+"."+keyedDigest("cards",list);
};
function signed(token: string | null): Wanted[] {
  const [list,proof] = (token ?? "").split(".");
  if (!list || proof !== keyedDigest("cards",list)) throw new RequestError("Not found.",404);
  const { until,cards } = JSON.parse(Buffer.from(list,"base64url").toString()) as { until: number; cards: Wanted[] };
  if (until<Date.now()) throw new RequestError("Not found.",404);
  return cards;
}
export const cardsToDraw = (token: string | null) => cardJokes(signed(token));

export async function saveCard(token: string | null, version: string | null, image: Buffer) {
  if (image.length>1_000_000 || image.subarray(1,4).toString("latin1") !== "PNG") throw new RequestError("Invalid card.");
  // The joke may have changed while it was being drawn.
  const joke = (await cardJokes(signed(token))).find(item => item.version === version);
  if (!joke) throw new RequestError("Not found.",404);
  await db().batch([
    sql(`INSERT OR REPLACE INTO cards(post,lang,version,image,made) SELECT id,?,?,?,? FROM posts WHERE id=? AND hidden=0 AND country IS ?`,
      joke.lang,joke.version,image.toString("base64"),Date.now(),joke.post,joke.country),
    sql("DELETE FROM cards WHERE made<(SELECT made FROM cards ORDER BY made DESC LIMIT 1 OFFSET ?)",kept-1),
  ]);
}

// Recent jokes in every language someone has already read them in.
async function missing(): Promise<Wanted[]> {
  const { results } = await sql(`WITH recent AS (SELECT id,language,created FROM posts WHERE hidden=0 ORDER BY created DESC LIMIT 50),
      wanted AS (SELECT id,'' lang,created FROM recent
        UNION SELECT id,language,created FROM recent WHERE language IN (SELECT value FROM json_each(?))
        UNION SELECT r.id,t.target,r.created FROM recent r JOIN translations t ON t.kind='post' AND t.item=r.id AND t.value IS NOT NULL)
    SELECT id,lang FROM wanted w WHERE NOT EXISTS(SELECT 1 FROM cards c WHERE c.post=w.id AND c.lang=w.lang) ORDER BY created DESC LIMIT ?`,
  JSON.stringify(Object.keys(interfaceLanguages)),perVisit).all<{ id: string; lang: CardLanguage }>();
  return results.map(({ id,lang }) => [id,lang]);
}

// The page draws each card and hands it back through saveCard, one small request at a time.
async function draw(home: string, cards: Wanted[]) {
  const response = await browser!.quickAction("screenshot",{ url:home+"/card?draw="+sign(cards),viewport:{ width:1200,height:630 },selector:"canvas",
    waitForSelector:{ selector:"canvas[data-ready]",timeout:20000 },screenshotOptions:{ type:"png" } });
  await response.body?.cancel();
  if (!response.ok) console.error("[cards] not drawn",response.status);
}

// Returns null when the card could not be made in time. The caller then shows the general one.
export async function jokeCard(home: string, joke: CardJoke, patience = 20000): Promise<Buffer | null> {
  const until = Date.now()+patience;
  for (let visits = 0;;) {
    const row = await sql("SELECT image FROM cards WHERE post=? AND lang=? AND version=?",joke.post,joke.lang,joke.version).first<{ image: string }>();
    if (row) return Buffer.from(row.image,"base64");
    if (!browser || visits === 2 || Date.now()>until) return null;
    // One visit at a time for the whole site. Everyone else waits for it, or for the next one.
    if (await allowed("cards",1,11)) {
      visits++;
      const others = (await missing()).filter(([post,lang]) => post !== joke.post || lang !== joke.lang);
      await draw(home,[[joke.post,joke.lang] as Wanted,...others].slice(0,perVisit));
    } else await pause(Math.min(1000,patience/10));
  }
}

// Draws ahead of time, so a card is ready before anyone shares. Capped daily, which leaves most of the free allowance for shares.
export async function fillCards(home: string) {
  if (!browser) return;
  const cards = await missing();
  if (cards.length && await allowed("cards",1,11) && await allowed("cards-ahead",100,86400)) await draw(home,cards);
}
