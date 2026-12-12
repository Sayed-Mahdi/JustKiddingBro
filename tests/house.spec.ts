import { expect,test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

test("our own comment is signed and left out of the reply count, and the first laugh is a visitor's",async ({page,request},info)=>{
  await request.get("/api/nobio");
  const database=new DatabaseSync(info.config.metadata.database as string);
  const id=randomUUID();
  database.prepare("INSERT INTO posts(id,owner,created,body,language,inspired) VALUES (?,'community-starters',?,'A story with our comment.','en','KE')").run(id,Date.now());
  database.prepare("INSERT INTO comments(id,post,owner,body,created,depth,language) VALUES (?,?,'community-starters','pay the man',1,0,'en')").run(id+"c",id);
  try {
    await page.goto("/");
    const post=page.locator("article").filter({hasText:"A story with our comment."});
    await expect(post.getByRole("button",{name:"Replies"})).toHaveText("0");
    await expect(post.locator(".house-comment")).toHaveText("JustKiddingBro pay the man");
    await post.locator(".house-comment").click();
    await expect(post.locator(".thread strong").first()).toHaveText("JustKiddingBro");
    await expect(post.locator(".thread .author-label")).toHaveCount(0);
    await post.getByRole("button",{name:"Be the first to laugh"}).click();
    await expect(post.locator(".first-laugh")).toHaveCount(0);
    expect(database.prepare("SELECT reactions FROM posts WHERE id=?").get(id)).toEqual({reactions:1});
  } finally {
    for (const sql of ["DELETE FROM pulse_entries WHERE post=?","DELETE FROM likes WHERE post=?","DELETE FROM comments WHERE post=?","DELETE FROM posts WHERE id=?"]) database.prepare(sql).run(id);
    database.close();
  }
});
