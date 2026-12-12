import test, { before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = "https://jokes.example";
const taken = /belongs to another guest/;
let api, store, db, mail, claims, tokenRequests;
before(async () => {
  Object.assign(process.env,{ NODE_ENV:"production",NOBIO_LOCAL_MODE:"1",NOBIO_PUBLIC_URL:home,APP_SECRET:"s".repeat(40),NOBIO_PAGE_CACHE:"on",TURNSTILE_SITE_KEY:"",TURNSTILE_SECRET_KEY:"",
    NOBIO_RECOVERY_MAIL_KEY:"fixture-mail-key",NOBIO_RECOVERY_MAIL_FROM:"Fixture <fixture@example.test>",GOOGLE_CLIENT_ID:"fixture-client",GOOGLE_CLIENT_SECRET:"fixture-secret" });
  registerHooks({ resolve:(name,context,next) => next(/\/(lib|worker)\/[^/]+\.ts$/.test(context.parentURL ?? "") && /^\.\.?\//.test(name) && !/\.(ts|json)$/.test(name) ? name+".ts" : name,context) });
  ({ handleApi:api } = await import("../lib/api.ts"));
  const { setDatabase } = await import("../lib/database.ts");
  const { openDatabase } = await import("../lib/dev-database.ts");
  store = await import("../lib/store.ts");
  const database = openDatabase(join(mkdtempSync(join(tmpdir(),"jkb-accounts-")),"test.sqlite"));
  setDatabase(database);
  db = database.store;
  globalThis.fetch = async (url,options) => {
    if (String(url) === "https://api.resend.com/emails") { mail.push(JSON.parse(options.body)); return Response.json({}); }
    assert.equal(String(url),"https://oauth2.googleapis.com/token");
    const form = new URLSearchParams(options.body);
    tokenRequests.push(form);
    const body = { iss:"https://accounts.google.com",aud:"fixture-client",exp:Date.now()/1000+600,...claims(form) };
    return Response.json({ id_token:["e30",Buffer.from(JSON.stringify(body)).toString("base64url"),"x"].join(".") });
  };
});
beforeEach(() => { db.exec("DELETE FROM quotas"); mail = []; tokenRequests = []; });

let address = 0, number = 0;
function visitor() {
  const cookies = new Map();
  const ip = "198.51.100."+(++address);
  const call = async (path,body) => {
    const response = await api(new Request(home+path,{ method:body ? "POST" : "GET",headers:{ host:"jokes.example",...(body ? { origin:home,"content-type":"application/json" } : {}),cookie:[...cookies].map(pair => pair.join("=")).join("; ") },body:body && JSON.stringify(body) }),
      { country:null,ip,defer:() => {} });
    for (const set of response.headers.getSetCookie()) {
      assert.match(set,/; HttpOnly; SameSite=Strict; Max-Age=\d+; Secure$/);
      const [name,value] = set.split(";")[0].split("=");
      if (value) cookies.set(name,value); else cookies.delete(name);
    }
    return { status:response.status,data:await response.json() };
  };
  const act = (action,extra) => call("/api/nobio",{ action,...extra });
  return { cookies,act,state:async () => (await call("/api/nobio")).data,
    ok:async (action,extra) => { const { status,data } = await act(action,extra); assert.equal(status,200,action+": "+data.error); return data; },
    joke:async () => { const body = "Account joke number "+(++number); await (async () => { const { status,data } = await act("post",{ body }); assert.equal(status,200,data.error); })(); return db.prepare("SELECT id FROM posts WHERE body=?").get(body).id; } };
}
async function guest() { const person = visitor(); await person.ok("session"); return person; }
const emailed = async (person,email,linked) => {
  await person.ok(linked ? "verify-recovery-email" : "request-recovery-email",{ email });
  return new URLSearchParams(new URL(mail.at(-1).text.split("\n\n")[1]).hash.slice(1)).get("token");
};
async function throughGoogle(person,sub) {
  const url = new URL((await person.ok("google-start")).url);
  claims = form => {
    assert.equal(createHash("sha256").update(form.get("code_verifier")).digest("base64url"),url.searchParams.get("code_challenge"));
    return { sub,nonce:url.searchParams.get("nonce") };
  };
  return { url,state:url.searchParams.get("state"),code:"fixture-code" };
}
const owned = async person => (await person.state()).mine.length;

test("a recovery key restores jokes, replies, reactions and bookmarks, once, and ends the old session",async () => {
  const author = await guest(), other = await guest();
  const mine = await author.joke(), theirs = await other.joke();
  await author.ok("comment",{ post:theirs,body:"A reply worth keeping" });
  await author.ok("reaction",{ post:theirs,kind:"dead",active:true });
  await author.ok("bookmark",{ post:theirs,active:true });
  const { code } = await author.ok("issue-recovery");
  const device = visitor();
  for (const bad of ["","x","0".repeat(64),code.slice(1),null,{}]) assert.equal((await device.act("restore-guest",{ code:bad })).status,400);
  await device.ok("restore-guest",{ code:" "+code+"\n" });
  const saved = await device.ok("export");
  assert.deepEqual([saved.posts[0].id,saved.replies.length,saved.reactions[0].kind,saved.bookmarks[0].post],[mine,1,"dead",theirs]);
  assert.equal((await author.state()).session,false);
  assert.equal((await visitor().act("restore-guest",{ code })).status,400);
});

test("replaced, revoked and expired recovery keys stop working, and guessing is limited",async () => {
  const author = await guest();
  const { code:first } = await author.ok("issue-recovery");
  const { code:second } = await author.ok("issue-recovery");
  assert.equal((await visitor().act("restore-guest",{ code:first })).status,400);
  await author.ok("revoke-recovery");
  assert.equal((await visitor().act("restore-guest",{ code:second })).status,400);
  const { code:third } = await author.ok("issue-recovery");
  db.prepare("UPDATE recovery SET expires=1 WHERE code=?").run(createHash("sha256").update(third).digest("hex"));
  assert.equal((await visitor().act("restore-guest",{ code:third })).status,400);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM recovery").all()).includes(third));
  const guesser = visitor();
  for (let tries = 0; tries<10; tries++) assert.equal((await guesser.act("restore-guest",{ code:"1".repeat(64) })).status,400);
  assert.equal((await guesser.act("restore-guest",{ code:"1".repeat(64) })).status,429);
});

test("Google sign-in keeps the same guest, asks only for an account number and opens it elsewhere",async () => {
  const author = await guest();
  await author.joke();
  const trip = await throughGoogle(author,"1001");
  assert.equal(trip.url.origin+trip.url.pathname,"https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(trip.url.searchParams.get("scope"),"openid");
  assert.equal(trip.url.searchParams.get("redirect_uri"),home+"/recover");
  await author.ok("google-finish",trip);
  const state = await author.state();
  assert.deepEqual([state.recovery.google,state.mine.length],[true,1]);
  assert.ok(!JSON.stringify(db.prepare("SELECT subject FROM google_accounts").all()).includes("1001"));
  const device = visitor();
  await device.ok("google-finish",await throughGoogle(device,"1001"));
  assert.equal(await owned(device),1);
  assert.equal((await author.state()).session,true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM google_accounts").get().n,1);
});

test("a Google return is refused without its own browser, twice, late, or with the wrong claims",async () => {
  const attacker = visitor(), victim = await guest();
  const lure = await throughGoogle(attacker,"1002");
  assert.equal((await victim.act("google-finish",lure)).status,400);
  // Even with a cookie of their own from an unfinished attempt.
  await victim.ok("google-start");
  assert.equal((await victim.act("google-finish",lure)).status,400);
  assert.equal((await victim.state()).recovery.google,false);
  assert.equal(tokenRequests.length,0);
  for (const wrong of [{ aud:"someone-else" },{ iss:"https://accounts.example" },{ exp:1 },{ nonce:"other" },{ sub:undefined },{ sub:"x y" }]) {
    const person = visitor(), trip = await throughGoogle(person,"1003"), good = claims;
    claims = form => ({ ...good(form),...wrong });
    assert.equal((await person.act("google-finish",trip)).status,400,JSON.stringify(wrong));
    claims = good;
    assert.equal((await person.act("google-finish",trip)).status,400,"a code is tried once");
  }
  const late = visitor(), trip = await throughGoogle(late,"1004");
  db.exec("UPDATE sign_in_attempts SET expires=1");
  assert.equal((await late.act("google-finish",trip)).status,400);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM google_accounts").get().n,1);
});

test("the same Google account in two new browsers at once makes one account",async () => {
  const pair = [visitor(),visitor()];
  const trips = [];
  for (const person of pair) { const trip = await throughGoogle(person,"1005"); trips.push({ trip,nonce:trip.url.searchParams.get("nonce"),challenge:trip.url.searchParams.get("code_challenge") }); }
  claims = form => ({ sub:"1005",nonce:trips.find(item => item.challenge === createHash("sha256").update(form.get("code_verifier")).digest("base64url")).nonce });
  const before = db.prepare("SELECT COUNT(*) n FROM sessions").get().n;
  await Promise.all(pair.map((person,index) => person.ok("google-finish",trips[index].trip)));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sessions").get().n,before+1);
  await pair[0].joke();
  assert.equal(await owned(pair[1]),1);
});

test("an email link answers the same for every address and opens or creates one account",async () => {
  const author = await guest();
  await author.joke();
  const link = await emailed(author,"Known@Example.test",true);
  assert.equal((await visitor().act("redeem-email",{ token:link })).status,403);
  await author.ok("redeem-email",{ token:link });
  assert.equal((await author.act("redeem-email",{ token:link })).status,400);
  const known = visitor(), unknown = visitor();
  assert.deepEqual(await known.act("request-recovery-email",{ email:"known@example.test" }),await unknown.act("request-recovery-email",{ email:"unknown@example.test" }));
  const open = async person => person.ok("redeem-email",{ token:new URLSearchParams(new URL(mail.at(person === known ? -2 : -1).text.split("\n\n")[1]).hash.slice(1)).get("token") });
  await open(known); await open(unknown);
  assert.equal(await owned(known),1);
  assert.equal(await owned(unknown),0);
  assert.equal((await unknown.state()).recovery.email,true);
  const everything = JSON.stringify(["recovery_email","sign_in_attempts","quotas","sessions"].map(table => db.prepare("SELECT * FROM "+table).all()));
  assert.ok(!/example\.test/i.test(everything));
});

test("opening a stranger's link never ties their address to your guest",async () => {
  const attacker = visitor(), victim = await guest();
  await victim.joke();
  const lure = await emailed(attacker,"attacker@example.test",false);
  for (const bring of [false,true]) assert.equal((await victim.act("redeem-email",{ token:lure,bring })).status,409);
  assert.equal((await victim.state()).recovery.email,false);
  const own = await guest();
  const second = await emailed(own,"attacker@example.test",true);
  assert.equal((await victim.act("redeem-email",{ token:second,bring:true })).status,403);
  assert.equal(await owned(victim),1);
});

test("email links run out and are limited per address",async () => {
  const person = visitor();
  const link = await emailed(person,"limits@example.test",false);
  const newer = await emailed(person,"limits@example.test",false);
  assert.equal((await person.act("redeem-email",{ token:link })).status,400,"a newer link replaces the older");
  assert.equal((await visitor().act("request-recovery-email",{ email:"limits@example.test" })).status,429);
  db.exec("UPDATE sign_in_attempts SET expires=1");
  assert.equal((await person.act("redeem-email",{ token:newer })).status,400);
});

test("moving a guest into an account keeps everything, after agreement, with no self-reactions or doubles",async () => {
  const account = await guest(), local = await guest(), third = await guest();
  await account.ok("google-finish",await throughGoogle(account,"1006"));
  const [old,fresh,shared] = [await account.joke(),await local.joke(),await third.joke()];
  await account.ok("reaction",{ post:shared,kind:"heart",active:true }); await local.ok("reaction",{ post:shared,kind:"dead",active:true });
  await local.ok("reaction",{ post:old,kind:"laugh",active:true }); await account.ok("reaction",{ post:fresh,kind:"laugh",active:true });
  await local.ok("bookmark",{ post:shared,active:true }); await account.ok("bookmark",{ post:shared,active:true }); await local.ok("bookmark",{ post:old,active:true });
  await local.ok("comment",{ post:shared,body:"Said before signing in" });
  const trip = await throughGoogle(local,"1006");
  const asked = await local.act("google-finish",trip);
  assert.equal(asked.status,409); assert.match(asked.data.error,taken);
  assert.equal(await owned(local),1);
  await local.ok("google-finish",{ ...trip,bring:true });
  const saved = await local.ok("export");
  assert.deepEqual(saved.posts.map(post => post.id).sort(),[old,fresh].sort());
  assert.equal(saved.replies.length,1);
  assert.deepEqual(saved.reactions.map(item => [item.post,item.kind]),[[shared,"heart"]]);
  assert.deepEqual(saved.bookmarks.map(item => item.post).sort(),[old,shared].sort());
  assert.deepEqual([old,fresh,shared].map(id => db.prepare("SELECT reactions FROM posts WHERE id=?").get(id).reactions),[0,0,1]);
  assert.equal(await owned(account),2);
  assert.equal((await local.act("google-finish",{ ...trip,bring:true })).status,400);
});

test("a recovery key and an email can also bring this guest along, but two linked accounts never merge",async () => {
  const account = await guest(), local = await guest();
  await account.joke(); await local.joke();
  const { code } = await account.ok("issue-recovery");
  assert.match((await local.act("restore-guest",{ code })).data.error,taken);
  await local.ok("restore-guest",{ code,bring:true });
  assert.equal(await owned(local),2);
  await local.ok("redeem-email",{ token:await emailed(local,"first@example.test",true) });
  const next = await guest();
  await next.joke();
  const link = await emailed(next,"first@example.test",true);
  assert.match((await next.act("redeem-email",{ token:link })).data.error,taken);
  await next.ok("redeem-email",{ token:link,bring:true });
  assert.equal(await owned(next),3);
  const rival = await guest();
  await rival.ok("google-finish",await throughGoogle(rival,"1007"));
  db.exec("DELETE FROM quotas");
  const clash = await emailed(rival,"first@example.test",true);
  assert.match((await rival.act("redeem-email",{ token:clash,bring:true })).data.error,/Sign out first/);
  assert.equal(await owned(next),3);
});

test("a pause on posting follows a guest into the account it joins",async () => {
  const account = await guest(), local = await guest();
  const { code } = await account.ok("issue-recovery");
  const id = await local.joke();
  const { owner } = db.prepare("SELECT owner FROM posts WHERE id=?").get(id);
  db.prepare("INSERT INTO restrictions(id,owner,rule,created,until) VALUES ('fixture-pause',?,'Spam',?,?)").run(owner,Date.now(),Date.now()+86400000);
  await local.ok("restore-guest",{ code,bring:true });
  assert.notEqual((await account.act("post",{ body:"Nice try" })).status,200);
  assert.equal((await local.act("post",{ body:"Nice try again" })).status,403);
});

test("signing out warns first, ends one browser or all, and keeps the member",async () => {
  const author = await guest();
  await author.joke();
  const warned = await author.act("sign-out");
  assert.equal(warned.status,409); assert.match(warned.data.error,/no way back/);
  await author.ok("google-finish",await throughGoogle(author,"1008"));
  const device = visitor();
  await device.ok("google-finish",await throughGoogle(device,"1008"));
  db.exec("DELETE FROM page_cache");
  const { members } = await store.worldActivity();
  await author.ok("sign-out");
  assert.deepEqual([(await author.state()).session,(await device.state()).session],[false,true]);
  await author.ok("google-finish",await throughGoogle(author,"1008"));
  await author.ok("sign-out",{ everywhere:true });
  assert.deepEqual([(await author.state()).session,(await device.state()).session],[false,false]);
  db.exec("DELETE FROM page_cache");
  assert.equal((await store.worldActivity()).members,members);
  await device.ok("google-finish",await throughGoogle(device,"1008"));
  assert.equal(await owned(device),1);
});

test("unlinking and deleting remove every way back in",async () => {
  const author = await guest();
  await author.ok("google-finish",await throughGoogle(author,"1009"));
  await author.ok("unlink-google");
  assert.equal((await author.state()).recovery.google,false);
  await author.ok("google-finish",await throughGoogle(author,"1009"));
  await author.joke();
  const { code } = await author.ok("issue-recovery");
  await author.ok("delete-guest",{ confirm:"DELETE" });
  assert.equal((await visitor().act("restore-guest",{ code })).status,400);
  const again = visitor();
  await again.ok("google-finish",await throughGoogle(again,"1009"));
  assert.equal(await owned(again),0);
});

test("nothing public or private shows a name, address, account number or token",async () => {
  const author = await guest();
  await author.ok("google-finish",await throughGoogle(author,"1010"));
  const id = await author.joke();
  const seen = JSON.stringify([await visitor().state(),await author.state(),await author.ok("export")]);
  const { owner } = db.prepare("SELECT owner FROM posts WHERE id=?").get(id);
  for (const secret of [owner,db.prepare("SELECT subject FROM google_accounts WHERE owner=?").get(owner).subject,"example.test",...author.cookies.values()]) assert.ok(!seen.includes(secret));
});

test("without credentials, sign-in is off and recovery keys still work",async () => {
  const saved = { ...process.env };
  delete process.env.GOOGLE_CLIENT_SECRET; delete process.env.NOBIO_RECOVERY_MAIL_KEY;
  try {
    const person = await guest();
    const { recovery } = await person.state();
    assert.deepEqual([recovery.available,recovery.googleAvailable],[false,false]);
    assert.equal((await person.act("google-start")).status,400);
    assert.equal((await person.act("verify-recovery-email",{ email:"a@example.test" })).status,503);
    await visitor().ok("restore-guest",{ code:(await person.ok("issue-recovery")).code });
  } finally { Object.assign(process.env,saved); }
});
