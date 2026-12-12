import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = "https://jokes.example";
const png = Buffer.concat([Buffer.from([0x89]),Buffer.from("PNG fixture picture")]);
let cards, worker, store, db, env, asked, answer, number = 0;
before(async () => {
  Object.assign(process.env,{ NODE_ENV:"production",NOBIO_PUBLIC_URL:home,APP_SECRET:"s".repeat(40) });
  registerHooks({ resolve:(name,context,next) => next(/\/(lib|worker)\/[^/]+\.ts$/.test(context.parentURL ?? "") && /^\.\.?\//.test(name) && !/\.(ts|json)$/.test(name) ? name+".ts" : name,context) });
  cards = await import("../lib/cards.ts");
  store = await import("../lib/store.ts");
  const { setDatabase } = await import("../lib/database.ts");
  const { openDatabase } = await import("../lib/dev-database.ts");
  const database = openDatabase(join(mkdtempSync(join(tmpdir(),"jkb-cards-")),"test.sqlite"));
  setDatabase(database);
  db = database.store;
  worker = (await import("../worker/index.ts")).default;
  const tag = (kind,name,content) => `<meta ${kind}="${name}" content="${content}"/>`;
  const shell = "<html><head><title>x</title>"+["og:title","og:description","og:image","og:image:alt"].map(name => tag("property",name,"general")).join("")
    +["description","twitter:card","twitter:title","twitter:description","twitter:image","twitter:image:alt"].map(name => tag("name",name,"general")).join("")+"</head></html>";
  env = { DB:database,BROWSER:{ quickAction:async (name,options) => { asked.push({ name,...options }); return answer(); } },
    ASSETS:{ fetch:async address => new Response(new URL(address).pathname === "/og.png" ? "general card" : shell,{ headers:{ "Content-Type":"text/html" } }) } };
});
beforeEach(() => { db.exec("DELETE FROM quotas"); asked = []; answer = () => new Response(png); cards.setBrowser(env.BROWSER); });

async function joke(body = "Card joke "+(++number)+" \"quoted\" <b>",country = "IN") {
  const { id:owner } = await store.guest();
  const id = "card-"+(++number);
  db.prepare("INSERT INTO posts(id,owner,body,created,country) VALUES (?,?,?,?,?)").run(id,owner,body,Date.now(),country);
  return { id,owner,body,country };
}
const visit = async (path,method = "GET") => { const work = []; const response = await worker.fetch(new Request(home+path,{ method }),env,{ waitUntil:item => work.push(item) }); return { response,body:await response.text(),done:() => Promise.all(work) }; };
const stored = id => db.prepare("SELECT COUNT(*) n FROM cards WHERE post=?").get(id).n;

test("a joke's link carries its own card, title, text and address",async () => {
  const { id,country,body } = await joke();
  const { response,body:html } = await visit("/p/"+id);
  assert.equal(response.status,200);
  const value = name => html.match(new RegExp(`(?:name|property)="${name}" content="([^"]*)"`))?.[1];
  assert.equal(value("twitter:card"),"general","the card type comes from the page");
  for (const name of ["og:image","twitter:image"]) assert.equal(value(name),home+cards.cardPath(id,{ body,country }));
  for (const name of ["og:title","twitter:title"]) assert.equal(value(name),"A joke from JustKiddingBro");
  for (const name of ["description","og:description","twitter:description","og:image:alt","twitter:image:alt"]) assert.match(value(name),/^Card joke \d+ &#34;quoted&#34; &#60;b&#62;$/);
  assert.equal(value("og:url"),home+"/p/"+id);
  assert.equal((await visit("/p/"+id,"HEAD")).response.status,200);
  assert.equal((await visit("/p/missing")).response.status,404);
});

test("a card is drawn once from the joke's own page and kept",async () => {
  const { id } = await joke();
  const { response,body } = await visit("/p/"+id+".png");
  assert.deepEqual([response.status,response.headers.get("content-type"),body],[200,"image/png",png.toString()]);
  await visit("/p/"+id+".png");
  assert.equal(asked.length,1);
  assert.deepEqual([asked[0].name,asked[0].url,asked[0].viewport],["screenshot",home+"/card?id="+id,{ width:1200,height:630 }]);
  assert.equal((await visit("/p/unknown.png")).response.status,404);
});

test("several requests at once draw one card",async () => {
  const one = await joke();
  const seen = await Promise.all([1,2,3].map(() => cards.jokeCard(home,one.id,one,110)));
  assert.ok(seen.every(image => image.equals(png)));
  assert.equal(asked.length,1);
});

test("a busy or broken browser falls back to the general yellow card and is never kept",async () => {
  for (const failure of [() => new Response("no",{ status:500 }),() => new Response("not a picture"),() => { throw new Error("down"); }]) {
    answer = failure;
    const { id } = await joke();
    const { response,body } = await visit("/p/"+id+".png");
    assert.deepEqual([response.status,response.headers.get("cache-control"),body],[200,"no-store","general card"]);
    assert.equal(stored(id),0);
  }
  const one = await joke();
  answer = () => new Response(asked.length === 1 || asked.length === 4 ? "slow down" : png,{ status:asked.length>3 ? 200 : 429 });
  asked = [];
  assert.equal(await cards.jokeCard(home,one.id,one,10),null,"stops after one retry");
  assert.equal(asked.length,2);
});

test("editing, hiding, deleting or removing the country removes the card and changes its address",async () => {
  for (const change of ["body='Edited'","hidden=1","country=NULL"]) {
    const one = await joke();
    await cards.jokeCard(home,one.id,one);
    assert.equal(stored(one.id),1);
    db.exec(`UPDATE posts SET laughs=laughs+1 WHERE id='${one.id}'`);
    assert.equal(stored(one.id),1,"a reaction keeps it");
    db.exec(`UPDATE posts SET ${change} WHERE id='${one.id}'`);
    assert.equal(stored(one.id),0,change);
  }
  const one = await joke();
  await cards.jokeCard(home,one.id,one);
  await store.deleteGuest(one.owner);
  assert.equal(stored(one.id),0);
  assert.equal((await visit("/p/"+one.id+".png")).response.status,404);
  assert.notEqual(cards.cardPath("a",{ body:"x",country:"IN" }),cards.cardPath("a",{ body:"x" }));
});

test("a card drawn while its joke changed is thrown away",async () => {
  const one = await joke();
  answer = () => { db.exec(`UPDATE posts SET hidden=1 WHERE id='${one.id}'`); return new Response(png); };
  assert.equal(await cards.jokeCard(home,one.id,one),null);
  assert.equal(stored(one.id),0);
});
