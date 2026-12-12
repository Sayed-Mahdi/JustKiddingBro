import { expect,test,type Page } from "@playwright/test";

const visit={ baseURL:"http://127.0.0.1:3100",locale:"en-US",extraHTTPHeaders:{ "x-simulated-country":"TR" } };
// Deletes the guest and its jokes, and clears the cookie. The browser's own storage stays.
const leave=async(page:Page)=>expect((await page.request.post("/api/nobio",{headers:{origin:visit.baseURL},data:{action:"delete-guest",confirm:"DELETE"}})).ok()).toBe(true);

test("switching the country off in My Space is remembered after the guest is gone",async ({browser})=>{
  const context=await browser.newContext(visit);
  const page=await context.newPage();
  await page.goto("/");
  const toggle=page.getByRole("checkbox",{name:"Show my country"});
  await toggle.check();
  await page.getByRole("textbox",{name:"Make a stranger laugh."}).fill("My lamp has stage fright.");
  await page.getByRole("button",{name:"Drop the joke 😂"}).click();
  await expect(page.locator("article").filter({hasText:"stage fright"}).first()).toContainText("Someone from Turkey");
  await page.getByRole("button",{name:"My Space"}).click();
  await page.getByRole("button",{name:"Settings",exact:true}).click();
  const setting=page.getByRole("checkbox",{name:/country/i}).first();
  await setting.click();
  await expect(setting).not.toBeChecked();
  await leave(page);
  await page.goto("/");
  await expect(toggle).toBeEnabled();
  await expect(toggle).not.toBeChecked();
  await context.close();
});

test("a country choice survives an interrupted first post",async ({browser})=>{
  const context=await browser.newContext(visit);
  const page=await context.newPage();
  await page.goto("/");
  await page.getByRole("checkbox",{name:"Show my country"}).check();
  let failed=false;
  await page.route("**/api/nobio*",route=>{
    if (!failed && route.request().postData()?.includes("country-privacy")) { failed=true; return route.abort(); }
    return route.fallback();
  });
  await page.getByRole("textbox",{name:"Make a stranger laugh."}).fill("My umbrella is afraid of rain.");
  const send=page.getByRole("button",{name:"Drop the joke 😂"});
  await send.click();
  await expect(page.locator(".notice.error")).toBeVisible();
  await send.click();
  await expect(page.locator("article").filter({hasText:"afraid of rain"}).first()).toContainText("Someone from Turkey");
  await leave(page);
  await context.close();
});
