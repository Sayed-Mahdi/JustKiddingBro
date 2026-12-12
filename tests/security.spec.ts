import { expect, test } from "@playwright/test";
import { countries, countryName } from "../lib/world";

const origin = "http://127.0.0.1:3100";
const headers = { origin };

test("separate guests cannot see or modify each other's private activity", async ({ playwright }) => {
  const author = await playwright.request.newContext({ baseURL: origin });
  const stranger = await playwright.request.newContext({ baseURL: origin });
  try {
    for (const context of [author,stranger]) {
      expect((await context.post("/api/nobio",{headers,data:{action:"session"}})).ok()).toBe(true);
    }
    const created = await author.post("/api/nobio",{headers,data:{action:"post",body:"Isolated authorization fixture."}});
    expect(created.ok()).toBe(true);
    const { mine:[id] } = await created.json();
    expect((await stranger.post("/api/nobio",{headers,data:{action:"bookmark",post:id,active:true}})).ok()).toBe(true);
    const authorRead = await (await author.get("/api/nobio")).json();
    const publicRead = await stranger.get("/api/nobio");
    expect(publicRead.headers()["cache-control"]).toContain("no-store");
    const strangerRead = await publicRead.json();
    expect(authorRead.saved).not.toContain(id);
    expect(strangerRead.saved).toContain(id);
    expect(strangerRead.mine).not.toContain(id);
    const post = strangerRead.posts.find((item: {id:string})=>item.id===id);
    expect(post).toMatchObject({country:null});
    expect(post).not.toHaveProperty("owner");
    for (const action of ["edit","delete","remove-country"]) {
      expect((await stranger.post("/api/nobio",{headers,data:{action,post:id,body:"Cross-account mutation attempt"}})).status()).toBe(404);
    }
    const exported = await (await stranger.post("/api/nobio",{headers,data:{action:"export"}})).json();
    expect(exported.posts).toEqual([]);
    const issued = await author.post("/api/nobio",{headers,data:{action:"issue-recovery"}});
    expect(issued.headers()["cache-control"]).toContain("no-store");
    const { code } = await issued.json();
    expect(JSON.stringify(strangerRead)).not.toContain(code);
    const recovered = await playwright.request.newContext({baseURL:origin});
    try {
      expect((await recovered.post("/api/nobio",{headers,data:{action:"restore-guest",code}})).ok()).toBe(true);
      expect((await (await recovered.get("/api/nobio")).json()).mine).toContain(id);
      expect((await (await author.get("/api/nobio")).json()).session).toBe(false);
      expect((await author.post("/api/nobio",{headers,data:{action:"restore-guest",code}})).status()).toBe(400);
      expect((await recovered.post("/api/nobio",{headers,data:{action:"delete",post:id}})).ok()).toBe(true);
      expect((await (await stranger.post("/api/translate",{
        headers:{origin,"x-nobio-translate":"1"},data:{target:"fr",items:[{kind:"post",id}]},
      })).json()).items).toEqual([{kind:"post",id,state:"missing"}]);
      expect(await (await stranger.get("/p/"+id)).text()).not.toContain("Isolated authorization fixture.");
    } finally { await recovered.dispose(); }
  } finally { await author.dispose(); await stranger.dispose(); }
});

test("the development store refuses other hosts and presence needs a session", async ({ request }) => {
  if (process.env.NOBIO_TEST_TARGET !== "worker") {
    for (const path of ["/api/nobio","/api/world"]) expect((await request.get(path,{headers:{ host:"example.test" }})).status()).toBe(503);
  }
  expect((await request.post("/api/world",{headers:{origin,"x-nobio-presence":"1"}})).status()).toBe(401);
  expect((await request.post("/api/nobio",{headers,data:{action:"session"}})).ok()).toBe(true);
  expect((await request.post("/api/world",{headers:{origin}})).status()).toBe(403);
  expect((await request.post("/api/world",{headers:{origin,"x-nobio-presence":"1"}})).status()).toBe(200);
});

test("visitors cannot supply their own country and every ISO flag exists", async ({ request }) => {
  const secret="a".repeat(64);
  expect(countryName("DE","es")).toBe("Alemania");
  expect(countries).toHaveLength(249);
  const { access }=await import("node:fs/promises");
  await Promise.all(countries.map(({code})=>access("public/flags/"+code.toLowerCase()+".svg")));
  const forged={origin,"x-vercel-ip-country":"DE","cf-ipcountry":"DE","x-nobio-geo-origin":secret};
  expect((await request.post("/api/nobio",{headers:forged,data:{action:"session"}})).ok()).toBe(true);
  expect((await request.post("/api/nobio",{headers:forged,data:{action:"post",body:"Spoofed",country:"DE"}})).status()).toBe(400);
  const valid=await request.post("/api/nobio",{headers:forged,data:{action:"post",body:"Isolated header fallback fixture.",language:"hi"}});
  const state=await valid.json();
  expect(state.posts.find((post:{id:string})=>post.id===state.mine[0])).toMatchObject({country:null,language:"hi"});
  expect((await request.post("/api/world?country=DE",{headers:{...forged,"x-nobio-presence":"1"}})).status()).toBe(400);
  await request.post("/api/nobio",{headers,data:{action:"delete-guest",confirm:"DELETE"}});
});
