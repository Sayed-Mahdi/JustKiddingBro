import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { expect, test, type Locator } from "@playwright/test";

test("isolated guests can converse, rank, save and report a joke", async ({ page, browser }, info) => {
  const joke = "My calendar has commitment issues. It keeps seeing other dates.";
  await page.goto("/");
  await expect(page).toHaveTitle("JustKiddingBro — No faces. Just funny.");
  await expect(page.getByRole("heading", { name: "Make a stranger laugh." })).toBeVisible();
  await expect(page.getByText("Nobody’s cracked a joke yet. Tough crowd.")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Daily Comedy Challenge" })).toHaveCount(0);
  await expect(page.locator("aside")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Explore submissions" })).toHaveCount(0);
  await expect(page.getByRole("link",{name:"JustKiddingBro home"})).toBeVisible();
  await expect(page.locator(".hero")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: "Category" })).toHaveCount(0);
  await page.getByRole("button", { name: "Surprise me", exact: true }).click();
  await expect(page.getByText("No community jokes to surprise you with yet.")).toBeVisible();
  await page.getByRole("button", { name: "Latest", exact: true }).click();
  await page.getByRole("button", { name: "Challenge", exact: true }).click();
  const prompt=(await (await page.request.get("/api/nobio?lang=en")).json()).challenge.body as string;
  await expect(page.locator(".answer-prompt")).toContainText(prompt);
  await page.getByRole("textbox", { name: "Your take on today’s challenge" }).fill(joke);
  await page.getByRole("button", { name: "Drop the joke 😂" }).click();
  await expect(page.getByText(joke, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Heart", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Explore submissions" })).toHaveCount(0);
  await page.getByRole("button", { name: "Challenge", exact: true }).click();
  await page.getByRole("button",{name:"Explore submissions"}).click();
  await expect(page.getByRole("heading",{name:"Challenge submissions"})).toBeVisible();
  await expect(page.locator("article")).toContainText(joke);
  await expect(page.locator("article .challenge-prompt")).toHaveText(prompt);
  await page.screenshot({path:info.outputPath("challenge.png"),fullPage:true});

  const guest = await browser.newContext({ baseURL: "http://127.0.0.1:3100", viewport: { width: 390, height: 844 } });
  const reader = await guest.newPage();
  await reader.goto("http://127.0.0.1:3100/");
  await reader.getByRole("button",{name:"Surprise me",exact:true}).click();
  await expect(reader.getByRole("heading",{name:"Surprise Me"})).toBeVisible();
  await expect(reader.locator("article")).toContainText(joke);
  await reader.getByRole("button",{name:"Latest",exact:true}).click();
  const post = reader.locator("article");
  await expect(post.getByText(joke)).toBeVisible();
  await expect(post.getByText("Daily Comedy Challenge")).toBeVisible();
  await expect(post.locator(".challenge-prompt")).toHaveText(prompt);
  await post.getByRole("button", { name: "Heart", exact: true }).click();
  await expect(post.getByRole("button", { name: "Remove reaction" }).locator(".reaction-count")).toHaveText("1");
  await reader.mouse.move(2,2);
  await post.getByRole("button", { name: "Remove reaction" }).hover();
  await post.getByRole("button", { name: "Clown moment" }).click();
  await expect(post.getByRole("button", { name: "Remove reaction" }).locator(".reaction-count")).toHaveText("1");
  await reader.getByRole("button", { name: "Trending", exact: true }).click();
  await expect(reader.getByText("No jokes in this view yet.")).toBeVisible();
  await reader.getByRole("button", { name: "Latest", exact: true }).click();
  await reader.mouse.move(2,2);
  await post.getByRole("button", { name: "Remove reaction" }).hover();
  await post.getByRole("button", { name: "Absolutely hilarious" }).click();
  await expect(post.getByRole("button", { name: "Remove reaction" }).locator(".reaction-count")).toHaveText("1");
  const permalink = await post.locator(".post-meta a").getAttribute("href");
  const postId = permalink!.split("/").at(-1)!;
  const legacy = await reader.request.post("/api/nobio", {
    headers: { origin: "http://127.0.0.1:3100" },
    data: { action: "reaction", kind: "laugh", post: postId, active: true },
  });
  expect(legacy.ok()).toBe(true);
  const legacyState = await legacy.json();
  expect(legacyState.posts.find((item: { id: string }) => item.id === postId)).toMatchObject({ laughs: 1 });
  expect(legacyState.laughed).toContain(postId);
  const unauthorized = await reader.request.post("/api/nobio", {
    headers: { origin: "http://127.0.0.1:3100" },
    data: { action: "edit",post:postId,body:"Nonowner edit attempt" },
  });
  expect(unauthorized.status()).toBe(404);
  await post.getByRole("button", { name: "Bookmark", exact: true }).click();
  await expect(post.getByRole("button", { name: "Remove bookmark" })).toBeVisible();
  await post.getByRole("button", { name: "Replies" }).click();
  await post.getByRole("textbox", { name: "Write a reply" }).fill("First reply from a separate session.");
  await post.getByRole("button", { name: "Post reply" }).click();
  await expect(post.getByText("First reply from a separate session.")).toBeVisible();
  await post.getByRole("button", { name: "Reply", exact: true }).click();
  await post.getByRole("textbox", { name: "Write a reply" }).fill("A nested reply.");
  await post.getByRole("button", { name: "Post reply" }).click();
  await expect(post.locator(".comment .comment")).toContainText("A nested reply.");
  await post.getByLabel("More joke actions").click();
  await expect(post.getByRole("button",{name:"Edit joke"})).toHaveCount(0);
  await post.getByRole("button", { name: "Report" }).click();
  await post.getByRole("combobox", { name: "Reason" }).selectOption("Off topic");
  await post.getByRole("button", { name: "Submit report" }).click();
  await expect(reader.getByRole("status")).toHaveText(/Report sent/);
  await post.getByRole("button", { name: "Share" }).click();
  const url = await post.locator(".post-meta a").getAttribute("href");
  for (const [name,file,size] of [["Save","justkiddingbro-joke.png",[1200,630]],["Story","justkiddingbro-joke-story.png",[1080,1920]]] as const) {
    const waiting = reader.waitForEvent("download");
    await post.getByRole("region",{name:"Share a laugh"}).getByRole("button", { name,exact:true }).click();
    const download = await waiting;
    expect(download.suggestedFilename()).toBe(file);
    const png = readFileSync(await download.path());
    expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual(size);
  }

  for (const [name, navigate] of [
    ["Trending",async () => { await reader.getByRole("button", { name:"Trending",exact:true }).click(); }],
    ["Pulse",async () => { await reader.getByRole("button", { name:"The Pulse" }).click(); }],
    ["Challenge",async () => { await reader.getByRole("button", { name:"Feed",exact:true }).click(); await reader.getByRole("button", { name:"Challenge",exact:true }).click(); await reader.getByRole("button", { name:"Explore submissions" }).click(); }],
    ["Surprise",async () => { await reader.getByRole("button", { name:"Surprise me",exact:true }).click(); }],
  ] as const) {
    await navigate();
    const jokeCard = reader.locator("article").filter({ hasText:joke });
    await expect(jokeCard.getByRole("button", { name:"Remove reaction" })).toBeVisible();
    await jokeCard.getByRole("button", { name:"Remove bookmark" }).click();
    await jokeCard.getByRole("button", { name:"Bookmark",exact:true }).click();
    const replies = jokeCard.getByRole("button", { name:"Replies" });
    if (await replies.getAttribute("aria-expanded") === "false") await replies.click();
    await expect(jokeCard.getByText("A nested reply.")).toBeVisible();
    if (name === "Trending") {
      await jokeCard.getByRole("textbox", { name:"Write a reply" }).fill("This reply came from Trending.");
      await jokeCard.getByRole("button", { name:"Post reply" }).click();
    }
    await expect(jokeCard.getByText("This reply came from Trending.")).toBeVisible();
    const sharing=jokeCard.getByRole("button", { name:"Share" });
    if (await sharing.getAttribute("aria-expanded") === "false") await sharing.click();
    await expect(jokeCard.getByRole("link", { name:"X",exact:true })).toHaveAttribute("href","https://x.com/intent/post?"+new URLSearchParams({ url:new URL(url!,reader.url()).href }));
  }
  await reader.getByRole("button", { name: "The Pulse" }).click();
  await expect(reader.locator(".pulse-result").getByText(joke)).toHaveCount(1);
  await expect(reader.locator(".pulse-result .author-label")).toHaveCount(1);
  await expect(reader.locator(".pulse-result .post-meta a")).toHaveAttribute("href", url!);
  await expect(reader.getByText("1 laugh", { exact: true })).toBeVisible();
  await expect(reader.locator(".pulse-result").getByRole("button",{name:"Replies"})).toBeVisible();
  await reader.getByRole("button", { name: "My Space" }).click();
  await reader.getByRole("button", { name: "Laughs" }).click();
  await expect(reader.locator("article")).toContainText(joke);
  await reader.getByRole("button", { name: "Bookmarks" }).click();
  await expect(reader.locator("article")).toContainText(joke);
  await reader.reload();
  await reader.getByRole("button", { name: "My Space" }).click();
  await reader.getByRole("button", { name: "Bookmarks" }).click();
  await expect(reader.locator("article")).toContainText(joke);

  await page.reload();
  await page.getByRole("button", { name: "My Space" }).click();
  await page.getByRole("button", { name: "Bookmarks" }).click();
  await expect(page.getByText("Nothing saved yet. Your comedy collection awaits.")).toBeVisible();
  await page.getByRole("button", { name: "Notifications" }).click();
  await expect(page.getByText("Someone replied to your joke.")).toHaveCount(2);
  await expect(page.getByText("The internet thinks you’re funny. Your joke just entered The Pulse.")).toBeVisible();
  await reader.goto(url!);
  await expect(reader.getByRole("heading", { name: "Joke & replies" })).toBeVisible();
  await expect(reader.locator("article")).toContainText("A nested reply.");
  await reader.getByRole("button", { name: "Toggle color mode" }).click();
  await expect(reader.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await reader.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const id = url!.split("/").at(-1)!;
  const moderate = (command: string) => execFileSync(process.execPath, ["scripts/moderate.mjs", command, id], {
    env: { ...process.env, NOBIO_LOCAL_DB: String(info.config.metadata.database) },
  });
  moderate("hide");
  await reader.reload();
  await expect(reader.getByText("This joke is unavailable.")).toBeVisible();
  moderate("restore");
  await reader.reload();
  await expect(reader.locator("article")).toContainText(joke);
  await guest.close();
});

test("cross-origin and unauthenticated mutations are rejected", async ({ request }) => {
  const crossOrigin = await request.post("/api/nobio", {
    headers: { origin: "https://elsewhere.example" }, data: { action: "session" },
  });
  expect(crossOrigin.status()).toBe(403);
  const unauthenticated = await request.post("/api/nobio", {
    headers: { origin: "http://127.0.0.1:3100" }, data: { action: "post", body: "Rejected" },
  });
  expect(unauthenticated.status()).toBe(401);
});

test("language settings and private fallback when country detection is unavailable", async ({ page }) => {
  await page.route("**/api/translate",route => route.fulfill({ status:503,json:{ error:"Translation is unavailable." } }));
  await page.addInitScript(() => {
    if (!localStorage.getItem("nobio-world")) localStorage.setItem("nobio-world",JSON.stringify({language:"en",interfaceVersion:1,automatic:false,version:2}));
    Object.defineProperty(window, "LanguageDetector", { value: {
      availability: async () => "available",
      create: async () => ({ detect:async () => [{ detectedLanguage:"fr",confidence:1 }], destroy() {} }),
    } });
    Object.defineProperty(window, "Translator", { value: {
      availability: async () => "available",
      create: async () => ({ translate: async () => "Isolated translation test output.", destroy() {} }),
    } });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "World activity" }).click();
  const world = page.getByRole("dialog", { name: "World activity" });
  for (const label of ["Countries & regions joined","Total members","Jokes shared","Reactions worldwide"]) await expect(world.getByText(label, { exact: true })).toBeVisible();
  await expect(world.locator(".world-metrics > div")).toHaveCount(4);
  await expect(world.getByRole("table")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(world).not.toBeVisible();

  await page.getByRole("button", { name: "Language and privacy" }).click();
  const settings = page.getByRole("dialog", { name: "Language and privacy" });
  await settings.getByLabel("Application language").selectOption("es");
  await expect(page.locator("html")).toHaveAttribute("lang","es");
  await expect(page.getByRole("navigation").getByRole("button",{name:"Inicio"})).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Actividad mundial"}).click();
  await expect(page.getByRole("dialog",{name:"Actividad mundial"}).getByText("Países y regiones participantes")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button",{name:"Mi espacio"}).click();
  await page.getByRole("button",{name:"Ajustes"}).click();
  await expect(page.getByRole("heading",{name:"Idioma y privacidad"})).toBeVisible();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang","es");
  await page.getByRole("button",{name:"Idioma y privacidad"}).click();
  await page.getByLabel("Idioma de la aplicación").selectOption("en");
  await settings.getByRole("button", { name: "Close Language and privacy" }).click();
  await page.getByRole("button",{name:"My Space"}).click();
  await page.getByRole("button",{name:"Settings",exact:true}).click();
  await expect(page.getByText("Country detection is unavailable.")).toBeVisible();
  await expect(page.getByLabel("Include my country in aggregate activity")).not.toBeChecked();
  await expect(page.getByLabel("Show my detected country on jokes and replies")).toBeDisabled();
  await page.getByRole("button",{name:"Feed",exact:true}).click();
  await expect(page.locator("#compose select")).toHaveCount(0);
  const original = "Voici le texte original du test.";
  await page.getByRole("textbox", { name: "Make a stranger laugh." }).fill(original);
  await page.getByRole("button", { name: "Drop the joke 😂" }).click();
  const originalPost = page.locator("article").filter({ hasText: original });
  const link = await originalPost.locator(".post-meta a").getAttribute("href");
  const post = page.locator("article").filter({has:page.locator(`.post-meta a[href="${link}"]`)});
  await post.getByRole("button", { name: "Replies" }).click();
  await post.getByRole("textbox", { name: "Write a reply" }).fill("My punchline needed a passport.");
  await post.getByRole("button", { name: "Post reply" }).click();
  await expect(post.locator(".comment")).toContainText("Someone somewhere");
  await post.getByRole("button", { name: "Replies" }).click();
  await expect(post.getByText(original, { exact: true })).toBeVisible();
  await post.getByRole("button",{name:"Translate to English"}).click();
  await expect(post.getByTitle("Translated from French")).toBeVisible();
  await post.getByRole("button", { name: "View original" }).click();
  await expect(post.getByText(original, { exact: true })).toBeVisible();
  await post.getByRole("button", { name: "Translate to English" }).click();
  await expect(post.getByText("Isolated translation test output.")).toBeVisible();
  await expect(post.locator(".post-meta")).toContainText("Someone somewhere");
});

// The control is hidden from view until the keyboard reaches it.
async function stopGlobe(dialog: Locator) {
  const motion = dialog.getByRole("button", { name: "Pause motion" });
  await expect(motion).toHaveCount(1);
  expect((await motion.boundingBox())!.width).toBeLessThan(3);
  await dialog.locator("canvas").focus();
  await motion.page().keyboard.press("Tab");
  await expect(motion).toBeFocused();
  expect((await motion.boundingBox())!.width).toBeGreaterThan(40);
  await motion.page().keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: "Resume motion" })).toHaveCount(1);
}

function globePoint(width: number, camera: number[], position: number[], zoom = 1) {
  const radians = Math.PI/180;
  const longitude = (position[0]-camera[0])*radians;
  const latitude = position[1]*radians;
  const pitch = camera[1]*radians;
  const radius = width*.424*zoom;
  return {
    x: width/2+radius*Math.cos(latitude)*Math.sin(longitude),
    y: width/2-radius*(Math.sin(latitude)*Math.cos(pitch)-Math.cos(latitude)*Math.cos(longitude)*Math.sin(pitch)),
  };
}

test("textured country polygons are selectable and the totals are real", async ({ request, page }, info) => {
  const before = await (await request.get("/api/world")).json();
  execFileSync(process.execPath, ["-e", `
    const { DatabaseSync } = require("node:sqlite");
    const db = new DatabaseSync(process.argv[1]);
    const window = Math.floor(Date.now() / 60000) * 60000;
    const time = window - 1000;
    db.prepare("DELETE FROM presence_buckets").run();
    for (let i = 0; i < 18; i++) {
      const key = "isolated-presence-test-" + i;
      db.prepare("INSERT INTO sessions VALUES (?,?)").run(key, window + 86400000);
      db.prepare("INSERT INTO presence(owner,joined,seen,country) VALUES (?,?,?,?)").run(key, time, time, i < 6 ? "DE" : i < 11 ? "BE" : i < 16 ? "AU" : "NZ");
      db.prepare("INSERT INTO presence_buckets(bucket,owner) VALUES (?,?)").run(window - 60000, key);
    }
    const post = db.prepare("INSERT INTO posts(id,owner,body,created,hidden,country,language) VALUES (?,?,?,?,?,?,'en')");
    const old = time - 40 * 86400000;
    for (const [id,owner,country,hidden] of [["de",0,"DE",0],["be",6,"BE",0],["au",11,"AU",0],["hidden",16,"NZ",1],["private",17,null,0]]) post.run("isolated-world-"+id,"isolated-presence-test-"+owner,"World fixture "+id,old,hidden,country);
    const like = db.prepare("INSERT INTO likes(post,owner,first,active,kind) VALUES (?,?,?,?,'heart')");
    for (const [post,owner,active] of [["de",1,1],["de",2,1],["be",1,1],["au",1,0],["hidden",1,1]]) like.run("isolated-world-"+post,"isolated-presence-test-"+owner,time,active);
    // 16 was deleted. 17 was restored, which ends the first session and leaves a token.
    db.prepare("UPDATE sessions SET expires=0 WHERE id IN ('isolated-presence-test-16','isolated-presence-test-17')").run();
    db.prepare("INSERT INTO guest_tokens(token,owner,expires) VALUES ('isolated-token','isolated-presence-test-17',?)").run(window + 86400000);
    db.close();
  `, String(info.config.metadata.database)]);
  const world = await (await request.get("/api/world")).json();
  expect(world).toEqual({
    countries: 3, members: before.members+17, jokes: before.jokes+4, reactions: before.reactions+3,
    regions: ["AU","BE","DE"].map(country => ({ country, jokes: 1 })),
  });
  expect(JSON.stringify(world)).not.toContain("isolated-presence-test");
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto("/");
  await page.getByRole("button", { name: "World activity" }).click();
  const dialog = page.getByRole("dialog", { name: "World activity" });
  await expect(dialog.locator(".world-metrics dd")).toHaveText([world.countries,world.members,world.jokes,world.reactions].map(count => count.toLocaleString("en")));
  await expect(dialog.getByRole("button", { name: "New Zealand" })).toHaveCount(0);
  await expect(dialog.getByText("JustKiddingBro Island is fictional.")).toBeVisible();
  await stopGlobe(dialog);
  const globe = dialog.locator("canvas");
  await expect(globe).toBeVisible();
  await dialog.getByRole("button", { name: "Germany" }).press("Enter");
  await expect(dialog.getByRole("status")).toHaveText("Germany · Jokes: 1");
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await globe.scrollIntoViewIfNeeded();
  const geometry = await (await request.get("/world/geography.json")).json();
  const boundsBefore = (await globe.boundingBox())!;
  const belgium = globePoint(boundsBefore.width,geometry.centers.DE,[4.35,50.85],1.65);
  const hoverX = boundsBefore.x+belgium.x;
  const hoverY = boundsBefore.y+belgium.y;
  await page.mouse.move(hoverX,hoverY);
  await expect(dialog.getByRole("tooltip")).toContainText("Belgium");
  await expect(dialog.getByRole("tooltip")).toContainText("Jokes: 1");

  const tap = await page.context().newCDPSession(page);
  await tap.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x:hoverX,y:hoverY }] });
  await tap.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await tap.detach();
  await expect(dialog.getByRole("status")).toHaveText("Belgium · Jokes: 1");

  await globe.scrollIntoViewIfNeeded();
  const render = () => globe.evaluate(canvas => (canvas as HTMLCanvasElement).toDataURL());
  const initial = await render();
  const bounds = (await globe.boundingBox())!;
  const client = await page.context().newCDPSession(page);
  const y = Math.round(bounds.y+bounds.height/2);
  const x = Math.round(bounds.x+bounds.width/2);
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x,y }] });
  await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x:x+45,y:y+12 }] });
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
  await expect.poll(render).not.toBe(initial);
  const dragged = await render();
  await globe.press("ArrowLeft");
  await expect.poll(render).not.toBe(dragged);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("on-demand comment and reply translation when automatic translation is off", async ({ page, request }) => {
  await page.addInitScript(() => {
    if (!localStorage.getItem("nobio-world")) localStorage.setItem("nobio-world",JSON.stringify({language:"en",interfaceVersion:1,automatic:false,version:2}));
    Object.defineProperty(window, "Translator", { value: undefined });
    Object.defineProperty(window, "LanguageDetector", { value: {
      availability: async () => "available",
      create: async () => ({ detect:async () => [{ detectedLanguage:"fr",confidence:1 }], destroy() {} }),
    } });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("textbox", { name: "Make a stranger laugh." }).fill("Un contexte pour les réponses.");
  await page.getByRole("button", { name: "Drop the joke 😂" }).click();
  const post = page.locator("article").filter({ hasText: "Un contexte pour les réponses." });
  await post.getByRole("button", { name: "Replies" }).click();
  await post.getByRole("textbox", { name: "Write a reply" }).fill("Un commentaire en français.");
  await post.getByRole("button", { name: "Post reply" }).click();
  await post.getByRole("button", { name: "Reply", exact: true }).click();
  await post.getByRole("textbox", { name: "Write a reply" }).fill("Une réponse en français.");
  await post.getByRole("button", { name: "Post reply" }).click();
  await expect(post.getByText("Une réponse en français.")).toBeVisible();

  const nested = page.locator(".comment .comment");
  await expect(nested.getByText("Une réponse en français.")).toBeVisible();
  await nested.getByRole("button",{name:"Translate to English"}).click();
  await page.locator(".thread > .comment > .translation-actions").getByRole("button",{name:"Translate to English"}).click();
  await expect(nested.getByTitle("Translated from French")).toBeVisible();
  await expect(page.locator(".thread > .comment > .translation-actions").getByTitle("Translated from French")).toBeVisible();
  const first = await nested.locator(".reply-text").textContent();
  await nested.getByRole("button", { name: "View original" }).click();
  await expect(nested.getByText("Une réponse en français.")).toBeVisible();
  await nested.getByRole("button", { name: "Translate to English" }).click();
  await expect(nested.locator(".reply-text")).toHaveText(first!);

  const snapshot = await (await request.get("/api/nobio?feed=Latest")).json();
  const entry = snapshot.posts.find((item: { body: string }) => item.body === "Un contexte pour les réponses.");
  const id = entry.comments.find((item: { body: string }) => item.body === "Une réponse en français.").id;
  const data = { target:"en",items:[{ kind:"comment",id }] };
  expect((await request.post("/api/translate",{ data })).status()).toBe(403);
  const cached = await request.post("/api/translate",{ headers:{ origin:"http://127.0.0.1:3100","X-NoBio-Translate":"1" },data });
  expect((await cached.json()).items[0].value).toBe(first);
});

test("world supplies a geographic fallback when Canvas is unavailable", async ({ page }) => {
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
  await page.goto("/");
  await page.getByRole("button", { name: "World activity" }).click();
  await expect(page.getByRole("img", { name: "Static simplified view of Earth" })).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Countries & regions joined")).toBeVisible();
});

test("the flag surface covers countries and disconnected island territories", async ({ page }) => {
  await page.goto("/");
  const samples = await page.evaluate(async () => {
    const codes = await (await fetch("/world/surface-codes.json")).json() as string[];
    const ids = new Image();
    ids.src = "/world/surface-ids.png";
    await ids.decode();
    const mask = document.createElement("canvas");
    mask.width = ids.width;
    mask.height = ids.height;
    const context = mask.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(ids,0,0);
    return [[2.7,28],[-31,0],[101,0],[140.35,-4],[-66.4,18.2],[-177.36,28.2]].map(([lon,lat]) =>
      codes[context.getImageData(Math.floor((lon+180)/360*ids.width),Math.floor((90-lat)/180*ids.height),1,1).data[0]]);
  });
  expect(samples).toEqual(["DZ","","ID","ID","PR","UM"]);
});

test("the globe lights only countries with shared jokes, sends their arrows to the island and refreshes itself", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  let activity: object = { countries: 0, members: 0, jokes: 0, reactions: 0, regions: [] };
  await page.route("**/api/world", route => route.fulfill({ json: activity }));
  await page.goto("/");
  await page.getByRole("button", { name: "World activity" }).click();
  const dialog = page.getByRole("dialog", { name: "World activity" });
  const globe = dialog.locator("canvas");
  await expect(globe).toBeVisible();
  for (const name of ["All Countries","Active Countries"]) await expect(dialog.getByRole("button", { name })).toHaveCount(0);
  await expect(dialog.getByText("JustKiddingBro Island is fictional.", { exact: true })).toBeVisible();
  await stopGlobe(dialog);
  const frame = () => globe.evaluate(element => (element as HTMLCanvasElement).toDataURL());
  await page.clock.runFor(200);
  const empty = await frame();
  await page.clock.runFor(1000);
  expect(await frame()).toBe(empty);

  const beforeZoom = await frame();
  await dialog.getByRole("button", { name: "Zoom in" }).click();
  await page.clock.runFor(200);
  expect(await frame()).not.toEqual(beforeZoom);
  await dialog.getByRole("button", { name: "Zoom out" }).click();
  await page.clock.runFor(200);
  expect(await frame()).toEqual(beforeZoom);

  activity = { countries: 2, members: 1234, jokes: 2, reactions: 5, regions: ["IN","US"].map(country => ({ country, jokes: 1 })) };
  await page.clock.runFor(31000);
  await expect(dialog.locator(".world-metrics dd")).toHaveText(["2","1,234","2","5"]);
  await page.clock.runFor(500);
  await expect.poll(async () => { await page.clock.runFor(50); return frame(); }).not.toBe(empty);
  await dialog.getByRole("button", { name: "India" }).press("Enter");
  await expect(dialog.getByRole("status")).toContainText("India · Jokes: 1");
  await expect(dialog.locator(".globe-caption .country-flag-badge")).toBeVisible();
});

test("world activity fits one screen without scrolling", async ({ page }) => {
  await page.route("**/api/world", route => route.fulfill({ json: { countries: 102, members: 1234567, jokes: 234567, reactions: 9876543, regions: [{ country: "US", jokes: 4 }] } }));
  await page.goto("/");
  await page.getByRole("button", { name: "World activity" }).click();
  const dialog = page.getByRole("dialog", { name: "World activity" });
  await expect(dialog.locator("canvas")).toBeVisible();
  await expect(dialog.getByText("1,234,567")).toBeVisible();
  for (const [width,height] of [[1280,580],[1366,625],[1440,780],[1920,950],[390,664]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => dialog.evaluate(element => element.scrollHeight-element.clientHeight)).toBe(0);
    for (const part of [dialog.getByRole("button", { name: "Close World activity" }),dialog.locator("canvas"),...await dialog.locator(".world-metrics > div").all()]) await expect(part).toBeInViewport({ ratio: 1 });
    expect((await dialog.locator("canvas").boundingBox())!.width).toBeGreaterThan(230);
  }
});

test("authors can revise and remove their joke and recover or export privately", async ({ page, browser }) => {
  await page.goto("/");
  await page.getByRole("textbox",{name:"Make a stranger laugh."}).fill("My to-do list applied for an extension.");
  await page.getByRole("button",{name:"Drop the joke 😂"}).click();
  await expect(page.getByText("Your joke is out in the wild.",{exact:false})).toBeVisible();
  const post=page.locator("article").filter({hasText:"My to-do list applied for an extension."});
  await post.getByLabel("More joke actions").click();
  await post.getByRole("button",{name:"Edit joke"}).click();
  await post.getByRole("textbox",{name:"Edit joke text"}).fill("My to-do list asked for legal representation.");
  await page.getByRole("button",{name:"Save joke"}).click();
  const revised=page.locator("article").filter({hasText:"My to-do list asked for legal representation."});
  await expect(revised).toBeVisible();
  const href=(await revised.locator(".post-meta a").getAttribute("href"))!;
  const id=href.split("/").at(-1)!;
  const meta=await (await page.request.get(href)).text();
  if (process.env.NOBIO_TEST_TARGET === "worker") {
    const image=meta.match(/property="og:image" content="([^"]+)"/)![1];
    expect(image).toContain("/p/"+id+".png?v=");
    // Without Cloudflare's browser this is the general yellow card.
    const picture=await page.request.get(image);
    expect([picture.status(),picture.headers()["content-type"]]).toEqual([200,"image/png"]);
    await page.goto("/card?id="+id);
    await expect(page.locator("canvas[data-ready]")).toBeVisible();
    expect(await page.locator("canvas").evaluate((canvas:HTMLCanvasElement)=>[canvas.width,canvas.height])).toEqual([1200,630]);
    await page.goto("/");
    expect(meta).toContain("My to-do list asked for legal representation.");
    expect(meta).toContain("/p/"+id);
  }
  await page.getByRole("button",{name:"My Space"}).click();
  await page.getByRole("button",{name:"Settings",exact:true}).click();
  await page.getByRole("button",{name:"Generate recovery key"}).click();
  const shown=page.getByRole("textbox",{name:"Your recovery key"});
  const code=await shown.inputValue();
  expect(code).toMatch(/^[a-f0-9]{64}$/);
  await page.context().grantPermissions(["clipboard-read","clipboard-write"]);
  await page.getByRole("button",{name:"Copy key"}).click();
  await expect(page.getByText("Recovery key copied.")).toBeVisible();
  expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(code);
  await expect(shown).toHaveValue("•".repeat(12)+code.slice(-4));

  const restored=await browser.newContext({baseURL:"http://127.0.0.1:3100"});
  const device=await restored.newPage();
  await device.goto("/");
  await device.getByRole("button",{name:"My Space"}).click();
  // A new visitor sees this straight away, without opening Settings.
  await device.getByRole("textbox",{name:"Recovery key"}).fill("0".repeat(64));
  await device.getByRole("button",{name:"Restore guest"}).click();
  await expect(device.getByText("Invalid or expired recovery code.")).toBeVisible();
  await device.getByRole("textbox",{name:"Recovery key"}).fill(code);
  await device.getByRole("button",{name:"Restore guest"}).click();
  await expect(device.getByText("Guest activity restored.",{exact:false})).toBeVisible();
  await device.getByRole("button",{name:"Settings",exact:true}).click();
  const download=device.waitForEvent("download");
  await device.getByRole("button",{name:"Download my data"}).click();
  expect((await download).suggestedFilename()).toBe("nobio-export.json");
  await device.getByRole("button",{name:"Jokes",exact:true}).click();
  await device.locator("article").getByLabel("More joke actions").click();
  await device.getByRole("button",{name:"Delete joke",exact:true}).click();
  await device.getByRole("button",{name:"Confirm delete joke"}).click();
  await expect(device.getByText("Joke deleted.")).toBeVisible();
  expect((await (await device.request.get("/api/nobio?post="+id)).json()).posts.some((item:{id:string})=>item.id===id)).toBe(false);
  await device.getByRole("button",{name:"Settings",exact:true}).click();
  await device.getByRole("textbox",{name:"Type DELETE to delete your guest and its content"}).fill("DELETE");
  await device.getByRole("button",{name:"Delete guest data"}).click();
  await expect(device.getByText("Your guest data was deleted from this instance.")).toBeVisible();
  await restored.close();
});

test("Pulse orders ties, excludes ineligible reactions and respects its rolling windows", async ({ request }, info) => {
  const ids = Array.from({length:8},(_,i)=>"00000000-0000-4000-8000-00000000000"+i);
  execFileSync(process.execPath,["-e",`
    const { DatabaseSync }=require('node:sqlite');
    const db=new DatabaseSync(process.argv[1]); const ids=JSON.parse(process.argv[2]);
    const now=Date.now(), day=86400000;
    const guest=db.prepare("INSERT INTO sessions VALUES (?,?)");
    const post=db.prepare("INSERT INTO posts(id,owner,body,created) VALUES (?,?,?,?)");
    const like=db.prepare("INSERT INTO likes(post,owner,first,active,kind) VALUES (?,?,?,?,?)");
    guest.run("rank-test-author",now+day);
    for(let i=0;i<9;i++) guest.run("rank-test-"+i,now+day);
    ids.forEach((id,i)=>{
      post.run(id,"rank-test-author","Isolated ranking fixture "+i,now-((i===1)?5:10)*day);
      const score=[5,5,4,4,3,3,7,8][i];
      for(let j=0;j<score;j++) like.run(id,"rank-test-"+j,now-(i===6?2*day:i===7?8*day:10000),1,"laugh");
    });
    like.run(ids[2],"rank-test-7",now-1000,1,"clown");
    like.run(ids[2],"rank-test-8",now-1000,0,"laugh");
    db.close();
  `,String(info.config.metadata.database),JSON.stringify(ids)]);
  const result=await (await request.get("/api/nobio")).json();
  const order=(window:string)=>result.pulse[window].map((item:{id:string})=>item.id);
  expect(order("Daily")).toEqual([1,0,2,3,4].map(i=>ids[i]));
  expect(order("Weekly")).toEqual([6,1,0,2,3].map(i=>ids[i]));
  expect(order("All time")).toEqual([7,6,1,0,2].map(i=>ids[i]));
});

test("compact yellow masthead keeps the composer in reach on desktop and mobile", async ({ page }) => {
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({width,height:800});
    await page.goto("/");
    const masthead = page.locator(".masthead");
    const composer = page.locator("#compose");
    await expect(masthead).toHaveCSS("background-color","rgb(255, 223, 89)");
    await expect(masthead.getByRole("link",{name:"JustKiddingBro home"}).locator("img")).toBeVisible();
    await expect(page.locator(".hero, .editorial-slip")).toHaveCount(0);
    expect((await composer.boundingBox())!.y).toBeLessThan(175);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.getByRole("button",{name:"Toggle color mode"}).click();
    await expect(masthead).toHaveCSS("background-color","rgb(255, 223, 89)");
    await expect(page.getByRole("button",{name:"World activity"})).toBeVisible();
  }
});

test("compact feed paginates beneath its filters and renders circular author flags", async ({ page }, info) => {
  await page.addInitScript(() => Object.defineProperty(window,"LanguageDetector",{value:{
    availability:async () => "available",
    create:async () => ({ detect:async () => [{ detectedLanguage:"en",confidence:1 }],destroy() {} }),
  }}));
  expect((await page.request.get("/api/nobio")).ok()).toBe(true);
  const database = info.config.metadata.database as string;
  const { DatabaseSync } = await import("node:sqlite");
  const sql = new DatabaseSync(database);
  const prefix = "compact-feed-fixture-";
  try {
    sql.prepare("insert into sessions(id,expires) values(?,?)").run(prefix,Date.now()+60000);
    const insert = sql.prepare("insert into posts(id,owner,body,created,country,language) values(?,?,?,?,?,?)");
    const now = Date.now();
    for (let index=0; index<15; index++) {
      insert.run(prefix+index,prefix,"My calendar took a personal day. "+index,now-index,index===0 ? "FR" : null,"en");
    }
    await page.setViewportSize({width:1440,height:900});
    await page.goto("/");
    const region=page.getByRole("region",{name:"Comedy Feed"});
    const first=region.locator("article").first();
    await expect(first.getByText("Someone from France")).toBeVisible();
    await expect(first.locator(".author-flag")).toHaveCSS("border-radius","50%");
    await expect(first.locator(".author-flag img")).toHaveAttribute("src","/flags/fr.svg");
    await expect(first.getByRole("button",{name:"Translate to English"})).toHaveCount(0);
    expect((await first.boundingBox())!.height).toBeLessThanOrEqual(130);
    expect(await region.evaluate(element=>element.clientHeight)).toBeGreaterThan(500);
    const initial = await region.locator("article").count();
    expect(initial).toBe(12);
    await region.evaluate(element=>element.scrollTop=element.scrollHeight);
    await expect.poll(()=>region.locator("article").count()).toBeGreaterThan(initial);
    await expect(page.getByRole("button",{name:"Latest",exact:true})).toBeVisible();
    await region.evaluate(element=>element.scrollTop=0);
    await page.screenshot({path:info.outputPath("compact-desktop.png")});
    await page.setViewportSize({width:390,height:844});
    await expect(first.getByRole("button",{name:"Heart",exact:true})).toHaveCSS("min-height","44px");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
    await page.getByRole("button",{name:"Toggle color mode"}).click();
    await page.screenshot({path:info.outputPath("compact-mobile-dark.png")});
  } finally {
    sql.prepare("delete from posts where id like ?").run(prefix+"%");
    sql.prepare("delete from sessions where id=?").run(prefix);
    sql.close();
  }
});
