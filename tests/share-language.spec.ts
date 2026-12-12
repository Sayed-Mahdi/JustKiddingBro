import { expect,test,type Page } from "@playwright/test";
import { createHmac,randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const origin="http://127.0.0.1:3100";
const original="My umbrella quit because the job was too draining.";
const texts={es:"Mi paraguas renunció porque el trabajo lo agotaba.",ar:"استقالت مظلتي لأن العمل كان مرهقا."};

async function share(page:Page) {
  const post=page.locator("article"), menu=post.getByRole("region");
  await post.locator(".share-trigger").click();
  const link=(await menu.locator(".share-whatsapp").getAttribute("href"))!;
  return { menu,link:new URL(link).searchParams.get("text")!,x:new URL((await menu.locator(".share-x").getAttribute("href"))!).searchParams.get("url") };
}

test("a joke is shared in the language on screen: link, preview, pictures and the page it opens",async ({browser,request},info)=>{
  await request.get("/api/nobio");
  const database=new DatabaseSync(info.config.metadata.database as string);
  const owner=randomUUID(), id=randomUUID();
  database.prepare("INSERT INTO sessions VALUES (?,0)").run(owner);
  database.prepare("INSERT INTO posts (id,owner,created,body,language) VALUES (?,?,?,?,'en')").run(id,owner,Date.now(),original);
  for (const [target,value] of Object.entries(texts)) database.prepare("INSERT INTO translations(kind,item,target,value,source) VALUES ('post',?,?,?,'en')").run(id,target,value);
  const reader=async(locale:string)=>{
    const page=await (await browser.newContext({baseURL:origin,locale,permissions:["clipboard-read","clipboard-write"]})).newPage();
    // Every word drawn on a canvas, to check what the pictures say.
    await page.addInitScript(()=>{
      const words:string[]=[]; Object.assign(window,{words});
      const draw=CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText=function(...input){ words.push(input[0]); return draw.apply(this,input); };
    });
    return page;
  };
  const drawn=(page:Page)=>page.evaluate(()=>(window as unknown as {words:string[]}).words.splice(0).join(" "));
  try {
    for (const [locale,language] of [["es-MX","es"],["ar-EG","ar"]] as const) {
      const page=await reader(locale);
      await page.goto("/p/"+id);
      await expect(page.locator(".post-body")).toHaveText(texts[language]);
      const { menu,link,x }=await share(page);
      expect(link).toBe(`${origin}/p/${id}?lang=${language}`);
      expect(x).toBe(link);
      await menu.locator(".share-copy").click();
      await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(link);
      await page.waitForTimeout(500); await drawn(page);
      for (const name of ["story","save"]) {
        const waiting=page.waitForEvent("download");
        await menu.locator(".share-"+name).click();
        await (await waiting).saveAs(info.outputPath(`${language}-${name}.png`));
        const words=await drawn(page);
        expect(words.replace(/\s+/g," ")).toContain(texts[language]);
        expect(words).toContain("justkiddingbro.com");
        expect(words).not.toContain("umbrella");
      }
      // The share sheet gets a picture of the same words.
      await page.evaluate(()=>{
        Object.defineProperty(navigator,"canShare",{configurable:true,value:()=>true});
        Object.defineProperty(navigator,"share",{configurable:true,value:async(data:ShareData)=>{ document.title=[...Object.keys(data),data.files?.[0].type,data.files?.[0].size,navigator.userActivation.isActive].join(" "); }});
      });
      await menu.locator(".share-send").click();
      await expect(page).toHaveTitle(/^files image\/png \d{4,} true$/);
      // Where pictures can be shared, the share button opens the device's sheet directly and no menu appears.
      await page.keyboard.press("Escape");
      await page.evaluate(()=>{ document.title=""; });
      await page.locator(".share-trigger").click();
      await expect(page).toHaveTitle(/^files image\/png \d{4,} true$/);
      await expect(menu).toHaveCount(0);
      await page.evaluate(()=>navigator.clipboard.writeText(""));
      await page.locator(".post-menu summary").click();
      await page.locator(".post-menu-items button").first().click();
      await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(link);
      // A refused sheet leaves the menu.
      await page.evaluate(()=>Object.defineProperty(navigator,"share",{configurable:true,value:async()=>{ throw new DOMException("","NotAllowedError"); }}));
      await page.locator(".share-trigger").click();
      await expect(menu).toBeVisible();
      await page.context().close();
    }

    // Someone else opens the Spanish link in an English browser, with translation turned off.
    const guest=await reader("en-US");
    await guest.addInitScript(()=>{ if (!localStorage.getItem("nobio-world")) localStorage.setItem("nobio-world",JSON.stringify({version:2,automatic:false})); });
    await guest.goto(`/p/${id}?lang=es`);
    await expect(guest.locator(".post-body")).toHaveText(texts.es);
    await expect(guest.locator("html")).toHaveAttribute("lang","es");
    // Their own choice is untouched, and View original shares the original.
    expect(await guest.evaluate(()=>localStorage.getItem("jkb-interface-language"))).toBeNull();
    await guest.locator(".translation-actions button").click();
    await expect(guest.locator(".post-body")).toHaveText(original);
    expect((await share(guest)).link).toBe(`${origin}/p/${id}?lang=en`);
    await guest.goto("/");
    await expect(guest.locator("html")).toHaveAttribute("lang","en");
    await guest.context().close();

    if (process.env.NOBIO_TEST_TARGET!=="worker") return;
    const html=await (await request.get(`/p/${id}?lang=es`)).text();
    const image=html.match(/property="og:image" content="([^"]+)"/)![1];
    expect(image).toContain(`/p/${id}.es.png?v=`);
    expect(html).toContain(`property="og:description" content="${texts.es}"`);
    expect((await request.get(image)).headers()["cache-control"]).toBe("no-store");
    // The page Cloudflare's browser opens draws every language and hands the pictures back.
    const list=Buffer.from(JSON.stringify({until:Date.now()+60000,cards:[[id,"es"],[id,"ar"],[id,""]]})).toString("base64url");
    const artist=await reader("en-US");
    await artist.goto("/card?draw="+list+"."+createHmac("sha256","isolated-test-only-application-secret").update("cards:"+list).digest("hex"));
    await expect(artist.locator("canvas[data-ready]")).toBeVisible();
    const words=await drawn(artist);
    for (const text of [texts.es,texts.ar,original]) expect(words.replace(/\s+/g," ")).toContain(text);
    await artist.context().close();
    const cards=database.prepare("SELECT lang,image FROM cards WHERE post=? ORDER BY lang").all(id) as {lang:string;image:string}[];
    expect(cards.map(card=>card.lang)).toEqual(["","ar","es"]);
    for (const card of cards) writeFileSync(info.outputPath(`drawn-${card.lang || "plain"}.png`),Buffer.from(card.image,"base64"));
    const ready=await request.get(image);
    expect([ready.headers()["cache-control"],(await ready.body()).toString("base64")]).toEqual(["public, max-age=300",cards[2].image]);
  } finally {
    for (const table of ["cards WHERE post","translations WHERE item","posts WHERE id"]) database.prepare(`DELETE FROM ${table}=?`).run(id);
    database.prepare("DELETE FROM sessions WHERE id=?").run(owner);
    database.close();
  }
});
