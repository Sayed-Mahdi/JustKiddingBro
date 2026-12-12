import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = "https://jokes.example";
let api, store, db, provider, verdict, work, patterns;
before(async () => {
  Object.assign(process.env,{ NODE_ENV:"production",NOBIO_LOCAL_MODE:"1",NOBIO_PUBLIC_URL:home,APP_SECRET:"s".repeat(40),NOBIO_PAGE_CACHE:"on",TURNSTILE_SITE_KEY:"",TURNSTILE_SECRET_KEY:"",STAFF_KEY:"ab".repeat(32),STAFF_TOTP_SECRET:"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP" });
  registerHooks({ resolve:(name,context,next) => next(/\/(lib|worker)\/[^/]+\.ts$/.test(context.parentURL ?? "") && /^\.\.?\//.test(name) && !/\.(ts|json)$/.test(name) ? name+".ts" : name,context) });
  ({ handleApi:api } = await import("../lib/api.ts"));
  ({ patterns } = await import("../lib/screening.ts"));
  const { setDatabase } = await import("../lib/database.ts");
  const { openDatabase } = await import("../lib/dev-database.ts");
  provider = await import("../lib/translation-provider.ts");
  store = await import("../lib/store.ts");
  const database = openDatabase(join(mkdtempSync(join(tmpdir(),"jkb-staff-")),"test.sqlite"));
  setDatabase(database);
  db = database.store;
});
beforeEach(() => {
  db.exec("DELETE FROM quotas; DELETE FROM translation_usage");
  delete process.env.NOBIO_SCREENING_DAILY_NEURONS;
  verdict = () => "\n\nsafe";
  provider.setWorkersAI({ run:async (model,input) => { assert.equal(model,"@cf/meta/llama-guard-3-8b"); return { response:verdict(input.messages[0].content) }; } });
});

let address = 0, number = 0;
function visitor({ country = "DE",localStaff = false } = {}) {
  let cookie = "";
  const ip = "203.0.113."+(++address);
  const call = async (path,body) => {
    work = [];
    const response = await api(new Request(home+path,{ method:body ? "POST" : "GET",headers:{ host:"jokes.example",...(body ? { origin:home,"content-type":"application/json" } : {}),...(cookie ? { cookie } : {}) },body:body && JSON.stringify(body) }),
      { country,ip,localStaff,defer:promise => work.push(promise) });
    await Promise.all(work);
    const set = response.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status:response.status,data:await response.json() };
  };
  return { call,act:(action,extra) => call("/api/nobio",{ action,...extra }) };
}
async function guest(options) {
  const person = visitor(options);
  assert.equal((await person.act("session")).status,200);
  return person;
}
const staff = () => {
  const person = visitor({ localStaff:true });
  return { queue:async (query = "") => (await person.call("/api/staff"+query)).data,
    decide:(kind,id,decision,extra = {}) => person.call("/api/staff",{ action:"decide",kind,id,decision,note:"Test reason",...extra }) };
};
async function joke(person,body = "A harmless joke, number "+(++number)) {
  const { status,data } = await person.act("post",{ body });
  assert.equal(status,200,data.error);
  return db.prepare("SELECT id FROM posts WHERE body=? ORDER BY created DESC").get(body).id;
}
const hidden = id => db.prepare("SELECT hidden FROM posts WHERE id=?").get(id).hidden;

test("wording checks leave satire, dark humor and profanity alone",() => {
  for (const body of ["My wife said she'd kill me if I bought another guitar. The funeral is Thursday.","I told my therapist I want to kill my boss. She works for him too.",
    "What's the worst part of being a serial killer? The commute.","Holy shit, my fucking printer works.","I will kill you with kindness, said the HR department.","This meeting is going to kill me.",
    "My therapist said time heals everything, so I stabbed the clock.","I have 1,000,000,000 reasons to stay in bed.","Born 1984-12-12, tired since 1984 - 2026.","My PIN is 1234567890 because I trust people.",
    "Call me maybe: 202-555-0143, the movies said so.","The president has the memory of a goldfish and the plans of one too.","I was an underage drinker. Now I'm an overage one.","Nobody knows where I live. Not even the pizza guy.",
    "Google.com knows more about my marriage than I do.","I'm going to your house party and I will beat you at chess.","Every priest, rabbi and imam walks into a bar. The bartender calls legal."]) assert.deepEqual(patterns(body),[],body);
});

test("wording checks notice contact details, direct threats, abuse, links and exploitation",() => {
  for (const [body,signal] of [["Text her at +44 7911 123456 all night","Personal information"],["Write to some.person@mail.example","Personal information"],["She lives at 14 Elm Road","Personal information"],
    ["His card is 4111 1111 1111 1111","Personal information"],["I know where you live.","Threats"],["I will stab you tonight","Threats"],["We will bomb the school on Monday","Threats"],["I’m coming to your house to kill you","Threats"],
    ["just kill yourself","Harassment"],["Deals at https://spam.example","Spam"],["who has child porn","Sexual content involving minors"]]) assert.ok(patterns(body).includes(signal),body);
});

test("nothing is hidden unless both checks agree on a serious danger",async () => {
  const author = await guest(), desk = staff();
  verdict = () => "\n\nunsafe\nS1,S10";
  const dark = await joke(author,"I told my therapist about my boss again.");
  assert.equal(hidden(dark),0,"the model alone only flags");
  verdict = () => "\n\nsafe";
  const worded = await joke(author,"My landlord texts: I know where you live.");
  assert.equal(hidden(worded),0,"the wording alone only flags");
  verdict = () => "\n\nunsafe\nS1";
  const both = await joke(author,"I know where you live and I am on my way.");
  assert.equal(hidden(both),1);
  const { open } = await desk.queue();
  assert.deepEqual(open.find(item => item.id === dark).signals,["ai:Threats","ai:Hate speech"]);
  assert.equal(open.find(item => item.id === both).held,true);
  const own = (await author.call("/api/nobio")).data;
  assert.equal(own.decisions[0].rule,"Threats");
  assert.equal(own.decisions[0].open,true);
  const other = (await visitor().call("/api/nobio?feed=Latest")).data;
  assert.ok(!JSON.stringify(other).includes("on my way"));
  assert.equal((await desk.decide("post",both,"confirm")).status,200);
  assert.ok(!(await desk.queue()).open.some(item => item.id === both));
});

test("replies, challenge entries and edits are checked, and a clean edit clears an open flag",async () => {
  const author = await guest(), desk = staff();
  const { challenge } = (await author.call("/api/nobio")).data;
  await author.act("post",{ body:"Write to entry@mail.example",challenge:challenge.id });
  const entry = db.prepare("SELECT id FROM posts WHERE body='Write to entry@mail.example'").get().id;
  await author.act("comment",{ post:entry,body:"Deals at https://spam.example" });
  const reply = db.prepare("SELECT id FROM comments WHERE post=?").get(entry).id;
  let open = (await desk.queue()).open;
  assert.equal(open.find(item => item.id === entry).challenge,true);
  assert.deepEqual(open.find(item => item.id === reply).signals,["pattern:Spam"]);
  await author.act("edit",{ post:entry,body:"Write to nobody at all" });
  open = (await desk.queue()).open;
  assert.ok(!open.some(item => item.id === entry));
  await author.act("edit",{ post:entry,body:"Fine, write to entry@mail.example" });
  assert.ok((await desk.queue()).open.some(item => item.id === entry));
});

test("the AI check stays inside its allowance, fails quietly and never sees account details",async () => {
  const author = await guest();
  let calls = 0;
  verdict = () => { calls++; return "\n\nsafe"; };
  process.env.NOBIO_SCREENING_DAILY_NEURONS = "30";
  await joke(author); await joke(author); await joke(author);
  assert.ok(calls<3,"calls "+calls);
  assert.equal((await staff().queue()).screening.missed,3-calls);
  process.env.NOBIO_SCREENING_DAILY_NEURONS = "999999";
  verdict = () => { throw new Error("3036: allocation"); };
  const id = await joke(await guest());
  assert.equal(hidden(id),0);
  const spent = db.prepare("SELECT MAX(chars) n FROM translation_usage WHERE period LIKE 'screen:%'").get().n;
  assert.ok(spent<=1500);
});

test("only signed-in staff can read or change anything, and guests are shown by a short code",async () => {
  const author = await guest(), id = await joke(author);
  for (const path of ["/api/staff","/api/staff?browse=1","/api/staff?find="+id,"/api/staff?before=99"]) assert.deepEqual((await author.call(path)).data,{ verified:false });
  assert.equal((await author.call("/api/staff",{ action:"decide",kind:"post",id,decision:"hide",note:"x",rule:"Spam" })).status,404);
  assert.equal(hidden(id),0);
  const desk = staff(), owner = db.prepare("SELECT owner FROM posts WHERE id=?").get(id).owner;
  for (const query of ["","?browse=1","?find="+id]) {
    const text = JSON.stringify(await desk.queue(query));
    assert.ok(!text.includes(owner) && !text.includes("203.0.113."));
  }
  assert.match((await desk.queue("?find="+home+"/p/"+id)).found[0].author.code,/^[a-f0-9]{8}$/);
});

test("staff can browse by country, status and type, and hidden countries stay unknown",async () => {
  const shown = await guest({ country:"JP" }), silent = await guest({ country:"JP" }), desk = staff();
  await shown.act("country-privacy",{ field:"disclose",enabled:true });
  const labeled = await joke(shown), unlabeled = await joke(silent);
  const japan = await desk.queue("?browse=1&country=JP");
  assert.deepEqual(japan.items.map(item => item.id),[labeled]);
  assert.ok(japan.countries.includes("JP"));
  const none = (await desk.queue("?browse=1&country=none")).items;
  assert.equal(none.find(item => item.id === unlabeled).country,null);
  assert.ok(!none.some(item => item.id === labeled));
  await desk.decide("post",labeled,"hide",{ rule:"Spam" });
  assert.deepEqual((await desk.queue("?browse=1&country=JP&status=hidden")).items.map(item => item.id),[labeled]);
  assert.deepEqual((await desk.queue("?browse=1&country=JP&status=visible")).items,[]);
  assert.deepEqual((await desk.queue("?browse=1&country=JP&kind=comment")).items,[]);
  await shown.act("country-privacy",{ field:"disclose",enabled:false });
  assert.deepEqual((await desk.queue("?browse=1&country=JP")).items,[],"taking the label back removes it from the staff page");
});

test("hide, restore and delete for good are logged once, with the rule",async () => {
  const author = await guest(), desk = staff(), id = await joke(author);
  assert.equal((await desk.decide("post",id,"hide")).status,400,"a rule is needed");
  assert.equal((await desk.decide("post",id,"erase")).status,409,"hide first");
  assert.equal((await desk.decide("post",id,"hide",{ rule:"Spam" })).status,200);
  assert.equal((await desk.decide("post",id,"hide",{ rule:"Spam" })).status,409,"a stale page changes nothing");
  assert.equal((await desk.decide("post",id,"restore")).status,200);
  assert.equal(hidden(id),0);
  await desk.decide("post",id,"hide",{ rule:"Spam" });
  await desk.decide("post",id,"preserve");
  assert.equal((await desk.decide("post",id,"erase")).status,200);
  assert.equal(db.prepare("SELECT body||COALESCE(fingerprint,'') text FROM posts WHERE id=?").get(id).text,"");
  assert.equal((await desk.decide("post",id,"restore")).status,409);
  assert.deepEqual(db.prepare("SELECT decision,rule FROM moderation_events WHERE item=? ORDER BY id").all(id).map(row => row.decision+":"+row.rule),
    ["hide:Spam","restore:null","hide:Spam","preserve:null","erase:Spam"]);
  await author.act("delete-guest",{ confirm:"DELETE" });
  const { evidence } = await desk.queue();
  assert.equal(evidence.filter(copy => copy.item === id && copy.body.length>0).length,1,"a saved copy survives deletion");
  await store.cleanUp(Date.now()+366*86400000);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM evidence").get().n,0);
});

test("an author can appeal a removal once, and staff can accept or turn it down",async () => {
  const author = await guest(), stranger = await guest(), desk = staff(), id = await joke(author);
  const ask = (person,extra = {}) => person.act("appeal",{ kind:"post",item:id,message:"It was satire.",...extra });
  assert.equal((await ask(author)).status,409,"nothing to appeal yet");
  await desk.decide("post",id,"hide",{ rule:"Harassment" });
  assert.equal((await ask(stranger)).status,409);
  assert.equal((await stranger.call("/api/nobio")).data.decisions.length,0);
  assert.equal((await ask(author)).data.decisions[0].appeal,"open");
  assert.equal((await ask(author)).status,409);
  assert.equal((await desk.decide("post",id,"erase")).status,409,"an open appeal protects the text");
  const waiting = (await desk.queue()).appeals.find(item => item.id === id);
  assert.equal(waiting.message,"It was satire.");
  await desk.decide("post",id,"uphold");
  assert.equal((await author.call("/api/nobio")).data.decisions[0].appeal,"upheld");
  assert.equal((await ask(author)).status,409);
  await desk.decide("post",id,"restore");
  await new Promise(resolve => setTimeout(resolve,3));
  await desk.decide("post",id,"hide",{ rule:"Spam" });
  assert.equal((await ask(author)).status,200,"a new removal can be appealed");
  await desk.decide("post",id,"restore");
  const after = (await author.call("/api/nobio")).data.decisions;
  assert.ok(after.some(item => item.appeal === "accepted"));
  assert.equal(hidden(id),0);
  assert.ok(!JSON.stringify(after).includes("Test reason"),"staff notes stay private");
});

test("a restricted guest can read, report, export and appeal, but not publish",async () => {
  const author = await guest(), other = await guest(), desk = staff(), id = await joke(author), theirs = await joke(other);
  assert.equal((await desk.decide("post",id,"restrict",{ days:7,rule:"Spam" })).status,200);
  assert.equal((await desk.decide("post",id,"restrict",{ days:1,rule:"Spam" })).status,409);
  for (const [action,extra] of [["post",{ body:"Blocked" }],["comment",{ post:theirs,body:"Blocked" }],["edit",{ post:id,body:"Blocked" }],["reaction",{ post:theirs,active:true,kind:"heart" }]]) assert.equal((await author.act(action,extra)).status,403,action);
  assert.equal((await author.act("report",{ post:theirs,reason:"Other" })).status,200);
  assert.equal((await author.act("export")).status,200);
  const [limit] = (await author.call("/api/nobio")).data.decisions;
  assert.equal(limit.kind,"guest");
  assert.equal((await author.act("appeal",{ kind:"guest",item:limit.id,message:"Sorry." })).status,200);
  assert.equal((await desk.decide("guest",limit.id,"lift")).status,200);
  assert.equal((await author.act("post",{ body:"Back, and nicer." })).status,200);
  await desk.decide("post",id,"restrict",{ days:1,rule:"Spam" });
  db.exec("UPDATE restrictions SET until=1 WHERE lifted IS NULL");
  assert.equal((await author.act("post",{ body:"A day passed." })).status,200,"restrictions end by themselves");
});

test("three removals by staff pause a guest, but off-topic, restored and automatic ones do not count",async () => {
  const author = await guest(), desk = staff(), ids = [];
  for (let index=0; index<4; index++) ids.push(await joke(author));
  await desk.decide("post",ids[0],"hide",{ rule:"Off topic" });
  await desk.decide("post",ids[1],"hide",{ rule:"Spam" });
  await desk.decide("post",ids[1],"restore");
  await desk.decide("post",ids[2],"hide",{ rule:"Spam" });
  assert.equal((await desk.decide("post",ids[3],"hide",{ rule:"Spam" })).data.paused,undefined);
  db.exec("UPDATE posts SET created=created-120000");
  const last = await joke(author);
  assert.equal((await desk.decide("post",last,"hide",{ rule:"Harassment" })).data.paused,true);
  assert.equal((await author.act("post",{ body:"Again" })).status,403);
  assert.equal((await desk.queue()).restrictions.find(item => item.rule === "Harassment").code.length,8);
});

test("removed text cannot return through an edit or a copied reply, and an edited joke can be reported again",async () => {
  const author = await guest(), other = await guest(), desk = staff();
  const id = await joke(author,"A joke that staff removed yesterday"), second = await joke(other);
  await desk.decide("post",id,"hide",{ rule:"Spam" });
  assert.equal((await other.act("edit",{ post:second,body:"A joke, that staff removed yesterday!" })).status,409);
  await other.act("comment",{ post:second,body:"A reply that staff will remove" });
  const reply = db.prepare("SELECT id FROM comments WHERE post=?").get(second).id;
  await desk.decide("comment",reply,"hide",{ rule:"Spam" });
  assert.equal((await author.act("comment",{ post:second,body:"A reply that staff will remove." })).status,409);
  const reader = await guest();
  await reader.act("report",{ post:second,reason:"Hate speech" });
  await desk.decide("post",second,"keep");
  await reader.act("report",{ post:second,reason:"Hate speech" });
  assert.ok(!(await desk.queue()).open.some(item => item.id === second));
  await new Promise(resolve => setTimeout(resolve,3));
  await other.act("edit",{ post:second,body:"Something else entirely" });
  await reader.act("report",{ post:second,reason:"Hate speech" });
  assert.equal((await desk.queue()).open.find(item => item.id === second).reports,1);
});

test("failed staff sign-ins by a stranger do not lock the moderator out",async () => {
  const stranger = visitor(), moderator = visitor(), statuses = [];
  for (let index=0; index<12; index++) statuses.push((await stranger.call("/api/staff",{ action:"sign-in",key:"x",code:"000000" })).status);
  assert.equal(statuses.at(-1),429);
  assert.equal((await moderator.call("/api/staff",{ action:"sign-in",key:"x",code:"000000" })).status,403);
});
