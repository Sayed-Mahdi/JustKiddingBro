import test, { before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { curated, together } from "../scripts/schedule-originals.mjs";

const now = Date.UTC(2026,11,12,16), everything = curated(now), list = everything.slice(0,together), queued = everything.slice(together);
let store, queue, comedy, db;
before(async () => {
  Object.assign(process.env,{ APP_SECRET:"s".repeat(40),NOBIO_PAGE_CACHE:"off" });
  registerHooks({ resolve:(name,context,next) => next(/\/lib\/[^/]+\.ts$/.test(context.parentURL ?? "") && /^\.\.?\//.test(name) && !/\.(ts|json)$/.test(name) ? name+".ts" : name,context) });
  store = await import("../lib/store.ts");
  queue = await import("../lib/originals.ts");
  comedy = await import("../lib/comedy.ts");
  const { setDatabase } = await import("../lib/database.ts");
  const { openDatabase } = await import("../lib/dev-database.ts");
  const database = openDatabase(join(mkdtempSync(join(tmpdir(),"jkb-originals-")),"test.sqlite"));
  setDatabase(database);
  db = database.store;
});
const load = () => list.forEach(item => db.prepare("INSERT OR IGNORE INTO original_posts(id,body,language,english,inspired,due) VALUES (?,?,?,?,?,?)")
  .run(item.id,item.body,item.language,item.english,item.inspired,item.due));

test("the curated jokes keep their countries, lengths and English versions",() => {
  assert.equal(new Set(everything.map(item => item.body)).size,70);
  assert.deepEqual(Object.fromEntries(Object.entries(Object.groupBy(everything,item => item.inspired)).map(([country,items]) => [country,items.length])),{ FR:10,US:16,IN:10,GB:19,"001":3,AU:5,IE:3,CA:2,MX:1,DE:1 });
  for (const { body,language,english } of everything) {
    assert.ok(comedy.countWords(body)<=comedy.jokeWords);
    assert.equal(language !== "en",Boolean(english));
  }
});

test("they are published once, in order, labeled and without a visitor location",async () => {
  load();
  await Promise.all([1,2,3].map(() => queue.publishOriginals(now)));
  load();
  assert.equal(await queue.publishOriginals(now+86400000),null);
  const posts = [...(await store.feedPage("Latest",0,now,"en")).posts,...(await store.feedPage("Latest",12,now,"en")).posts];
  assert.deepEqual(posts.map(post => post.body),list.map(item => item.body));
  assert.ok(posts.every(post => post.country === null && post.inspired && now-post.created<1000 && !post.reactions));
  assert.equal(posts[0].translation.value,list[0].english);
  assert.ok(!JSON.stringify(posts).includes("community-starters"));
  const { jokes,originals:ours,countries,members,inspired } = await store.worldActivity();
  assert.deepEqual([jokes,ours,countries,members],[20,20,0,0]);
  assert.deepEqual(inspired.map(row => row.country).sort(),["FR","GB","IN","US"]);
  assert.equal(await store.viewer("community-starters"),null);
});

test("a joke may hold 250 words and a reply 400 characters",async () => {
  const { id } = await store.guest();
  const { id:post } = await store.mutate(id,{ action:"post",body:"funny ".repeat(250) },null);
  await assert.rejects(store.mutate(id,{ action:"post",body:"words ".repeat(251) },null),/250 words/);
  await assert.rejects(store.mutate(id,{ action:"post",body:"b".repeat(2501) },null),/250 words/);
  await assert.rejects(store.mutate(id,{ action:"comment",post,body:"c".repeat(401) },null),/400/);
  // Languages written without spaces are counted in words too.
  assert.equal(comedy.countWords("我今天很高兴"),4);
});

test("fifty posts follow one every five minutes, survive failures and stop",async () => {
  assert.equal(queued.length,50);
  assert.equal(queued[0].due,now+300000);
  assert.equal(queued[49].due-now,250*60000);
  const add = db.prepare("INSERT OR IGNORE INTO original_posts(id,body,language,english,inspired,due) VALUES (?,?,?,?,?,?)");
  queued.forEach(item => add.run(item.id,item.body,item.language,item.english,item.inspired,item.due));
  const live = () => db.prepare("SELECT COUNT(*) n FROM posts WHERE owner='community-starters'").get().n-together;
  assert.equal(await queue.publishOnSchedule(now+299999),queued[0].due);
  assert.equal(live(),0);
  // Two clocks at once, and a restart, still publish it once.
  await Promise.all([1,2].map(() => queue.publishOnSchedule(queued[0].due)));
  assert.equal(await queue.publishOnSchedule(queued[0].due),queued[1].due);
  assert.equal(live(),1);
  db.exec("CREATE TRIGGER broken BEFORE INSERT ON posts BEGIN SELECT RAISE(ABORT,'broken on purpose'); END");
  const later = queued[1].due;
  for (let attempt = 1; attempt<queue.pauseAfter; attempt++) assert.equal(await queue.publishOnSchedule(later),later+60000);
  assert.equal(await queue.publishOnSchedule(later),null);
  db.exec("DROP TRIGGER broken");
  assert.equal(await queue.publishOnSchedule(later),null);
  assert.equal(live(),1);
  assert.match(db.prepare("SELECT error FROM original_posts WHERE id=?").get(queued[1].id).error,/broken on purpose/);
  db.exec("UPDATE original_posts SET failures=0");
  for (const item of queued.slice(1)) await queue.publishOnSchedule(item.due);
  assert.equal(live(),50);
  assert.equal(await queue.publishOnSchedule(now+86400000),null);
  assert.equal(live(),50);
});
