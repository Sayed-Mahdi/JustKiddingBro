// Writes the SQL that queues content/starter-comments.txt, each with its own time. Running it again changes nothing already queued.
// Usage: node scripts/schedule-starters.mjs <output.sql> [minutes until the first one]
import { readFileSync, writeFileSync } from "node:fs";

const jokes = {
  ticket:"5bf7a186-1f26-4620-bafc-aa672b54ddc8",father:"1d5cbf2e-2918-4304-bd35-f06227aa524f",wifi:"37d0918c-aa9c-4cf0-b209-8cc05c49f3a5",
  late:"e88bc168-bd9b-41cc-a2a2-3c0f5f95bb34",bag:"67471779-2df7-481d-8e97-f564908930ea",dress:"753ba5d2-d9f2-447e-baf5-51e0e468cc7a",
  million:"938e2467-5e2c-4404-a0d2-fa30253b0cf9",neighbors:"e1aebf8c-43bc-4caa-8b59-2323c5bb83ca",ninety:"036f110a-7750-4b49-9d6f-da41ad3dad6c",
  election:"474a4a86-ac67-41ce-b4dc-437a0335b5e3",lunch:"592a53cd-1411-405f-b4cc-fc647e224837",antivirus:"bdd87a0c-04a2-432f-8323-ad2bf0378c4b",
  whoate:"9cfe488b-c092-4cf5-a2c4-80b9a50b835d",wantdie:"a76d26af-8039-4515-8f07-f4d3935df03b",
};
// Minutes from the first comment: every 2 minutes for comments 1 to 10, every 3 for 11 to 20, then 4, 5 and 6.
export const minuteOf = index => index ? minuteOf(index-1)+2+Math.floor(index/10) : 0;
export function starters() {
  return readFileSync(new URL("../content/starter-comments.txt",import.meta.url),"utf8").split(/^@@ /m).slice(1).map((block,index) => {
    const [head,...lines] = block.split("\n");
    const [joke,language,region] = head.split(" | ");
    const [body,english] = lines.join("\n").split("\n--\n").map(text => text.trim());
    if (!jokes[joke] || !body || language !== "en" && !english) throw new Error("Unreadable starter "+(index+1));
    return { id:"starter-"+String(index+1).padStart(2,"0"),joke,post:jokes[joke],language,region,body,english:english ?? null };
  });
}
if (process.argv[2]) {
  const first = Date.now()+Number(process.argv[3] ?? 3)*60000;
  const text = value => value === null ? "NULL" : "'"+value.replaceAll("'","''")+"'";
  writeFileSync(process.argv[2],starters().map(({ id,post,body,language,english },index) =>
    `INSERT OR IGNORE INTO starter_comments(id,post,body,language,english,due) VALUES (${[id,post,body,language,english].map(text).join(",")},${first+minuteOf(index)*60000});`).join("\n")+"\n");
}
