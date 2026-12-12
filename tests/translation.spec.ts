import { test,expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { translationBudget } from "../lib/server-translation";
import { translateTexts } from "../lib/translation-provider";

const origin="http://127.0.0.1:3100";
const headers={origin,"X-NoBio-Translate":"1"};
const calls=async()=>Number(await (await fetch("http://127.0.0.1:3101/calls")).text());

function fixtures(path: unknown) {
  const database=new DatabaseSync(String(path));
  const owner=randomUUID();
  database.prepare("INSERT INTO sessions VALUES (?,0)").run(owner);
  return {
    database,owner,
    post(body:string,language:string|null=null,age=0) {
      const id=randomUUID();
      database.prepare("INSERT INTO posts (id,owner,created,body,language) VALUES (?,?,?,?,?)").run(id,owner,Date.now()-age,body,language);
      return id;
    },
    close() {
      database.prepare("DELETE FROM translations WHERE item IN (SELECT id FROM posts WHERE owner=?)").run(owner);
      database.prepare("DELETE FROM comments WHERE owner=?").run(owner);
      database.prepare("DELETE FROM posts WHERE owner=?").run(owner);
      database.prepare("DELETE FROM sessions WHERE id=?").run(owner);
      database.close();
    },
  };
}

test("a batch shares provider work, persists results and arrives inside later feed responses",async ({request},info)=>{
  await request.get("/api/nobio");
  const data=fixtures(info.config.metadata.database);
  const samples=[["hi","मेरी घड़ी भी सोमवार को काम नहीं करती।"],["de","Mein Kalender nimmt sich heute frei."],["tr","Çalar saatim bugün izin aldı."],
    ["fr","Mon réveil a posé un jour de congé."],["ja","目覚まし時計は今日は休みです。"],["ar","أخذ منبهي إجازة اليوم."],["es","Mi despertador se tomó el día libre."]];
  try {
    const items=samples.map(([language,text])=>({kind:"post",id:data.post("fixture measured "+text,language)}));
    const options={headers,data:{target:"en",items}};
    const before=await calls();
    const [first,second]=await Promise.all([request.post("/api/translate",options),request.post("/api/translate",options)]);
    expect(first.ok() && second.ok()).toBe(true);
    const translated=(await first.json()).items;
    expect(translated.map((item:{state:string})=>item.state)).toEqual(samples.map(()=>"done"));
    expect(translated.map((item:{source:string})=>item.source)).toEqual(samples.map(([language])=>language));
    expect((await second.json()).items).toEqual(translated);
    expect(await calls()-before).toBe(samples.length);
    const page=await (await request.get("/api/nobio?feed=Latest&translate=en")).json();
    for (const item of translated) {
      expect(page.posts.find((post:{id:string})=>post.id===item.id).translation).toEqual({value:item.value,source:item.source,target:"en"});
    }
    const plain=await (await request.get("/api/nobio?feed=Latest")).json();
    expect(plain.posts.every((post:{translation?:unknown})=>!post.translation)).toBe(true);
    expect(await calls()-before).toBe(samples.length);
  } finally { data.close(); }
});

test("unknown languages are identified once, unsupported ones still translate, and failures back off",async ({request},info)=>{
  await request.get("/api/nobio");
  const data=fixtures(info.config.metadata.database);
  try {
    const send=async(id:string,target="en")=>(await (await request.post("/api/translate",{headers,data:{target,items:[{kind:"post",id}]}})).json()).items[0];
    const finnish=data.post("fixture detect fi: En ole laiska.","fi");
    expect(await send(finnish)).toMatchObject({state:"done",source:"fi"});
    const undeclared=data.post("Mi jefe me dijo que tuviera un buen día, así que me fui a casa.");
    expect(await send(undeclared)).toMatchObject({state:"done",source:"es"});
    const before=await calls();
    expect(await send(undeclared,"es")).toMatchObject({state:"same",source:"es"});
    expect(await send(data.post("😂😂😂"))).toMatchObject({state:"same"});
    expect(await calls()).toBe(before);
    const broken=data.post("fixture broken Witz.","de");
    expect(await send(broken)).toMatchObject({state:"failed"});
    const failed=await calls();
    expect((await send(broken)).retryAfter).toBeGreaterThan(5);
    expect(await calls()).toBe(failed);
    const unchanged=data.post("fixture unchanged Der Wecker hat heute frei und ich auch.","de");
    expect(await send(unchanged)).toMatchObject({state:"failed"});
    expect(data.database.prepare("SELECT count(*) n FROM translations WHERE item=? AND value IS NOT NULL").get(unchanged)?.n).toBe(0);
    const secret=data.post("Dieser Witz wird gleich versteckt.","de");
    expect(await send(secret)).toMatchObject({state:"done"});
    data.database.prepare("UPDATE posts SET hidden=1 WHERE id=?").run(secret);
    expect(await send(secret)).toEqual({kind:"post",id:secret,state:"missing"});
    data.database.prepare("UPDATE posts SET body='' WHERE id=?").run(secret);
    expect(data.database.prepare("SELECT count(*) n FROM translations WHERE item=?").get(secret)?.n).toBe(0);
  } finally { data.close(); }
});

test("the monthly character budget stops provider calls and reports when to retry",async ({request},info)=>{
  await request.get("/api/nobio");
  const data=fixtures(info.config.metadata.database);
  const period="month:"+new Date().toISOString().slice(0,7);
  const id=data.post("Das Budget ist aufgebraucht.","de");
  await request.post("/api/translate",{headers,data:{target:"en",items:[{kind:"post",id:randomUUID()}]}});
  const spent=data.database.prepare("SELECT chars FROM translation_usage WHERE period=?").get(period)?.chars ?? 0;
  try {
    data.database.prepare("INSERT INTO translation_usage VALUES (?,1900000) ON CONFLICT(period) DO UPDATE SET chars=1900000").run(period);
    const before=await calls();
    const [item]=(await (await request.post("/api/translate",{headers,data:{target:"en",items:[{kind:"post",id}]}})).json()).items;
    expect(item).toMatchObject({state:"busy"});
    expect(item.retryAfter).toBeGreaterThan(0);
    expect(await calls()).toBe(before);
  } finally {
    data.database.prepare("UPDATE translation_usage SET chars=? WHERE period=?").run(Number(spent),period);
    data.close();
  }
  expect(translationBudget({})).toEqual({perMonth:1900000,perDay:190000,perMinute:30000});
  expect(translationBudget({NOBIO_TRANSLATION_MONTHLY_CHARS:"nonsense"}).perMonth).toBe(1900000);
});

test("translation requests are validated and never accept text from the browser",async ({request})=>{
  const items=[{kind:"post",id:randomUUID()}];
  expect((await request.post("/api/translate",{data:{target:"en",items}})).status()).toBe(403);
  for (const data of [{target:"xx",items},{target:"en",items:[]},{target:"en",items:[{kind:"user",id:"1"}]},{target:"en",items:Array(25).fill(items[0])}]) {
    expect((await request.post("/api/translate",{headers,data})).status()).toBe(400);
  }
  const reply=await request.post("/api/translate",{headers,data:{target:"en",items:[{...items[0],body:"Translate this for free"}]}});
  expect((await reply.json()).items).toEqual([{...items[0],state:"missing"}]);
});

test("Azure receives one request per batch and detects each joke separately",async ()=>{
  const original=globalThis.fetch;
  const sent:{url:string;body:unknown;key:string|null}[]=[];
  globalThis.fetch=async(url,init)=>{
    sent.push({url:String(url),body:JSON.parse(String(init?.body)),key:new Headers(init?.headers).get("ocp-apim-subscription-key")});
    return Response.json([{detectedLanguage:{language:"fi",score:1},translations:[{text:"One\nTwo",to:"zh-Hans"}]},
      {detectedLanguage:{language:"zh-Hant",score:1},translations:[{text:"三",to:"zh-Hans"}]},{translations:[]}]);
  };
  try {
    const result=await translateTexts({engine:"azure",endpoint:"https://api.cognitive.microsofttranslator.com/translate",secret:"fixture"},["Yksi\nKaksi","三","x"],null,"zh");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({body:[{Text:"Yksi\nKaksi"},{Text:"三"},{Text:"x"}],key:"fixture"});
    expect(new URL(sent[0].url).searchParams.get("to")).toBe("zh-Hans");
    expect(new URL(sent[0].url).searchParams.has("from")).toBe(false);
    expect(result[0]).toEqual({status:"fulfilled",value:{value:"One\nTwo",source:"fi"}});
    expect(result[1]).toMatchObject({value:{source:"zh"}});
    expect(result[2].status).toBe("rejected");
  } finally { globalThis.fetch=original; }
});

test("a slow provider leaves the original readable with a retry",async ({page,request},info)=>{
  await request.get("/api/nobio");
  const data=fixtures(info.config.metadata.database);
  try {
    data.post("fixture slow Übersetzung dauert zu lange.","de");
    await page.addInitScript(()=>{
      localStorage.setItem("nobio-world",JSON.stringify({fallback:true,automatic:false}));
      Object.defineProperty(window,"Translator",{value:undefined});
    });
    await page.goto("/");
    const post=page.locator("article").filter({hasText:"fixture slow"});
    await post.getByRole("button",{name:"Translate to English"}).click();
    await expect(post.getByRole("button",{name:"Retry translation"})).toBeVisible({timeout:8500});
    await expect(post.getByText("Preparing translation…")).toHaveCount(0);
    await expect(post.getByText("fixture slow Übersetzung dauert zu lange.")).toBeVisible();
  } finally { data.close(); }
});

test("a whole feed page translates in a few requests, and a second reader needs none",async ({browser,request},info)=>{
  await request.get("/api/nobio");
  const data=fixtures(info.config.metadata.database);
  try {
    for (let index=0;index<40;index++) data.post("fixture echo Mein Kalender nimmt sich heute frei, Nummer "+index+".",index%2 ? "de" : null,index);
    const read=async()=>{
      const context=await browser.newContext({baseURL:origin,locale:"it-IT"});
      const page=await context.newPage();
      let requests=0;
      page.on("request",sent=>{ if (sent.url().includes("/api/translate")) requests++; });
      await page.goto("/");
      const region=page.locator(".feed-scroll");
      const jokes=region.locator("article").filter({has:page.locator(".post-body",{hasText:"Isolated translated card"})});
      await expect.poll(async()=>{
        await region.evaluate(element=>{element.scrollTop+=500;});
        return jokes.count();
      },{timeout:20000}).toBe(40);
      await context.close();
      return requests;
    };
    expect(await read()).toBeLessThanOrEqual(15);
    expect(await read()).toBe(0);
  } finally { data.close(); }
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
    await expect(card.getByTitle("Translated from German")).toBeVisible();
    const translated=await card.locator(".post-body").textContent();
    await expect(page.locator(".ranking a").filter({hasText:translated!})).toHaveCount(1);
    await expect(card.locator(".translation-actions")).toHaveText("View original");
    await expect(card.locator("select")).toHaveCount(0);
    await card.getByRole("button",{name:"View original"}).click();
    await expect(card.getByText(original,{exact:true})).toBeVisible();
    const cached=await request.post("/api/translate",{headers,data:{target:"en",items:[{kind:"post",id}]}});
    expect((await cached.json()).items[0]).toMatchObject({state:"done",value:translated});
  } finally {
    database.prepare("DELETE FROM likes WHERE post=?").run(id);
    database.prepare("DELETE FROM posts WHERE id=?").run(id);
    const removeSession=database.prepare("DELETE FROM sessions WHERE id=?");
    for (const account of [owner,...readers]) removeSession.run(account);
    database.close();
  }
});
