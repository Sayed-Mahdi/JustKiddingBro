import { readFileSync } from "node:fs";
import { expect,test } from "@playwright/test";
import { nativeInterfaceNames } from "../lib/interface-language-names";

for (const language of Object.keys(nativeInterfaceNames)) {
  test(`homepage and composer render in ${language}`,async ({browser,baseURL})=>{
    const context=await browser.newContext({locale:language,baseURL,viewport:{width:390,height:844}});
    try {
      const dictionary=JSON.parse(readFileSync("lib/interface-messages/"+language+".json","utf8"));
      const page=await context.newPage();
      const response=await page.goto("/");
      expect(response?.status()).toBe(200);
      await expect(page.locator("html")).toHaveAttribute("lang",language);
      await expect(page.locator("html")).toHaveAttribute("dir",["ar","ur"].includes(language)?"rtl":"ltr");
      await expect(page.getByRole("textbox",{name:dictionary["Make a stranger laugh."]}))
        .toHaveAttribute("placeholder",dictionary["Go on, make us laugh…"]);
      await expect(page.getByRole("navigation",{name:dictionary["Main menu"]})).toBeVisible();
      await expect(page.getByRole("button",{name:dictionary["Drop the joke 😂"]})).toBeVisible();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
    } finally { await context.close(); }
  });
}
