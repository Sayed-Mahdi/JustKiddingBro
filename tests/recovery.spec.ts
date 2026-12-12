import { expect,test,chromium } from "@playwright/test";
import { mkdtemp,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const origin="http://127.0.0.1:3100";
test("optional email recovery verifies ownership and restores the same guest after browser closure",async ({ browser,request })=>{
  const profile=await mkdtemp(join(tmpdir(),"nobio-recovery-browser-"));
  let persistent;
  const fresh=await browser.newContext({baseURL:origin});
  const stranger=await browser.newContext({baseURL:origin});
  const email="guest-fixture@example.test";
  const inbox="http://127.0.0.1:3101/mail?to="+encodeURIComponent(email);
  async function linkAt(index:number) {
    await expect.poll(async()=> (await (await request.get(inbox)).json()).length).toBeGreaterThan(index);
    const messages=await (await request.get(inbox)).json() as string[];
    return messages[index].split("\n\n")[1];
  }
  try {
    persistent=await chromium.launchPersistentContext(profile,{headless:true});
    const page=persistent.pages()[0];
    await page.goto(origin);
    await expect(page.getByRole("complementary",{name:"Recovery reminder"})).toHaveCount(0);
    await page.getByRole("textbox",{name:"Make a stranger laugh."}).fill("Isolated recovery account fixture.");
    await page.getByRole("button",{name:"Drop the joke 😂"}).click();
    const reminder=page.getByRole("complementary",{name:"Recovery reminder"});
    await expect(reminder).toBeVisible();
    await page.getByRole("button",{name:"Dismiss recovery reminder"}).click();
    await page.reload();
    await expect(page.getByText("Isolated recovery account fixture.",{exact:true})).toBeVisible();
    await expect(reminder).toHaveCount(0);
    const credential=(await persistent.cookies()).find(item=>item.name==="nobio_local_guest");
    expect(credential?.httpOnly).toBe(true);
    expect(credential?.sameSite).toBe("Strict");
    expect(credential?.expires ?? 0).toBeGreaterThan(Date.now()/1000+300*86400);
    await persistent.close();
    persistent=await chromium.launchPersistentContext(profile,{headless:true});
    const returned=persistent.pages()[0];
    await returned.goto(origin);
    await returned.getByRole("button",{name:"My Space"}).click();
    await expect(returned.getByRole("article")).toContainText("Isolated recovery account fixture.");
    await returned.getByRole("button",{name:"Settings",exact:true}).click();
    await returned.getByRole("textbox",{name:"Private recovery email"}).fill(email);
    await returned.getByRole("button",{name:"Send verification link"}).click();
    const verification=await linkAt(0);
    const outsider=await stranger.newPage();
    await outsider.goto(verification);
    await outsider.getByRole("button",{name:"Verify recovery email"}).click();
    await expect(outsider.getByRole("status")).toContainText("in the browser that requested it");
    await returned.goto(verification);
    await returned.getByRole("button",{name:"Verify recovery email"}).click();
    await expect(returned.getByRole("status")).toHaveText("Recovery email verified.");

    const device=await fresh.newPage();
    await device.goto("/#recovery-settings");
    await device.getByRole("textbox",{name:"Private recovery email"}).fill(email);
    await device.getByRole("button",{name:"Continue with email"}).click();
    const recovery=await linkAt(1);
    await device.goto(recovery);
    await device.getByRole("button",{name:"Sign in",exact:true}).click();
    await expect(device.getByRole("status")).toHaveText("You’re signed in.");
    const reused=await stranger.request.post("/api/nobio",{headers:{origin},data:{
      action:"redeem-email",purpose:"restore",token:new URLSearchParams(new URL(recovery).hash.slice(1)).get("token"),
    }});
    expect(reused.status()).toBe(400);
    // Signing in on a second device leaves the first one signed in.
    expect((await (await persistent.request.get(origin+"/api/nobio")).json()).session).toBe(true);
    const state=await (await fresh.request.get("/api/nobio")).json();
    expect(state.mine).toHaveLength(1);
    expect(JSON.stringify(state)).not.toContain(email);
    expect((await fresh.request.post("/api/nobio",{headers:{origin},data:{action:"delete-guest",confirm:"DELETE"}})).ok()).toBe(true);
  } finally {
    await persistent?.close();
    await fresh.close();
    await stranger.close();
    await rm(profile,{recursive:true,force:true});
  }
});
