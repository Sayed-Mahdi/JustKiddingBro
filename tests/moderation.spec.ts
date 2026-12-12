import { createHmac } from "node:crypto";
import { expect,test } from "@playwright/test";

const origin="http://127.0.0.1:3100";
const headers={origin};
function authenticatorCode() {
  const bits=[..."JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"].map(letter=>"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(letter).toString(2).padStart(5,"0")).join("");
  const counter=Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
  const hash=createHmac("sha1",Buffer.from(bits.match(/.{8}/g)!.map(byte=>parseInt(byte,2)))).update(counter).digest();
  return String((hash.readUInt32BE(hash[19]&15)&0x7fffffff)%1000000).padStart(6,"0");
}

test("a reported reply can be hidden, restored and deleted by its author",async ({browser,request},info)=>{
  const joke="A moderation joke about a very calm pigeon.";
  await request.post("/api/nobio",{headers,data:{action:"session"}});
  const state=await (await request.post("/api/nobio",{headers,data:{action:"post",body:joke,language:"en"}})).json();
  const post=state.mine[0];
  const author=await browser.newContext({baseURL:origin});
  const reader=await browser.newContext({baseURL:origin});
  try {
    const writing=await author.newPage();
    await writing.goto("/p/"+post);
    await writing.getByRole("textbox",{name:"Write a reply"}).fill("A reply that staff should look at.");
    await writing.getByRole("button",{name:"Post reply"}).click();
    await expect(writing.locator(".comment")).toContainText("A reply that staff should look at.");
    const reading=await reader.newPage();
    await reading.goto("/p/"+post);
    const reply=reading.locator(".comment");
    await expect(reply.getByRole("button",{name:"Delete reply"})).toHaveCount(0);
    await reply.getByRole("button",{name:"Report",exact:true}).click();
    await reply.getByRole("combobox",{name:"Reason"}).selectOption("Threats");
    await reply.getByRole("button",{name:"Submit report"}).click();
    await expect(reading.getByText("Report sent for review.")).toBeVisible();

    const staff=await reader.newPage();
    await staff.goto("/staff");
    await staff.getByLabel("Staff key").fill("ab".repeat(32));
    await staff.getByLabel("Six-digit code").fill(authenticatorCode());
    await staff.getByRole("button",{name:"Sign in"}).click();
    const card=staff.locator("article").filter({hasText:"A reply that staff should look at."}).first();
    await expect(card).toContainText("Not shared");
    await expect(card).toContainText(/Guest [a-f0-9]{8}/);
    await expect(card).toContainText("1 report · Threats");
    await expect(card.getByRole("button",{name:"Hide"})).toBeDisabled();
    await card.getByLabel("Reason for this decision").fill("Crosses the line");
    await expect(card.getByRole("button",{name:"Hide"})).toBeDisabled();
    await card.getByLabel("Rule").selectOption("Harassment");
    await card.getByRole("button",{name:"Hide"}).click();
    await expect(card.getByText("Hidden",{exact:true})).toBeVisible();
    await reading.reload();
    await expect(reading.locator(".comment")).toContainText("Reply removed.");
    await expect(reading.getByText("A reply that staff should look at.")).toHaveCount(0);
    await writing.goto("/");
    await writing.getByRole("button",{name:"My Space"}).click();
    await writing.getByRole("button",{name:"Notifications"}).click();
    await expect(writing.getByText("Your reply was removed.")).toBeVisible();
    await writing.getByLabel("Why should we look again?").fill("It was friendly teasing.");
    await writing.screenshot({path:info.outputPath("appeal.png"),fullPage:true});
    await writing.getByRole("button",{name:"Send appeal"}).click();
    await expect(writing.getByText("Appeal sent. We’ll look again.").first()).toBeVisible();
    await staff.reload();
    await expect(staff.getByText("It was friendly teasing.")).toBeVisible();
    await card.getByLabel("Reason for this decision").fill("On reflection, fine");
    await staff.screenshot({path:info.outputPath("staff.png"),fullPage:true});
    await card.getByRole("button",{name:"Restore"}).click();
    await expect(staff.getByText("On reflection, fine",{exact:false}).last()).toBeVisible();
    await writing.reload();
    await writing.getByRole("button",{name:"My Space"}).click();
    await writing.getByRole("button",{name:"Notifications"}).click();
    await expect(writing.getByText("Your appeal was accepted.")).toBeVisible();
    await writing.goto("/p/"+post);
    await writing.getByRole("button",{name:"Delete reply",exact:true}).click();
    await writing.getByRole("button",{name:"Confirm delete reply"}).click();
    await expect(writing.getByText("Reply deleted.")).toBeVisible();
    await expect(writing.locator(".comment")).toContainText("Reply removed.");
  } finally {
    await author.close(); await reader.close();
    await request.post("/api/nobio",{headers,data:{action:"delete-guest",confirm:"DELETE"}});
  }
});

test("repeated and coordinated copies are refused",async ({playwright})=>{
  const guests=await Promise.all(Array.from({length:3},()=>playwright.request.newContext({baseURL:origin})));
  const post=(guest:typeof guests[0],body:string)=>guest.post("/api/nobio",{headers,data:{action:"post",body}});
  try {
    for (const guest of guests) await guest.post("/api/nobio",{headers,data:{action:"session"}});
    expect((await post(guests[0],"Cheap watches for funny people!")).status()).toBe(200);
    expect((await post(guests[0],"cheap watches, for funny people")).status()).toBe(409);
    expect((await post(guests[1],"Cheap watches for funny people")).status()).toBe(200);
    expect((await post(guests[2],"CHEAP WATCHES FOR FUNNY PEOPLE")).status()).toBe(409);
    expect((await post(guests[2],"My watch is cheap, and so am I.")).status()).toBe(200);
  } finally {
    for (const guest of guests) {
      await guest.post("/api/nobio",{headers,data:{action:"delete-guest",confirm:"DELETE"}});
      await guest.dispose();
    }
  }
});
