import { expect,test } from "@playwright/test";
import { readdirSync,readFileSync } from "node:fs";

const origin="http://127.0.0.1:3100";
test("the share menu copies, sends, links out, saves and closes, on every screen and in dark mode",async ({ browser },info)=>{
  const context=await browser.newContext({baseURL:origin,viewport:{width:1280,height:800},permissions:["clipboard-read","clipboard-write"]});
  const page=await context.newPage();
  try {
    await page.goto("/");
    await page.getByRole("textbox",{name:"Make a stranger laugh."}).fill("My bed and I are perfect for each other. My alarm clock keeps trying to break us up.");
    await page.getByRole("button",{name:"Drop the joke 😂"}).click();
    const post=page.locator("article").filter({hasText:"My bed and I are perfect"});
    const trigger=post.getByRole("button",{name:"Share",exact:true}), menu=post.getByRole("region",{name:"Share a laugh"});
    const link=origin+await post.locator(".post-meta a").getAttribute("href")+"?lang=en";
    await trigger.click();
    await expect(menu.locator(".share-option")).toHaveText(["Copy","Send","X","WhatsApp","Story","Save"]);
    await expect(menu.getByRole("link",{name:"X",exact:true})).toHaveAttribute("href","https://x.com/intent/post?"+new URLSearchParams({url:link}));
    await expect(menu.getByRole("link",{name:"WhatsApp"})).toHaveAttribute("href","https://wa.me/?"+new URLSearchParams({text:link}));
    await menu.getByRole("button",{name:"Copy"}).click();
    await expect(page.getByText("Joke link copied.")).toBeVisible();
    expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(link);
    for (const files of [true,false]) {
      await page.evaluate(accepts=>{
        Object.defineProperty(navigator,"canShare",{configurable:true,value:()=>accepts});
        Object.defineProperty(navigator,"share",{configurable:true,value:async(data:ShareData)=>{ document.title=JSON.stringify({url:data.url,text:data.text,file:data.files?.[0].name,type:data.files?.[0].type}); }});
      },files);
      await menu.getByRole("button",{name:"Send"}).click();
      await expect(page).toHaveTitle(JSON.stringify(files ? {file:"justkiddingbro-joke.png",type:"image/png"} : {url:link}));
    }
    for (const name of ["Story","Save"]) {
      await page.evaluate(()=>navigator.clipboard.writeText(""));
      const waiting=page.waitForEvent("download");
      await menu.getByRole("button",{name,exact:true}).click();
      await (await waiting).saveAs(info.outputPath(name+".png"));
      await expect(page.getByText("Image saved and joke link copied.",{exact:false})).toBeVisible();
      expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(link);
    }
    await page.evaluate(async()=>{ await navigator.clipboard.writeText("");Object.defineProperty(navigator,"share",{configurable:true,value:undefined}); });
    await menu.getByRole("button",{name:"Send"}).click();
    await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(link);

    await menu.getByRole("button",{name:"Close"}).click();
    await expect(menu).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click(); await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await trigger.click(); await post.locator(".post-body").click();
    await expect(menu).toHaveCount(0);
    // A click elsewhere still does its own job.
    await trigger.click(); await post.getByRole("button",{name:"Bookmark",exact:true}).click();
    await expect(menu).toHaveCount(0);
    await expect(post.getByRole("button",{name:"Remove bookmark"})).toBeVisible();

    await trigger.click();
    // Space between neighboring labels, measured on the words themselves.
    const tightest=()=>menu.locator(".share-option").evaluateAll(items=>{
      const words=items.map(item=>{ const range=document.createRange(); range.selectNodeContents(item.lastChild!); return range.getBoundingClientRect(); });
      return Math.min(...words.flatMap((a,i)=>words.slice(i+1).filter(b=>Math.abs(a.top-b.top)<4).map(b=>Math.max(b.left-a.right,a.left-b.right))));
    });
    for (const [name,width] of [["desktop",1280],["phone",390],["small",320]] as const) {
      await page.setViewportSize({width,height:800});
      // Opening near the bottom edge still puts it underneath.
      await page.evaluate(()=>scrollTo(0,0));
      await trigger.scrollIntoViewIfNeeded();
      if (await menu.count()) await page.keyboard.press("Escape");
      await trigger.click();
      for (const theme of ["light","dark"]) {
        await page.evaluate(value=>{ document.documentElement.dataset.theme=value; },theme);
        await page.screenshot({path:info.outputPath(`share-${name}-${theme}.png`)});
      }
      const [end,card]=[(await post.locator(".post-on-x").boundingBox())!,(await post.boundingBox())!];
      expect(card.x+card.width-end.x-end.width).toBeLessThan(20);
      if (width>=390) expect(Math.abs(end.y+end.height/2-(await trigger.boundingBox())!.y-(await trigger.boundingBox())!.height/2)).toBeLessThan(3);
      const round=(await trigger.boundingBox())!;
      expect(Math.abs(round.width-round.height)).toBeLessThan(1);
      await page.mouse.move(1,1);
      await page.waitForTimeout(250);
      const sizes=await menu.locator(".share-option > span").evaluateAll(items=>items.map(item=>item.getBoundingClientRect().width));
      expect([...new Set(sizes)]).toEqual([40]);
      const [popover,button]=[(await menu.boundingBox())!,(await trigger.boundingBox())!];
      expect(popover.width).toBeLessThanOrEqual(360);
      expect(Math.abs(popover.y-(button.y+button.height)-6)).toBeLessThan(1.5);
      // The whole popover is on screen and nothing covers or cuts it.
      expect(popover.x).toBeGreaterThanOrEqual(0);
      expect(popover.x+popover.width).toBeLessThanOrEqual(width);
      expect(popover.y+popover.height).toBeLessThanOrEqual(800);
      expect(await menu.locator(".share-option").evaluateAll(items=>items.every(item=>{ const box=item.getBoundingClientRect(); return item.contains(document.elementFromPoint(box.x+box.width/2,box.bottom-3)); }))).toBe(true);
      expect(await menu.locator(".share-option").evaluateAll(items=>items.every(item=>{ const box=item.getBoundingClientRect(); return box.width>=44 && box.height>=44 && getComputedStyle(item).fontSize==="12px"; }))).toBe(true);
      expect(await tightest()).toBeGreaterThan(3);
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
    }
    const names=Object.fromEntries(readdirSync("lib/interface-messages").map(file=>[file.slice(0,-5),JSON.parse(readFileSync("lib/interface-messages/"+file,"utf8"))]));
    await page.setViewportSize({width:360,height:800});
    await trigger.scrollIntoViewIfNeeded();
    if (!await menu.count()) await trigger.click();
    const crowded:string[]=[];
    for (const [language,words] of Object.entries(names)) {
      await menu.locator(".share-option").evaluateAll((items,labels)=>items.forEach((item,index)=>{ item.lastChild!.textContent=labels[index]; }),
        ["Copy","Send","X","WhatsApp","Story","Save"].map(word=>words[word] ?? word));
      const gap=await tightest();
      const over=await menu.locator(".share-options").evaluate(item=>item.scrollWidth-item.clientWidth);
      if (gap<1 || over>0) crowded.push(language+" "+gap.toFixed(1));
    }
    expect(crowded).toEqual([]);
  } finally {
    await context.request.post("/api/nobio",{headers:{origin},data:{action:"delete-guest",confirm:"DELETE"}});
    await context.close();
  }
});
