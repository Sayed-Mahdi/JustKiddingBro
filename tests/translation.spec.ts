import { test,expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";

const entries=[
  ["hi","मेरी घड़ी भी सोमवार को काम नहीं करती।"],
  ["de","Mein Kalender nimmt sich heute frei."],
  ["tr","Çalar saatim bugün izin aldı."],
  ["fr","Mon réveil a posé un jour de congé."],
  ["ja","目覚まし時計は今日は休みです。"],
  ["ar","أخذ منبهي إجازة اليوم."],
  ["es","Mi despertador se tomó el día libre."],
];
const origin="http://127.0.0.1:3100";
const headers={origin,"X-NoBio-Translate":"1"};

test("seven language routes share a durable cache and provider failures stop the loading state",async ({request,page},info)=>{
  await request.get("/api/nobio");
  const database=new DatabaseSync(info.config.metadata.database as string);
  const owner=randomUUID();
  const IDs=entries.map(()=>randomUUID());
  const slowID=randomUUID();
  database.prepare("INSERT INTO sessions VALUES (?,0)").run(owner);
  const insert=database.prepare("INSERT INTO posts (id,owner,created,body,language) VALUES (?,?,?,?,?)");
  try {
    entries.forEach(([language,text],index)=>insert.run(IDs[index],owner,Date.now()+index,"fixture measured "+text,language));
    insert.run(slowID,owner,Date.now()+20,"fixture slow Übersetzung dauert zu lange.","de");
    for (const [index,[source]] of entries.entries()) {
      const path="/api/translate?"+new URLSearchParams({kind:"post",id:IDs[index],source,target:"en"});
      const [first,second]=await Promise.all([request.post(path,{headers}),request.post(path,{headers})]);
      expect(first.ok() && second.ok()).toBe(true);
      expect([first.headers()["x-translation-cache"],second.headers()["x-translation-cache"]].sort()).toEqual(["hit","miss"]);
      expect(await first.json()).toEqual(await second.json());
      const start=performance.now();
      const warm=await request.post(path,{headers});
      const elapsed=performance.now()-start;
      expect(warm.headers()["x-translation-cache"]).toBe("hit");
      const cold=[first,second].find(result=>result.headers()["x-translation-cache"]==="miss");
      console.log(source, cold?.headers()["server-timing"], "warm request",elapsed.toFixed(1)+" ms");
    }
    expect(database.prepare("SELECT count(*) AS total FROM translation_cache WHERE value IS NOT NULL").get()?.total).toBeGreaterThanOrEqual(7);
    await page.addInitScript(()=>{
      localStorage.setItem("nobio-world",JSON.stringify({language:"en",interfaceVersion:1,fallback:true,automatic:false}));
      Object.defineProperty(window,"Translator",{value:undefined});
    });
    await page.goto("/");
    const post=page.locator("article").filter({hasText:"fixture slow"});
    await post.getByRole("button",{name:"Translate to English"}).click();
    await expect(post.getByRole("button",{name:"Retry translation"})).toBeVisible({timeout:8500});
    await expect(post.getByText("Preparing translation…")).toHaveCount(0);
    await expect(post.getByText("fixture slow Übersetzung dauert zu lange.")).toBeVisible();
  } finally {
    database.prepare("DELETE FROM posts WHERE owner=?").run(owner);
    database.prepare("DELETE FROM sessions WHERE id=?").run(owner);
    database.close();
  }
});

test("a downloadable browser model does not start and retry remains available",async ({request,page},info)=>{
  await request.get("/api/nobio");
  const database=new DatabaseSync(info.config.metadata.database as string);
  const owner=randomUUID();
  const id=randomUUID();
  database.prepare("INSERT INTO sessions VALUES (?,0)").run(owner);
  database.prepare("INSERT INTO posts (id,owner,created,body,language) VALUES (?,?,?,?,?)")
    .run(id,owner,Date.now(),"Fixture Browsermodell bleibt unbegrenzt hängen.","de");
  try {
    await page.addInitScript(()=>{
      localStorage.setItem("nobio-world",JSON.stringify({automatic:false,fallback:false}));
      Object.defineProperty(window,"Translator",{value:{
        availability:async ()=>"downloadable",
        create:()=>{ document.body.dataset.unexpectedDownload="true"; return new Promise(()=>{}); },
      }});
    });
    await page.goto("/");
    const post=page.locator("article").filter({hasText:"Fixture Browsermodell"});
    await post.getByRole("button",{name:"Translate to English"}).click();
    await expect(post.getByRole("button",{name:"Retry translation"})).toBeVisible();
    await expect(page.locator("body")).not.toHaveAttribute("data-unexpected-download","true");
  } finally {
    database.prepare("DELETE FROM posts WHERE id=?").run(id);
    database.prepare("DELETE FROM sessions WHERE id=?").run(owner);
    database.close();
  }
});

test("a visible joke uses an installed model automatically and can return to the original",async ({page,request},info)=>{
  await request.get("/api/nobio");
  const database=new DatabaseSync(info.config.metadata.database as string);
  const owner=randomUUID();
  const id=randomUUID();
  const original="Dieses automatische Übersetzungsbeispiel ist isoliert.";
  database.prepare("INSERT INTO sessions VALUES (?,0)").run(owner);
  database.prepare("INSERT INTO posts (id,owner,created,body,language) VALUES (?,?,?,?,?)").run(id,owner,Date.now(),original,"de");
  try {
    await page.addInitScript(()=>{
      localStorage.setItem("nobio-world",JSON.stringify({fallback:false}));
      Object.defineProperty(window,"Translator",{value:{
        availability:async ()=>"available",
        create:async ()=>({translate:async ()=>"Isolated automatic translation fixture.",destroy() {}}),
      }});
    });
    await page.goto("/p/"+id);
    await expect(page.getByText("Isolated automatic translation fixture.")).toBeVisible();
    await page.getByRole("button",{name:"View original"}).click();
    await expect(page.getByText(original,{exact:true})).toBeVisible();
  } finally {
    database.prepare("DELETE FROM posts WHERE id=?").run(id);
    database.prepare("DELETE FROM sessions WHERE id=?").run(owner);
    database.close();
  }
});

test("server translation appears automatically on the feed and Pulse using the same cached text",async ({page,request},info)=>{
  await request.get("/api/nobio");
  const database=new DatabaseSync(info.config.metadata.database as string);
  const owner=randomUUID();
  const readers=Array.from({length:12},()=>randomUUID());
  const id=randomUUID();
  const original="Dieses Beispiel erscheint automatisch auf Deutsch im Original.";
  const now=Date.now();
  const session=database.prepare("INSERT INTO sessions VALUES (?,0)");
  for (const account of [owner,...readers]) session.run(account);
  database.prepare("INSERT INTO posts (id,owner,created,body,language) VALUES (?,?,?,?,?)").run(id,owner,now,original,"de");
  const reaction=database.prepare("INSERT INTO likes(post,owner,first,active,kind) VALUES (?,?,?,1,'laugh')");
  for (const reader of readers) reaction.run(id,reader,now);
  try {
    await page.addInitScript(()=>Object.defineProperty(window,"Translator",{value:undefined}));
    await page.goto("/p/"+id);
    const card=page.locator("article");
    await expect(card.getByText("Translated from German")).toBeVisible();
    const translated=await card.locator(".post-body").textContent();
    await expect(page.locator(".ranking a").filter({hasText:translated!})).toHaveCount(1);
    await card.getByRole("button",{name:"View original"}).click();
    await expect(card.getByText(original,{exact:true})).toBeVisible();
    const cached=await request.post("/api/translate?"+new URLSearchParams({kind:"post",id,source:"de",target:"en"}),{headers});
    expect(cached.headers()["x-translation-cache"]).toBe("hit");
    expect((await cached.json()).value).toBe(translated);
  } finally {
    database.prepare("DELETE FROM likes WHERE post=?").run(id);
    database.prepare("DELETE FROM posts WHERE id=?").run(id);
    const removeSession=database.prepare("DELETE FROM sessions WHERE id=?");
    for (const account of [owner,...readers]) removeSession.run(account);
    database.close();
  }
});
