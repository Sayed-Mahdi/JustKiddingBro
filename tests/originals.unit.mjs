import test, { before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { minuteOf, originals } from "../scripts/schedule-originals.mjs";

const list = originals(), start = Date.UTC(2026,11,12,12), at = index => start+minuteOf(index)*60000;
let store, queue, db;
before(async () => {
  Object.assign(process.env,{ APP_SECRET:"s".repeat(40),NOBIO_PAGE_CACHE:"off" });
  registerHooks({ resolve:(name,context,next) => next(/\/lib\/[^/]+\.ts$/.test(context.parentURL ?? "") && /^\.\.?\//.test(name) && !/\.(ts|json)$/.test(name) ? name+".ts" : name,context) });
  store = await import("../lib/store.ts");
  queue = await import("../lib/originals.ts");
  const { setDatabase } = await import("../lib/database.ts");
  const { openDatabase } = await import("../lib/dev-database.ts");
  const database = openDatabase(join(mkdtempSync(join(tmpdir(),"jkb-originals-")),"test.sqlite"));
  setDatabase(database);
  db = database.store;
});
const load = () => list.forEach((item,index) => db.prepare("INSERT OR IGNORE INTO original_posts(id,body,language,english,inspired,due) VALUES (?,?,?,?,?,?)")
  .run(item.id,item.body,item.language,item.english,item.inspired,at(index)));
const published = () => db.prepare("SELECT id,created,country FROM posts WHERE inspired IS NOT NULL ORDER BY created").all();

test("there are 50 different stories of 100 to 500 words from at least 30 countries",() => {
  assert.equal(new Set(list.map(item => item.body)).size,50);
  assert.ok(new Set(list.map(item => item.inspired)).size>=30);
  for (const { id,body,language } of list) {
    const words = [...new Intl.Segmenter(language,{ granularity:"word" }).segment(body)].filter(part => part.isWordLike).length;
    assert.ok(words>=100 && words<=500,id+" has "+words+" words");
  }
  assert.deepEqual(list.map((_,index) => index ? minuteOf(index)-minuteOf(index-1) : 2),[2,3,4,5,6].flatMap(gap => Array(10).fill(gap)));
});

test("each is published once, on time, labeled and without a location, and then it stops",async () => {
  load();
  assert.equal(await queue.publishOriginals(start-1),start);
  for (let turn = 0; turn<3; turn++) {
    await Promise.all([1,2,3].map(() => queue.publishOriginals(at(turn))));
    assert.equal(published().length,turn+1);
  }
  assert.equal(await queue.publishOriginals(at(49)),null);
  load();
  assert.equal(await queue.publishOriginals(at(49)+86400000),null);
  assert.deepEqual(published().map(row => row.created),list.map((_,index) => at(index)));
  assert.ok(published().every(row => row.country === null));
  const { posts } = await store.feedPage("Latest",0,at(49),"en");
  assert.equal(posts[0].id,"original-50");
  assert.equal(posts[0].inspired,list[49].inspired);
  assert.equal(posts[0].translation.value,list[49].english);
  assert.ok(!JSON.stringify(posts).includes("community-starters"));
  const { jokes,regions } = await store.worldActivity();
  assert.equal(jokes,0); assert.deepEqual(regions,[]);
  assert.equal(await store.viewer("community-starters"),null);
});

test("a joke may hold 3,500 characters and a reply 400",async () => {
  const { id } = await store.guest();
  const { id:post } = await store.mutate(id,{ action:"post",body:"ha ".repeat(1166)+"ha" },null);
  await assert.rejects(store.mutate(id,{ action:"post",body:"b".repeat(3501) },null),/3500/);
  await assert.rejects(store.mutate(id,{ action:"comment",post,body:"c".repeat(401) },null),/400/);
});
