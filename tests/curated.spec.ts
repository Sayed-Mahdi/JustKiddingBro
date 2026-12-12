import { expect,test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const curated=()=>readFileSync("content/originals.txt","utf8").split(/^@@ /m).slice(1,21).map((block,index)=>{
  const [head,...lines]=block.split("\n"),[inspired,language]=head.split(" | ");
  const [body,english]=lines.join("\n").split("\n--\n").map(text=>text.trim());
  return { id:"curated-"+index,inspired,language,body,english,due:Date.now()-index };
});

for (const [name,width,height] of [["desktop",1440,900],["mobile",390,844]] as const) {
  test(`curated jokes are labeled, keep their paragraphs and open with Read more on ${name}`,async ({page,request},info)=>{
    await request.get("/api/nobio");
    const database=new DatabaseSync(info.config.metadata.database as string);
    const list=curated(),ids=list.map(item=>item.id+name);
    const insert=database.prepare("INSERT INTO posts(id,owner,created,body,language,inspired) VALUES (?,'community-starters',?,?,?,?)");
    const english=database.prepare("INSERT INTO translations(kind,item,target,value,source) VALUES ('post',?,'en',?,?)");
    try {
      list.forEach((item,index)=>{
        insert.run(ids[index],item.due,item.body,item.language,item.inspired);
        if (item.english) english.run(ids[index],item.english,item.language);
      });
      await page.setViewportSize({width,height});
      await page.goto("/");
      const region=page.getByRole("region",{name:"Comedy Feed"});
      await expect(region.locator("article")).toHaveCount(12);
      const story=region.locator("article").filter({hasText:"My neighbour and I"});
      await expect(story).not.toContainText("Curated by");
      await expect(story).toContainText("Inspired by United Kingdom");
      const body=story.locator(".post-body"),closed=(await body.boundingBox())!.height;
      await story.getByRole("button",{name:"Read more"}).click();
      expect((await body.boundingBox())!.height).toBeGreaterThan(closed*1.5);
      expect(await body.textContent()).toBe(list[9].body);
      await story.getByRole("button",{name:"Show less"}).click();
      expect((await body.boundingBox())!.height).toBe(closed);
      await expect(region.locator("article").filter({hasText:"So I went home."}).getByRole("button",{name:"Read more"})).toHaveCount(0);
      const worldly=region.locator("article").filter({hasText:"Like a glove."});
      await expect(worldly.locator(".author-label")).toHaveText("JustKiddingBro");
      await expect(story.locator(".author-label")).toHaveText("Inspired by United Kingdom");
      const penguin=region.locator("article").filter({hasText:"A penguin breathes"});
      await penguin.getByRole("button",{name:"View original"}).click();
      await expect(region.locator("article").filter({hasText:"Tu connais l'histoire du pingouin"})).toHaveCount(1);
      await page.locator("#joke").fill("one two three");
      await expect(page.locator(".composer-actions")).toContainText("3/250 words");
      await page.locator("#joke").fill("word ".repeat(251));
      await expect(page.getByRole("button",{name:"Drop the joke"})).toBeDisabled();
      expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(0);
    } finally {
      for (const id of ids) for (const sql of ["DELETE FROM translations WHERE item=?","DELETE FROM pulse_entries WHERE post=?","DELETE FROM posts WHERE id=?"]) database.prepare(sql).run(id);
      database.close();
    }
  });
}

test("the server's clock publishes a due post by itself",async ({request},info)=>{
  test.skip(process.env.NOBIO_TEST_TARGET !== "worker","The development server has no clock.");
  const database=new DatabaseSync(info.config.metadata.database as string),id="clock-test";
  try {
    database.prepare("INSERT INTO original_posts(id,body,language,inspired,due) VALUES (?,'Published with nobody watching.','en','GB',?)").run(id,Date.now()+3000);
    await request.get("/api/nobio");
    const find=()=>database.prepare("SELECT COUNT(*) n FROM posts WHERE id=?").get(id) as { n: number };
    expect(find().n).toBe(0);
    // No request is made from here on.
    await expect.poll(()=>find().n,{timeout:15000}).toBe(1);
  } finally {
    for (const sql of ["DELETE FROM pulse_entries WHERE post=?","DELETE FROM posts WHERE id=?","DELETE FROM original_posts WHERE id=?"]) database.prepare(sql).run(id);
    database.close();
  }
});
