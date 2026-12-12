import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = "https://jokes.example";
const env = { NODE_ENV:"production",NOBIO_PUBLIC_URL:home,APP_SECRET:"s".repeat(40),NOBIO_PAGE_CACHE:"off",TURNSTILE_SITE_KEY:"site",TURNSTILE_SECRET_KEY:"secret",
  STAFF_KEY:"ab".repeat(32),STAFF_TOTP_SECRET:"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",CLOUDFLARE_ACCOUNT_ID:"",CLOUDFLARE_API_TOKEN:"" };
let api, store, database, provider, ai, human;
before(async () => {
  Object.assign(process.env,env);
  registerHooks({ resolve:(name,context,next) => next(/\/(lib|worker)\/[^/]+\.ts$/.test(context.parentURL ?? "") && /^\.\.?\//.test(name) && !/\.(ts|json)$/.test(name) ? name+".ts" : name,context) });
  ({ handleApi:api } = await import("../lib/api.ts"));
  const { setDatabase } = await import("../lib/database.ts");
  const { openDatabase } = await import("../lib/dev-database.ts");
  provider = await import("../lib/translation-provider.ts");
  store = await import("../lib/store.ts");
  database = openDatabase(join(mkdtempSync(join(tmpdir(),"jkb-api-")),"test.sqlite"));
  setDatabase(database);
  globalThis.fetch = async (url,options) => {
    assert.equal(String(url),"https://challenges.cloudflare.com/turnstile/v0/siteverify");
    return Response.json({ success:human && JSON.parse(options.body).response === "human",hostname:new URL(home).hostname });
  };
});
beforeEach(() => {
  human = true;
  database.store.exec("DELETE FROM quotas; DELETE FROM translation_usage");
  ai = { calls:0,answer:async ({ text }) => ({ translated_text:"¡"+text+" traducido!" }) };
  provider.setWorkersAI({ run:async (model,input) => { if (model.includes("llama-guard")) return { response:"safe" }; ai.calls++; ai.chars = (ai.chars ?? 0)+[...input.text].length; return ai.answer(input); } });
});

let address = 0;
function visitor({ country = "DE",ip = "203.0.113."+(++address) } = {}) {
  let cookie = "";
  const call = async (path,body,headers = {}) => {
    const response = await api(new Request(home+path,{ method:body ? "POST" : "GET",
      headers:{ host:"jokes.example",...(body ? { origin:home,"content-type":"application/json" } : {}),...(cookie ? { cookie } : {}),...headers },body:body && JSON.stringify(body) }),
    { country,ip,defer:() => {} });
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status:response.status,set,data:await response.json() };
  };
  return { call,act:(action,extra) => call("/api/nobio",{ action,...extra }),join:() => call("/api/nobio",{ action:"session",captchaToken:"human" }),
    translate:(target,items) => call("/api/translate",{ target,items },{ "x-nobio-translate":"1" }) };
}

test("a session needs a human check and gets a locked-down cookie",async () => {
  const guest = visitor();
  assert.equal((await guest.act("session")).status,428);
  assert.equal((await guest.act("session",{ captchaToken:"robot" })).status,428);
  const joined = await guest.join();
  assert.equal(joined.status,200);
  for (const part of ["__Host-jkb_guest=","HttpOnly","Secure","SameSite=Strict","Path=/"]) assert.ok(joined.set.includes(part),part);
  const token = joined.set.match(/=([a-f0-9]{64});/)[1];
  assert.equal(database.store.prepare("SELECT COUNT(*) n FROM sessions WHERE id=?").get(token).n,0,"only a hash of the token is stored");
  assert.equal((await guest.call("/api/nobio")).data.session,true);
  delete process.env.TURNSTILE_SECRET_KEY;
  try { assert.equal((await visitor().join()).status,503); } finally { process.env.TURNSTILE_SECRET_KEY = "secret"; }
});

test("signups from one address are limited",async () => {
  const results = [];
  for (let index=0; index<12; index++) results.push((await visitor({ ip:"198.51.100.1" }).join()).status);
  assert.deepEqual(results,[...Array(10).fill(200),429,429]);
});

test("country stays private until the guest agrees, and leaves old jokes when they change their mind",async () => {
  const guest = visitor({ country:"DE" });
  await guest.join();
  const first = (await guest.act("post",{ body:"My umbrella only works indoors." })).data;
  assert.equal(first.countryPrivacy.decided,false);
  assert.equal(first.detectedCountry,"DE");
  assert.equal(first.posts.find(post => post.id === first.mine[0]).country,null);
  await guest.act("country-privacy",{ field:"disclose",enabled:true });
  const second = (await guest.act("post",{ body:"My raincoat is afraid of water." })).data;
  assert.equal(second.posts.find(post => post.id === second.mine[0]).country,"DE");
  assert.equal((await guest.act("post",{ body:"Forged",country:"FR" })).status,400);
  const hidden = (await guest.act("country-privacy",{ field:"disclose",enabled:false })).data;
  assert.equal(hidden.countryPrivacy.decided,true);
  assert.ok(hidden.posts.every(post => post.country === null));
  await guest.act("country-privacy",{ field:"disclose",enabled:true });
  const third = (await guest.act("post",{ body:"My boots asked for a lift." })).data;
  const kept = (await guest.act("country-privacy",{ field:"disclose",enabled:false,keepPrevious:true })).data;
  assert.equal(kept.countryPrivacy.disclose,false);
  assert.equal(kept.posts.find(post => post.id === third.mine[0]).country,"DE","the composer switch leaves earlier jokes alone");
  const one = (await guest.act("remove-country",{ post:third.mine[0] })).data;
  assert.equal(one.posts.find(post => post.id === third.mine[0]).country,null);
  const tor = visitor({ country:"T1" });
  await tor.join();
  assert.equal((await tor.call("/api/nobio")).data.detectedCountry,null);
});

test("fast writing asks for another human check",async () => {
  const guest = visitor();
  await guest.join();
  for (let index=0; index<4; index++) assert.equal((await guest.act("post",{ body:"Distinct burst joke number "+index })).status,200);
  assert.equal((await guest.act("post",{ body:"The fifth burst joke" })).status,428);
  assert.equal((await guest.act("post",{ body:"The fifth burst joke",captchaToken:"human" })).status,200);
  assert.equal((await guest.act("post",{ body:"A sixth burst joke" })).status,429);
});

test("simultaneous posts cannot pass the limit or repeat a joke",async () => {
  const guest = visitor();
  await guest.join();
  const same = await Promise.all(Array.from({ length:6 },() => guest.act("post",{ body:"One joke sent six times at once" })));
  assert.equal(same.filter(result => result.status === 200).length,1);
});

test("staff need the key and a fresh code, and a code works once",async () => {
  const codeNow = () => {
    const bits = [...env.STAFF_TOTP_SECRET].map(letter => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5,"0")).join("");
    const key = Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte,2)));
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
    const hash = createHmac("sha1",key).update(counter).digest();
    return String((hash.readUInt32BE(hash[19]&15)&0x7fffffff)%1e6).padStart(6,"0");
  };
  const sign = (person,key,code) => person.call("/api/staff",{ action:"sign-in",key,code });
  const staff = visitor(), other = visitor();
  const code = codeNow();
  assert.deepEqual((await staff.call("/api/staff")).data,{ verified:false });
  assert.equal((await staff.call("/api/staff",{ action:"decide" })).status,404);
  assert.equal((await sign(staff,"cd".repeat(32),code)).status,403);
  assert.equal((await sign(staff,env.STAFF_KEY,code === "000000" ? "000001" : "000000")).status,403);
  assert.equal((await sign(staff,env.STAFF_KEY,code)).status,200);
  assert.equal((await sign(other,env.STAFF_KEY,code)).status,403);
  assert.equal((await staff.call("/api/staff")).data.verified,true);
  assert.equal((await other.call("/api/staff",undefined,{ cookie:"__Host-jkb_staff="+(Date.now()+1e6)+".forged" })).data.verified,false);
});

test("parallel readers, retries and spares stay inside the daily translation allowance",async () => {
  const guests = [];
  const ids = [];
  for (let person=0; person<5; person++) {
    const guest = visitor();
    await guest.join();
    for (let index=0; index<4; index++) await guest.act("post",{ body:`Guest ${person} owns a talking lamp. It complains about evening shift ${index}.`,language:"en" });
    ids.push(...(await guest.call("/api/nobio")).data.mine);
    guests.push(guest);
  }
  process.env.NOBIO_TRANSLATION_DAILY_CHARS = "700";
  try {
    // Half of the calls fail after being sent, which is when the provider may still bill them.
    ai.answer = async ({ text }) => { if (ai.calls%2) throw new Error("connection lost"); return { translated_text:"¡"+text+" traducido!" }; };
    const all = await Promise.all(guests.flatMap(guest => [0,4,8,12,16].map(start => guest.translate("es",ids.slice(start,start+4).map(id => ({ kind:"post",id }))))));
    assert.ok(all.every(result => result.status === 200));
    assert.ok(ai.calls>0);
    assert.ok(ai.chars<=700,"sent "+ai.chars+" characters");
    const used = database.store.prepare("SELECT chars FROM translation_usage WHERE period LIKE 'day:%'").get().chars;
    assert.ok(used>=ai.chars && used<=700,"recorded "+used+" for "+ai.chars);
  } finally { delete process.env.NOBIO_TRANSLATION_DAILY_CHARS; }
});

test("a saved translation is served again without another call",async () => {
  const guest = visitor();
  await guest.join();
  const state = (await guest.act("post",{ body:"My houseplant has stronger opinions than I do.",language:"en" })).data;
  const items = [{ kind:"post",id:state.mine[0] }];
  ai.answer = async () => ({ translated_text:"Ma plante verte a des opinions plus fortes que les miennes." });
  assert.equal((await guest.translate("fr",items)).data.items[0].state,"done");
  const calls = ai.calls;
  assert.equal((await visitor().translate("fr",items)).data.items[0].state,"done");
  assert.equal(ai.calls,calls);
  assert.equal((await visitor().call("/api/nobio?feed=Latest&offset=0&asOf="+Date.now()+"&translate=fr")).data.posts.find(post => post.id === state.mine[0]).translation.target,"fr");
  await guest.act("edit",{ post:state.mine[0],body:"My houseplant now votes." });
  assert.equal(database.store.prepare("SELECT COUNT(*) n FROM translations WHERE item=?").get(state.mine[0]).n,0);
});

test("public pages never carry owners, and cleanup keeps live sessions",async () => {
  const guest = visitor();
  await guest.join();
  await guest.act("post",{ body:"My diary reads itself and sighs." });
  const owners = database.store.prepare("SELECT DISTINCT owner FROM posts").all().map(row => row.owner);
  const pages = JSON.stringify([(await visitor().call("/api/nobio")).data,(await visitor().call("/api/nobio?feed=Latest")).data,(await visitor().call("/api/world")).data]);
  assert.ok(owners.every(owner => !pages.includes(owner)));
  assert.ok(!/"(owner|fingerprint|hidden)"/.test(pages));
  await store.cleanUp();
  assert.equal((await guest.call("/api/nobio")).data.session,true);
});

test("the Worker trusts only Cloudflare's country, for every kind of visitor",async () => {
  const { default:worker } = await import("../worker/index.ts");
  const ask = async (cf,headers = {}) => {
    const request = new Request(home+"/api/nobio",{ headers });
    if (cf) Object.defineProperty(request,"cf",{ value:cf });
    const data = await (await worker.fetch(request,{ DB:database,ASSETS:{} },{ waitUntil() {} })).json();
    assert.ok(!JSON.stringify(data).match(/Ankara|39\.9|203\.0\.113/));
    return data.detectedCountry;
  };
  for (const country of ["TR","US","JP","BR","NG","IN","AQ"]) assert.equal(await ask({ country,city:"Ankara",latitude:"39.9" },{ "cf-connecting-ip":"203.0.113.9" }),country);
  for (const country of ["XX","T1","",undefined]) assert.equal(await ask({ country }),null);
  assert.equal(await ask(null),null);
  assert.equal(await ask({ country:"TR" },{ "cf-ipcountry":"DE","x-vercel-ip-country":"DE","x-simulated-country":"DE" }),"TR");
});
