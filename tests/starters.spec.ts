import { expect,test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

test("starters are labeled, left out of the reply count and never translated without being asked",async ({page,request},info)=>{
  await request.get("/api/nobio");
  const database=new DatabaseSync(info.config.metadata.database as string);
  const owner=randomUUID(), id=randomUUID();
  database.prepare("INSERT INTO sessions VALUES (?,0)").run(owner);
  database.prepare("INSERT INTO posts (id,owner,created,body,language) VALUES (?,?,?,'A joke with starters.','en')").run(id,owner,Date.now());
  const add=database.prepare("INSERT INTO comments(id,post,owner,body,created,depth,language) VALUES (?,?,'community-starters',?,?,0,?)");
  add.run(id+"a",id,"Ein langer deutscher Text mit Übersetzung.",1,"de"); add.run(id+"b",id,"Ein langer deutscher Text ohne Übersetzung.",2,"de");
  database.prepare("INSERT INTO translations(kind,item,target,value,source) VALUES ('comment',?,'en','A long German text.','de')").run(id+"a");
  try {
    let asked=0;
    page.on("request",item=>{ if (item.url().endsWith("/api/translate")) asked++; });
    await page.goto("/");
    const post=page.locator("article").filter({hasText:"A joke with starters."});
    await expect(post.getByRole("button",{name:"Replies"})).toHaveText("0");
    await post.getByRole("button",{name:"Read the community starters"}).click();
    await expect(post.locator(".starter-label")).toHaveText(["JustKiddingBro community starter","JustKiddingBro community starter"]);
    await expect(post.locator(".thread .author-label")).toHaveCount(0);
    await expect(post.locator(".reply-text")).toHaveText(["A long German text.","Ein langer deutscher Text ohne Übersetzung."]);
    await expect(post.getByRole("button",{name:"Translate to English"})).toBeVisible();
    await page.waitForTimeout(500);
    expect(asked).toBe(0);
    await page.setViewportSize({width:320,height:700});
    expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
  } finally {
    database.prepare("DELETE FROM translations WHERE item=?").run(id+"a");
    database.prepare("DELETE FROM comments WHERE post=?").run(id);
    database.prepare("DELETE FROM posts WHERE id=?").run(id);
    database.prepare("DELETE FROM sessions WHERE id=?").run(owner);
    database.close();
  }
});
