import { expect,test } from "@playwright/test";

test("Arabic first visit localizes controls, mirrors layout and persists a manual language",async ({browser})=>{
  const arabic=await browser.newContext({locale:"ar-SA",viewport:{width:390,height:844}});
  const fallback=await browser.newContext({locale:"sw-KE"});
  try {
    const page=await arabic.newPage();
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang","ar");
    await expect(page.locator("html")).toHaveAttribute("dir","rtl");
    await expect(page.getByRole("navigation",{name:"القائمة الرئيسية"})).toBeVisible();
    await expect(page.getByRole("textbox",{name:"أضحك شخصًا لا تعرفه."})).toHaveAttribute("placeholder","هيا، أضحكنا…");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
    await page.getByRole("button",{name:"اللغة والخصوصية"}).click();
    await page.getByLabel("لغة التطبيق").selectOption("es");
    await expect(page.locator("html")).toHaveAttribute("dir","ltr");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang","es");
    await expect(page.getByRole("navigation",{name:"Menú principal"})).toBeVisible();
    const other=await fallback.newPage();
    await other.goto("/");
    await expect(other.locator("html")).toHaveAttribute("lang","en");
  } finally { await arabic.close(); await fallback.close(); }
});

test("global language picker searches native names and retains the selected locale",async ({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"Language and privacy"}).click();
  const dialog=page.getByRole("dialog");
  const select=dialog.getByLabel("Application language");
  await expect(select.locator("option")).toHaveCount(20);
  await expect(select).toHaveAttribute("size","6");
  await dialog.getByRole("searchbox",{name:"Search languages"}).fill("اردو");
  await expect(select.locator("option")).toHaveCount(1);
  await expect(select.locator("option")).toHaveText("اردو");
  await select.selectOption("ur");
  await expect(page.locator("html")).toHaveAttribute("dir","rtl");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang","ur");
});
