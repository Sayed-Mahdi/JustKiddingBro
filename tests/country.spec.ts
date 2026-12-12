import { expect,test } from "@playwright/test";

const visit=(country?:string,locale="en-US")=>({ baseURL:"http://127.0.0.1:3100",locale,...(country ? { extraHTTPHeaders:{ "x-simulated-country":country } } : {}) });

test("the composer shows a country only after the visitor turns it on, and remembers the choice",async ({browser})=>{
  const context=await browser.newContext(visit("TR"));
  const reader=await browser.newContext(visit("JP"));
  try {
    const page=await context.newPage();
    await page.goto("/");
    const toggle=page.getByRole("checkbox",{name:"Show my country"});
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await expect(page.locator("#compose")).toContainText("Someone somewhere");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const post=async(text:string)=>{
      await page.getByRole("textbox",{name:"Make a stranger laugh."}).fill(text);
      await page.getByRole("button",{name:"Drop the joke 😂"}).click();
      const card=page.locator("article").filter({hasText:text}).first();
      await expect(card).toBeVisible();
      return card;
    };
    await toggle.check();
    await expect(page.locator("#compose")).toContainText("Someone from Turkey");
    await page.reload();
    await expect(toggle).toBeChecked();
    const shown=await post("My kettle only sings in public.");
    await expect(shown.locator(".post-meta")).toContainText("Someone from Turkey");
    await expect(shown.locator(".author-flag img")).toHaveAttribute("src","/flags/tr.svg");
    await page.reload();
    await expect(toggle).toBeChecked();
    await toggle.uncheck();
    await expect(page.locator("#compose")).toContainText("Someone somewhere");
    await page.reload();
    await expect(toggle).not.toBeChecked();
    const hidden=await post("My toaster prefers to stay in.");
    await expect(hidden.locator(".post-meta")).toContainText("Someone somewhere");
    await expect(shown.locator(".post-meta")).toContainText("Someone from Turkey");

    const other=await reader.newPage();
    await other.goto((await shown.locator(".post-meta a").getAttribute("href"))!);
    await expect(other.locator("article .post-meta")).toContainText("Someone from Turkey");
    await shown.getByRole("button",{name:"Remove country"}).click();
    await expect(shown.locator(".post-meta")).toContainText("Someone somewhere");
    await other.reload();
    await expect(other.locator("article .post-meta")).toContainText("Someone somewhere");
    await page.request.post("/api/nobio",{headers:{origin:"http://127.0.0.1:3100"},data:{action:"delete-guest",confirm:"DELETE"}});
  } finally { await context.close(); await reader.close(); }
});

test("countries follow the reader's language, and unknown ones stay private",async ({browser})=>{
  for (const [country,locale,toggle,label] of [["BR","pt-BR","Mostrar meu país","Alguém de Brasil"],["JP","ja-JP","国を表示する","日本の誰か"],["EG","ar-EG","إظهار بلدي","مصر"],["IN","hi-IN","मेरा देश दिखाएँ","भारत से कोई"]]) {
    const context=await browser.newContext(visit(country,locale));
    const page=await context.newPage();
    await page.goto("/");
    await page.getByRole("checkbox",{name:toggle}).check();
    await expect(page.locator("#compose")).toContainText(label);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await context.close();
  }
  for (const country of [undefined,"XX","T1"]) {
    const context=await browser.newContext(visit(country));
    const page=await context.newPage();
    await page.setViewportSize({width:320,height:700});
    await page.goto("/");
    await expect(page.locator("#compose")).toContainText("Someone somewhere");
    await expect(page.getByRole("checkbox",{name:"Show my country"})).toBeDisabled();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await context.close();
  }
});
