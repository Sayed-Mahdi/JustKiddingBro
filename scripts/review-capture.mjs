import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const directory = await mkdtemp(join(tmpdir(), "nobio-qa-"));
const output = resolve(process.argv[2] ?? "/tmp/nobio-review");
const origin = "http://127.0.0.1:3102";
await mkdir(output,{recursive:true});
let server;
let browser;
async function start() {
  server = spawn(process.execPath,["node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port","3102"],{
    detached:true,stdio:"inherit",
    env:{...process.env,NOBIO_LOCAL_MODE:"1",NOBIO_LOCAL_DB:join(directory,"fixture.sqlite"),NOBIO_PUBLIC_URL:origin,NOBIO_TRANSLATION_URL:"",NOBIO_TRANSLATION_API_KEY:""},
  });
  for (let attempt=0;attempt<80;attempt++) {
    if (server.exitCode !== null) throw new Error("Fixture server exited");
    try { if ((await fetch(origin+"/api/nobio")).ok) return; } catch {}
    await delay(250);
  }
  throw new Error("Fixture server did not become ready");
}
async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server,"exit");
  process.kill(-server.pid,"SIGTERM");
  await exited;
}
async function act(context, data) {
  const response=await context.request.post(origin+"/api/nobio",{headers:{origin},data});
  assert.ok(response.ok(),JSON.stringify({ action:data.action,status:response.status(),message:await response.text() }));
  return response.json();
}
async function capture(page,theme,name) {
  await page.evaluate(view=>{
    const target=document.querySelector("dialog[open]") ?? document.querySelector("main");
    if (!target) return;
    target.querySelector("[data-fixture-label]")?.remove();
    const banner=document.createElement("strong");
    banner.dataset.fixtureLabel="";
    banner.textContent="ISOLATED TEST FIXTURES · NOT LIVE ACTIVITY";
    banner.style.cssText="display:block; padding:8px 10px; margin-bottom:12px; color:#171717; background:#ffdf59; border:1px solid #171717; font:700 12px system-ui";
    if (view==="feed") banner.style.cssText+=";position:fixed;z-index:30;top:8px;right:8px;margin:0";
    target.prepend(banner);
  },name);
  await page.evaluate(()=>document.fonts.ready);
  await page.screenshot({path:join(output,theme+"-"+name+".png"),fullPage:name!=="feed",animations:"disabled"});
}
try {
  await start();
  browser=await chromium.launch();
  const authors=await Promise.all(Array.from({length:5},()=>browser.newContext()));
  const [owner,reader,nested]=authors;
  for (const context of authors) await act(context,{action:"session"});
  const initial=await (await owner.request.get(origin+"/api/nobio")).json();
  const jokes=[
    ["I made a spreadsheet for my spontaneous decisions. It has tabs.","TR"],
    ["My browser has thirty tabs open. It calls this a support group.","IN"],
    ["My calendar put a meeting on my lunch break. I declined emotionally.","US"],
    ["My vacuum has a map of my apartment. Finally, someone has a plan.","JP"],
    ["I set boundaries with my alarm clock. It did not respect them.",null],
  ];
  let first;
  for (const [i,[body,country]] of jokes.entries()) {
    const state=await act(authors[i],{action:"post",body,country,challenge:i===0 ? initial.challenge.id : null});
    if (i===0) first=state.mine[0];
  }
  for (const context of authors.slice(1)) await act(context,{action:"reaction",kind:"laugh",active:true,post:first});
  await act(reader,{action:"bookmark",active:true,post:first});
  const reply=await act(reader,{action:"comment",post:first,body:"The fourth tab is just a panic attack with gridlines.",country:"IN"});
  await act(nested,{action:"comment",post:first,parent:reply.comments[0].id,body:"At least the panic attack has conditional formatting.",country:"US"});
  await act(reader,{action:"post",body:"I asked for a work-life balance. They offered two calendars."});

  const panel=await reader.newPage();
  await panel.goto(origin);
  await panel.getByRole("button",{name:"My Space"}).click();
  await panel.getByRole("button",{name:"Bookmarks"}).click();
  await panel.getByRole("article").getByText(jokes[0][0],{exact:true}).waitFor();
  for (const restart of [false,true]) {
    if (restart) { await stop(); await start(); }
    await panel.reload();
    const state=await (await reader.request.get(origin+"/api/nobio")).json();
    assert.equal(state.session,true);
    assert.ok(state.mine.length);
    assert.ok(state.saved.includes(first));
    assert.equal(state.myReactions[first],"laugh");
    assert.ok(state.comments.some(item=>item.post===first));
    assert.ok(state.notifications.some(item=>item.post===first));
    await panel.getByRole("button",{name:"My Space"}).click();
    await panel.getByRole("button",{name:"Bookmarks"}).click();
    await panel.getByRole("article").getByText(jokes[0][0],{exact:true}).waitFor();
  }
  console.log("Private posts, reactions, bookmarks, comments and notifications survived refresh and server restart.");

  for (const theme of ["light","dark"]) {
    const page=await reader.newPage();
    await page.setViewportSize({width: theme==="light" ? 1280 : 430,height:960});
    await page.addInitScript(mode=>localStorage.setItem("nobio-theme",mode),theme);
    await page.goto(origin);
    await page.locator("article").first().waitFor();
    await page.locator(".hero").waitFor();
    await capture(page,theme,"homepage");
    await page.locator("#feed-heading").evaluate(element=>element.scrollIntoView({block:"start"}));
    await capture(page,theme,"feed");
    await page.getByRole("button",{name:"The Pulse"}).click();
    await page.locator(".pulse-result").first().waitFor();
    await capture(page,theme,"pulse");
    await page.goto(origin+"/p/"+first);
    await page.getByText("At least the panic attack has conditional formatting.").waitFor();
    await capture(page,theme,"comments");
    await page.getByRole("button",{name:"My Space"}).click();
    await page.getByRole("button",{name:"Bookmarks"}).click();
    await page.getByRole("article").getByText(jokes[0][0],{exact:true}).waitFor();
    await capture(page,theme,"my-space");
    await page.getByRole("button",{name:"World activity"}).click();
    await page.locator("canvas").waitFor();
    await capture(page,theme,"globe");
    await page.close();
  }
  console.log("Captured 12 labeled screenshots in "+output);
} finally {
  await browser?.close();
  await stop();
  await rm(directory,{recursive:true,force:true});
}
