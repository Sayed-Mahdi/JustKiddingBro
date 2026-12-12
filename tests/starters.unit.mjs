import test, { before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { minuteOf, starters } from "../scripts/schedule-starters.mjs";

const list = starters(), start = Date.UTC(2026,11,12,12), step = 120000;
let store, queue, db;
before(async () => {
  Object.assign(process.env,{ APP_SECRET:"s".repeat(40),NOBIO_PAGE_CACHE:"off" });
  registerHooks({ resolve:(name,context,next) => next(/\/lib\/[^/]+\.ts$/.test(context.parentURL ?? "") && /^\.\.?\//.test(name) && !/\.(ts|json)$/.test(name) ? name+".ts" : name,context) });
  store = await import("../lib/store.ts");
  queue = await import("../lib/starters.ts");
  const { setDatabase } = await import("../lib/database.ts");
  const { openDatabase } = await import("../lib/dev-database.ts");
  const database = openDatabase(join(mkdtempSync(join(tmpdir(),"jkb-starters-")),"test.sqlite"));
  setDatabase(database);
  db = database.store;
});
const load = () => list.forEach((item,index) => db.prepare("INSERT OR IGNORE INTO starter_comments(id,post,body,language,english,due) VALUES (?,?,?,?,?,?)")
  .run(item.id,item.post,item.body,item.language,item.english,start+index*step));
const published = () => db.prepare("SELECT id,created,country,parent FROM comments WHERE owner='community-starters' ORDER BY created").all();

test("there are 50 different starters of 100 to 500 words, in at least 15 languages and 25 countries",() => {
  assert.equal(list.length,50);
  for (const { id,body,language } of list) {
    const words = [...new Intl.Segmenter(language,{ granularity:"word" }).segment(body)].filter(part => part.isWordLike).length;
    assert.ok(words>=100 && words<=500,id+" has "+words+" words");
  }
  assert.equal(new Set(list.map(item => item.body)).size,50);
  assert.ok(new Set(list.map(item => item.language)).size>=15);
  assert.ok(new Set(list.map(item => item.region)).size>=25);
});

test("the pace slows by a minute every ten comments",() => {
  const gaps = list.map((_,index) => index ? minuteOf(index)-minuteOf(index-1) : 2);
  assert.deepEqual(gaps,[2,3,4,5,6].flatMap(gap => Array(10).fill(gap)));
  assert.equal(minuteOf(49),198);
});

test("one is published every two minutes, once, labeled, and then it stops",async () => {
  const { id:author } = await store.guest();
  for (const post of new Set(list.map(item => item.post))) db.prepare("INSERT INTO posts(id,owner,body,created) VALUES (?,?,'Joke',1)").run(post,author);
  const [first] = list;
  db.prepare("INSERT INTO comments(id,post,owner,body,created,depth) VALUES ('real',?,?,'A genuine reply',1,0)").run(first.post,author);
  load();
  assert.equal(await queue.publishStarters(start-1),start);
  assert.equal(published().length,0);
  for (let turn = 0; turn<3; turn++) {
    await Promise.all([1,2,3].map(() => queue.publishStarters(start+turn*step)));
    assert.equal(published().length,turn+1);
  }
  // Nobody visited for a while: each still carries its own time.
  assert.equal(await queue.publishStarters(start+100*step),null);
  assert.deepEqual(published().map(row => row.created),list.map((_,index) => start+index*step));
  assert.ok(published().every(row => row.country === null && row.parent === null));
  load();
  assert.equal(await queue.publishStarters(start+200*step),null);
  assert.equal(published().length,50,"loading the schedule again adds nothing");

  const { posts,notifications } = await store.snapshot(author,first.post,"en");
  const thread = posts.find(post => post.id === first.post).comments;
  assert.deepEqual(thread.filter(comment => !comment.starter).map(comment => comment.id),["real"]);
  assert.ok(thread.filter(comment => comment.starter).every(comment => comment.country === null));
  assert.ok(!JSON.stringify(posts).includes("community-starters"));
  assert.deepEqual(notifications,[],"authors are not told that somebody replied");
  for (const item of list.filter(item => item.english)) assert.equal(db.prepare("SELECT value FROM translations WHERE kind='comment' AND item=? AND target='en'").get(item.id).value,item.english);
});

test("a visitor can reply to a starter, nobody can sign in as its owner, and a removed one stays removed",async () => {
  const { id:visitor } = await store.guest();
  await store.mutate(visitor,{ action:"comment",post:list[0].post,parent:"starter-01",body:"Ha, that was my ticket" },null);
  assert.equal(db.prepare("SELECT depth FROM comments WHERE parent='starter-01'").get().depth,1);
  assert.equal(await store.viewer("community-starters"),null);
  db.exec("UPDATE comments SET moderated_body=body,body='' WHERE id='starter-02'");
  await queue.publishStarters(start+300*step);
  assert.equal(db.prepare("SELECT body FROM comments WHERE id='starter-02'").get().body,"");
});

test("a hidden joke gets no starter",async () => {
  db.exec(`INSERT INTO starter_comments(id,post,body,language,due) SELECT 'late',id,'Text','en',5 FROM posts LIMIT 1; UPDATE posts SET hidden=1 WHERE id=(SELECT post FROM starter_comments WHERE id='late')`);
  assert.equal(await queue.publishStarters(),null);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM comments WHERE id='late'").get().n,0);
});
