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
  env = { DB:database,BROWSER:{ quickAction:async (name,options) => { asked.push({ name,...options }); return answer(options); } },
    ASSETS:{ fetch:async address => new Response(new URL(address).pathname === "/og.png" ? "general card" : shell,{ headers:{ "Content-Type":"text/html" } }) } };
});
// What the drawing page does: read the signed list, then hand each picture back.
const list = options => "/api/card?draw="+new URL(options.url).searchParams.get("draw");
const hand = (address,version,body = png) => worker.fetch(new Request(home+address+"&version="+version,{ method:"POST",headers:{ origin:home,host:"jokes.example" },body }),env,{ waitUntil() {} });
async function drawAll(options) {
  const jokes = JSON.parse((await visit(list(options))).body);
  for (const { version } of jokes) assert.equal((await hand(list(options),version)).status,200);
  return new Response(png);
}
beforeEach(() => { db.exec("DELETE FROM quotas; UPDATE posts SET hidden=1"); asked = []; answer = drawAll; cards.setBrowser(env.BROWSER); });

async function joke(body = "Card joke "+(++number)+" \"quoted\" <b>",country = "IN") {
  const { id:owner } = await store.guest();
  const id = "card-"+(++number);
  db.prepare("INSERT INTO posts(id,owner,body,created,country,language) VALUES (?,?,?,?,?,'en')").run(id,owner,body,Date.now(),country);
  return { id,owner,body,country };
}
const visit = async (path,method = "GET") => { const work = []; const response = await worker.fetch(new Request(home+path,{ method }),env,{ waitUntil:item => work.push(item) }); return { response,body:await response.text(),done:() => Promise.all(work) }; };
const translate = (id,target,value) => db.prepare("INSERT INTO translations(kind,item,target) VALUES ('post',?,?) ON CONFLICT DO NOTHING").run(id,target) && db.prepare("UPDATE translations SET value=?,source='en' WHERE item=? AND target=?").run(value,id,target);
const card = async (id,lang = "",patience) => cards.jokeCard(home,(await cards.cardJokes([[id,lang]]))[0],patience);
const stored = id => db.prepare("SELECT COUNT(*) n FROM cards WHERE post=?").get(id).n;

const meta = html => name => html.match(new RegExp(`(?:name|property)="${name}" content="([^"]*)"`))?.[1];
test("a joke's link carries its own card, title, text and address",async () => {
  const { id } = await joke();
  const { response,body:html,done } = await visit("/p/"+id);
  await done();
  assert.equal(response.status,200);
  const value = meta(html);
  assert.equal(value("twitter:card"),"general","the card type comes from the page");
  for (const name of ["og:image","twitter:image"]) assert.match(value(name),new RegExp(`^${home}/p/${id}\\.png\\?v=[a-f0-9]{10}$`));
  for (const name of ["og:title","twitter:title"]) assert.equal(value(name),"A joke from JustKiddingBro");
  for (const name of ["description","og:description","twitter:description","og:image:alt","twitter:image:alt"]) assert.match(value(name),/^Card joke \d+ &#34;quoted&#34; &#60;b&#62;$/);
  assert.equal(value("og:url"),home+"/p/"+id);
  assert.equal((await visit("/p/"+id,"HEAD")).response.status,200);
  assert.equal((await visit("/p/missing")).response.status,404);
  assert.equal(stored(id),2,"opening the page gets its card ready");
});

test("a link in a language previews the translation, with its own card",async () => {
  const { id,body } = await joke();
  translate(id,"es","Un chiste traducido");
  const value = meta((await visit("/p/"+id+"?lang=es")).body);
  assert.deepEqual(["og:title","og:description","og:image:alt","og:url"].map(value),["Un chiste de JustKiddingBro","Un chiste traducido","Un chiste traducido",home+"/p/"+id+"?lang=es"]);
  assert.match(value("og:image"),new RegExp(`/p/${id}\\.es\\.png\\?v=`));
  const [es,en,de,plain] = await cards.cardJokes([[id,"es"],[id,"en"],[id,"de"],[id,""]]);
  assert.deepEqual([es,en,de,plain].map(item => item.body),["Un chiste traducido",body,body,body]);
  assert.equal(new Set([es,en,de,plain].map(cards.cardPath)).size,4);
  assert.match(meta((await visit("/p/"+id+"?lang=xx")).body)("og:url"),new RegExp(id+"$"),"an unknown language is ignored");
  assert.equal(Object.keys(cards.cardTitles).length,20);
});

test("one visit draws a card in every language that has been read, and each is kept apart",async () => {
  const [first,second] = [await joke(),await joke()];
  translate(first.id,"es","Primero"); translate(second.id,"ar","الثاني");
  const { response,body } = await visit("/p/"+first.id+".es.png");
  assert.deepEqual([response.status,response.headers.get("content-type"),body],[200,"image/png",png.toString()]);
  assert.equal(asked.length,1);
  assert.deepEqual([asked[0].name,asked[0].viewport],["screenshot",{ width:1200,height:630 }]);
  assert.deepEqual([stored(first.id),stored(second.id)],[3,3]);
  await visit("/p/"+second.id+".ar.png"); await visit("/p/"+second.id+".png");
  assert.equal(asked.length,1,"both were ready");
  assert.equal((await visit("/p/unknown.png")).response.status,404);
});

test("several requests at once draw one card",async () => {
  const { id } = await joke();
  const seen = await Promise.all([1,2,3].map(() => card(id,"",1000)));
  assert.ok(seen.every(image => image.equals(png)));
  assert.equal(asked.length,1);
});

test("a busy or broken browser falls back to the general yellow card and is never kept",async () => {
  const { id } = await joke();
  answer = () => { throw new Error("down"); };
  const { response,body } = await visit("/p/"+id+".png");
  assert.deepEqual([response.status,response.headers.get("cache-control"),body],[200,"no-store","general card"]);
  db.exec("DELETE FROM quotas");
  answer = () => new Response("slow down",{ status:429 });
  assert.equal(await card(id,"",50),null);
  assert.equal(stored(id),0);
  cards.setBrowser(undefined);
  assert.equal(await card(id),null,"without a browser nobody waits");
});

test("only a list signed here can be read or filled in",async () => {
  const { id } = await joke();
  answer = () => new Response(png);
  await card(id,"",50);
  const address = list(asked[0]);
  const [{ version }] = JSON.parse((await visit(address)).body);
  for (const wrong of ["/api/card?draw=","/api/card?draw=x.y",address.slice(0,-1)+(address.endsWith("0") ? "1" : "0")]) {
    assert.equal((await visit(wrong)).response.status,404);
    assert.equal((await hand(wrong,version)).status,404);
  }
  assert.equal((await hand(address,"0000000000")).status,404);
  assert.equal((await hand(address,version,"not a picture")).status,400);
  assert.equal((await hand(address,version,Buffer.alloc(1_000_001))).status,413);
  assert.equal((await worker.fetch(new Request(home+address+"&version="+version,{ method:"POST",body:png }),env,{})).status,403);
  assert.equal(stored(id),0);
  assert.equal((await hand(address,version)).status,200);
  assert.equal(stored(id),1);
});

test("editing, hiding, deleting or removing the country removes every language",async () => {
  for (const change of ["body='Edited'","hidden=1","country=NULL"]) {
    const one = await joke();
    translate(one.id,"es","Uno "+change);
    db.exec("DELETE FROM quotas");
    await card(one.id,"es");
    assert.equal(stored(one.id),3);
    db.exec(`UPDATE posts SET laughs=laughs+1 WHERE id='${one.id}'`);
    assert.equal(stored(one.id),3,"a reaction keeps them");
    db.exec(`UPDATE posts SET ${change} WHERE id='${one.id}'`);
    assert.equal(stored(one.id),0,change);
  }
  const one = await joke();
  db.exec("DELETE FROM quotas");
  await card(one.id);
  await store.deleteGuest(one.owner);
  assert.equal(stored(one.id),0);
  assert.equal((await visit("/p/"+one.id+".png")).response.status,404);
});

test("a translation that arrives later replaces the original on that card",async () => {
  const { id } = await joke();
  await card(id,"es");
  const before = cards.cardPath((await cards.cardJokes([[id,"es"]]))[0]);
  const count = stored(id);
  translate(id,"es","Ya traducido");
  assert.equal(stored(id),count-1);
  assert.notEqual(cards.cardPath((await cards.cardJokes([[id,"es"]]))[0]),before);
});

test("a card drawn while its joke changed is thrown away",async () => {
  const { id } = await joke();
  answer = async options => {
    const [{ version }] = JSON.parse((await visit(list(options))).body);
    db.exec(`UPDATE posts SET hidden=1 WHERE id='${id}'`);
    assert.equal((await hand(list(options),version)).status,404);
    return new Response(png);
  };
  assert.equal(await card(id,"",50),null);
  assert.equal(stored(id),0);
});

test("cards are drawn ahead of time, within a daily limit",async () => {
  const { id } = await joke();
  await cards.fillCards(home);
  assert.deepEqual([stored(id),asked.length],[2,1]);
  await cards.fillCards(home);
  assert.equal(asked.length,1,"nothing is missing");
  const two = await joke();
  db.prepare("INSERT INTO quotas(scope,expires,count) VALUES ('cards-ahead',?,100) ON CONFLICT(scope) DO UPDATE SET count=100").run(Date.now()+1e6);
  db.exec("DELETE FROM quotas WHERE scope='cards'");
  await cards.fillCards(home);
  assert.deepEqual([stored(two.id),asked.length],[0,1]);
});
