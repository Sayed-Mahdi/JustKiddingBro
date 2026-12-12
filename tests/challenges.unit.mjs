import test, { before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = "https://jokes.example", today = Date.UTC(2026,11,12), day = 86400000;
let api, db, challenges, languages, prompts;
before(async () => {
  Object.assign(process.env,{ NODE_ENV:"production",NOBIO_LOCAL_MODE:"1",NOBIO_PUBLIC_URL:home,APP_SECRET:"s".repeat(40),TURNSTILE_SITE_KEY:"",TURNSTILE_SECRET_KEY:"" });
  registerHooks({ resolve:(name,context,next) => next(/\/(lib|worker)\/[^/]+\.ts$/.test(context.parentURL ?? "") && /^\.\.?\//.test(name) && !/\.(ts|json)$/.test(name) ? name+".ts" : name,context) });
  challenges = await import("../lib/challenges.ts");
  ({ default:prompts } = await import("../lib/challenges.json",{ with:{ type:"json" } }));
  languages = Object.keys((await import("../lib/interface-locale.ts")).interfaceLanguages);
  ({ handleApi:api } = await import("../lib/api.ts"));
  const { setDatabase } = await import("../lib/database.ts");
  const { openDatabase } = await import("../lib/dev-database.ts");
  const database = openDatabase(join(mkdtempSync(join(tmpdir(),"jkb-challenges-")),"test.sqlite"));
  setDatabase(database);
  db = database.store;
});
function visitor(ip,country) {
  let cookie = "";
  return async (query,body) => {
    const response = await api(new Request(home+"/api/nobio"+query,{ method:body ? "POST" : "GET",headers:{ host:"jokes.example",cookie,...(body ? { origin:home,"content-type":"application/json" } : {}) },body:body && JSON.stringify(body) }),{ country,ip,defer:() => {} });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { status:response.status,...await response.json() };
  };
}

test("every language has the same 100 different prompts",() => {
  assert.deepEqual(Object.keys(prompts).sort(),[...languages].sort());
  for (const language of languages) {
    assert.equal(new Set(prompts[language]).size,100,language);
    for (const line of prompts[language]) assert.ok(line.trim() === line && line.length>5 && line.length<=160,line);
    if (language !== "en") assert.ok(prompts[language].every((line,index) => line !== prompts.en[index]),language);
  }
});

test("the challenge changes once a day at midnight UTC, for 100 days before repeating",() => {
  assert.deepEqual(challenges.dailyChallenge("en",today),{ id:"comedy:2026-12-12",body:"Share your funniest childhood joke or story." });
  assert.equal(challenges.dailyChallenge("en",today+day-1).body,prompts.en[0]);
  assert.equal(challenges.dailyChallenge("en",today+day).body,prompts.en[1]);
  const run = Array.from({ length:100 },(_,index) => challenges.dailyChallenge("en",today+index*day).body);
  assert.equal(new Set(run).size,100);
  assert.equal(challenges.dailyChallenge("en",today+100*day).body,run[0]);
  for (const id of [null,"comedy:nonsense","comedy:2026-12-11","other"]) assert.equal(challenges.challengePrompt(id,"en"),null);
});

test("everyone gets the same challenge in their own language, with or without joke translation",async () => {
  const here = visitor("203.0.113.1","US"), there = visitor("203.0.113.2","JP");
  const [english,japanese,original,plain] = [(await here("?lang=en&translate=en")).challenge,(await there("?lang=ja&translate=ja")).challenge,(await there("?lang=ja")).challenge,(await here("")).challenge];
  const index = prompts.en.indexOf(english.body);
  assert.ok(index>=0);
  assert.deepEqual([japanese.id,japanese.body],[english.id,prompts.ja[index]]);
  assert.deepEqual(original,japanese);
  assert.deepEqual(plain,english);
  assert.deepEqual((await here("?lang=xx")).challenge,english);
});

test("submissions carry the prompt they answered, even after the challenge moves on",async () => {
  const author = visitor("203.0.113.3","DE"), reader = visitor("203.0.113.4","FR");
  await author("",{ action:"session" });
  const { challenge } = await author("?lang=de");
  const index = prompts.de.indexOf(challenge.body);
  assert.equal((await author("",{ action:"post",body:"An answer to the challenge",challenge:"comedy:2020-01-01" })).status,409);
  const posted = await author("?lang=de",{ action:"post",body:"An answer to the challenge",challenge:challenge.id });
  assert.equal(posted.posts[0].prompt,prompts.de[index]);
  assert.equal((await author("",{ action:"post",body:"Just a joke, no challenge" })).status,200);
  const page = await reader("?feed=Latest&offset=0&lang=fr");
  assert.deepEqual(page.posts.map(post => post.prompt).sort(),[prompts.fr[index],undefined]);
  assert.equal((await reader("?feed=Challenge&offset=0&lang=fr")).posts.length,1);
  db.exec("UPDATE posts SET question='comedy:2026-12-13' WHERE question IS NOT NULL; DELETE FROM page_cache");
  assert.equal((await reader("?feed=Latest&offset=0&lang=fr")).posts.find(post => post.challenge).prompt,prompts.fr[1]);
});
