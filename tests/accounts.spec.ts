import { expect,test,type BrowserContext } from "@playwright/test";

const origin="http://127.0.0.1:3100";
// Stands in for Google's page: whoever arrives is sent straight back as account `sub`.
const google=(context:BrowserContext,sub:string)=>context.route("https://accounts.google.com/**",route=>{
  const asked=new URL(route.request().url()).searchParams;
  expect(asked.get("scope")).toBe("openid");
  const code=Buffer.from(JSON.stringify({ sub,nonce:asked.get("nonce"),challenge:asked.get("code_challenge") })).toString("base64url");
  return route.fulfill({ status:302,headers:{ location:asked.get("redirect_uri")+"?"+new URLSearchParams({ state:asked.get("state")!,code }) } });
});

test("a guest links Google, signs out, returns elsewhere and brings a second guest along",async ({ browser },info)=>{
  const sub=String(Date.now());
  const first=await browser.newContext({baseURL:origin}), second=await browser.newContext({baseURL:origin,viewport:{width:360,height:740}});
  await google(first,sub); await google(second,sub);
  try {
    const page=await first.newPage();
    await page.goto("/");
    await page.getByRole("textbox",{name:"Make a stranger laugh."}).fill("My alarm clock and I are taking a break.");
    await page.getByRole("button",{name:"Drop the joke 😂"}).click();
    await expect(page.getByText("Your joke is out in the wild.",{exact:false})).toBeVisible();
    await page.getByRole("button",{name:"My Space"}).click();
    await page.getByRole("button",{name:"Settings",exact:true}).click();
    await page.getByRole("button",{name:"Sign out",exact:true}).click();
    await expect(page.getByText("You have no way back in yet.",{exact:false})).toBeVisible();
    await expect(page.getByRole("button",{name:"Sign out anyway"})).toBeVisible();
    await page.getByRole("button",{name:"Continue with Google"}).click();
    await expect(page.getByText("You’re signed in.")).toBeVisible();
    expect(page.url()).toBe(origin+"/recover");
    await page.getByRole("link",{name:"Go to My Space"}).click();
    await expect(page.getByText("Google linked.")).toBeVisible();
    await expect(page.getByRole("complementary",{name:"Recovery reminder"})).toHaveCount(0);
    await page.screenshot({path:info.outputPath("linked.png"),fullPage:true});
    await page.getByRole("button",{name:"Sign out",exact:true}).click();
    await expect(page.getByText("Signed out.")).toBeVisible();
    await expect(page.getByRole("heading",{name:"Restore your account"})).toBeVisible();

    const device=await second.newPage();
    await device.goto("/");
    await device.getByRole("textbox",{name:"Make a stranger laugh."}).fill("My toaster has trust issues with bagels.");
    await device.getByRole("button",{name:"Drop the joke 😂"}).click();
    await expect(device.getByText("Your joke is out in the wild.",{exact:false})).toBeVisible();
    await device.getByRole("button",{name:"My Space"}).click();
    await device.getByRole("button",{name:"Settings",exact:true}).click();
    await device.getByRole("button",{name:"Continue with Google"}).click();
    await expect(device.getByText("That account belongs to another guest.",{exact:false})).toBeVisible();
    await device.screenshot({path:info.outputPath("move.png"),fullPage:true});
    await device.getByRole("button",{name:"Move my activity there"}).click();
    await expect(device.getByText("You’re signed in.")).toBeVisible();
    expect((await (await second.request.get("/api/nobio")).json()).mine).toHaveLength(2);
    expect((await second.request.post("/api/nobio",{headers:{origin},data:{action:"delete-guest",confirm:"DELETE"}})).ok()).toBe(true);
  } finally { await first.close(); await second.close(); }
});

test("a new visitor finds the restore section first, on a small screen and in Arabic",async ({ browser },info)=>{
  const context=await browser.newContext({baseURL:origin,viewport:{width:320,height:700}});
  const page=await context.newPage();
  try {
    await page.goto("/");
    await page.getByRole("button",{name:"My Space"}).click();
    await expect(page.getByRole("region",{name:"Restore your account"})).toBeInViewport();
    expect(await page.getByRole("textbox",{name:"Recovery key"}).getAttribute("type")).toBe("password");
    expect((await (await context.request.get("/api/nobio")).json()).session).toBe(false);
    await page.screenshot({path:info.outputPath("restore.png"),fullPage:true});
    await page.evaluate(()=>localStorage.setItem("jkb-interface-language","ar"));
    await page.reload();
    await page.waitForLoadState("networkidle");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  } finally { await context.close(); }
});
