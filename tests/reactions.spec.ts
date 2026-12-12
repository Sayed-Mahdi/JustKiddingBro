import { expect,test,type Browser,type Locator,type Page } from "@playwright/test";

const origin="http://127.0.0.1:3100";
const act=async(page:Page,data:object)=>{
  const response=await page.request.post("/api/nobio",{headers:{origin},data});
  expect(response.ok()).toBe(true);
  return response.json();
};
async function setup(browser:Browser,options={}) {
  const author=await browser.newContext({baseURL:origin}), reader=await browser.newContext({baseURL:origin,viewport:{width:1100,height:850},...options});
  const writer=await author.newPage(), page=await reader.newPage();
  await act(writer,{action:"session"});
  const id=(await act(writer,{action:"post",body:"My stapler quit. It could not hold things together. "+Math.random()})).mine[0] as string;
  const done=async()=>{
    for (const guest of [writer,page]) await guest.request.post("/api/nobio",{headers:{origin},data:{action:"delete-guest",confirm:"DELETE"}});
    await author.close(); await reader.close();
  };
  return {id,page,done};
}
const mine=async(page:Page,id:string)=>(await (await page.request.get("/api/nobio?post="+id)).json()).myReactions[id];
const count=(card:Locator)=>card.locator(".reaction-count");

test("a click gives a heart, hovering offers six emojis, and choosing again removes the reaction",async({browser})=>{
  const {id,page,done}=await setup(browser);
  try {
    for (const path of ["/","/p/"+id]) {
      await page.goto(path);
      const card=page.locator("article").filter({hasText:"My stapler quit"}).first();
      const picker=card.getByRole("group",{name:"Comedy reactions"});
      await expect(card.getByRole("button",{name:"Choose a reaction"})).toHaveCount(0);
      await expect(card.getByText("⌄")).toHaveCount(0);
      await expect(card.locator(".laugh-action svg")).toHaveAttribute("fill","none");
      await card.getByRole("button",{name:"Heart",exact:true}).click();
      await expect(count(card)).toHaveText("1");
      await expect(card.locator(".laugh-action svg")).toHaveAttribute("fill","currentColor");
      expect(await mine(page,id)).toBe("heart");
      await page.mouse.move(5,5);
      await expect(picker).toHaveCount(0);

      const height=(await card.boundingBox())!.height;
      await card.getByRole("button",{name:"Remove reaction"}).hover();
      await expect(picker.getByRole("button")).toHaveCount(6);
      expect((await card.boundingBox())!.height).toBe(height);
      const box=(await picker.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      await picker.getByRole("button",{name:"I’m dead"}).click();
      await expect(picker).toHaveCount(0);
      await expect(card.locator(".laugh-action")).toContainText("💀");
      await expect(count(card)).toHaveText("1");
      expect(await mine(page,id)).toBe("dead");

      await page.mouse.move(5,5);
      await card.getByRole("button",{name:"Remove reaction"}).hover();
      await picker.getByRole("button",{name:"I’m dead"}).click();
      await expect(count(card)).toHaveText("0");
      expect(await mine(page,id)).toBeUndefined();
      await page.mouse.move(5,5);
    }
  } finally { await done(); }
});

test("holding opens the picker on a phone without also giving a heart",async({browser})=>{
  const {id,page,done}=await setup(browser,{viewport:{width:320,height:700},hasTouch:true,isMobile:true});
  try {
    await page.goto("/");
    const card=page.locator("article").filter({hasText:"My stapler quit"}).first();
    const heart=card.locator(".laugh-action"), picker=card.getByRole("group",{name:"Comedy reactions"});
    await heart.scrollIntoViewIfNeeded();
    const box=(await heart.boundingBox())!, point={x:box.x+box.width/2,y:box.y+box.height/2};
    const touch=await page.context().newCDPSession(page);
    const hold=async()=>{
      await touch.send("Input.dispatchTouchEvent",{type:"touchStart",touchPoints:[point]});
      await expect(picker.getByRole("button")).toHaveCount(6);
      await touch.send("Input.dispatchTouchEvent",{type:"touchEnd",touchPoints:[]});
    };
    await hold();
    await page.waitForTimeout(300);
    await expect(picker).toBeVisible();
    await expect(count(card)).toHaveText("0");
    const area=(await picker.boundingBox())!;
    expect(area.x).toBeGreaterThanOrEqual(0);
    expect(area.x+area.width).toBeLessThanOrEqual(320);
    await page.touchscreen.tap(160,20);
    await expect(picker).toHaveCount(0);
    await hold();
    await picker.getByRole("button",{name:"Painfully relatable"}).tap();
    await expect(picker).toHaveCount(0);
    await expect(heart).toContainText("🫠");
    expect(await mine(page,id)).toBe("relatable");
    await heart.tap();
    await expect(count(card)).toHaveText("0");
    await heart.tap();
    await expect(count(card)).toHaveText("1");
    expect(await mine(page,id)).toBe("heart");
  } finally { await done(); }
});

test("the keyboard reaches every reaction",async({browser})=>{
  const {id,page,done}=await setup(browser);
  try {
    await page.goto("/p/"+id);
    const card=page.locator("article").first(), picker=card.getByRole("group",{name:"Comedy reactions"}), button=card.locator(".laugh-action");
    await button.focus();
    await page.keyboard.press("Enter");
    await expect(count(card)).toHaveText("1");
    await button.focus();
    await page.keyboard.press("ArrowDown");
    await expect(picker.getByRole("button",{name:"Made me laugh"})).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    await expect(button).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(picker.getByRole("button",{name:"Made me laugh"})).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");
    await expect(button).toContainText("🤣");
    await expect(button).toBeFocused();
    expect(await mine(page,id)).toBe("hilarious");
  } finally { await done(); }
});
