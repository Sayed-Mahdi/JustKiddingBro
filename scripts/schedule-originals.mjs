// Writes the SQL that queues content/originals.txt, each story with its own time. Running it again changes nothing already queued.
// Usage: node scripts/schedule-originals.mjs <output.sql> [minutes until the first one]
import { readFileSync, writeFileSync } from "node:fs";

// Minutes from the first story: every 2 minutes for stories 1 to 10, every 3 for 11 to 20, then 4, 5 and 6.
export const minuteOf = index => index ? minuteOf(index-1)+2+Math.floor(index/10) : 0;
// Four stories of an earlier batch went out before the schedule was stopped, so this one carries on from the fifth place.
export const sent = 4;
export function originals() {
  return readFileSync(new URL("../content/originals.txt",import.meta.url),"utf8").split(/^@@ /m).slice(1).map((block,index) => {
    const [head,...lines] = block.split("\n");
    const [inspired,language] = head.split(" | ");
    const [body,english] = lines.join("\n").split("\n--\n").map(text => text.trim());
    if (!/^[A-Z]{2}$/.test(inspired) || !body || language !== "en" && !english) throw new Error("Unreadable story "+(index+1));
    return { id:"original-"+(index+51),inspired,language,body,english:english ?? null };
  });
}
if (process.argv[2] && import.meta.filename === process.argv[1]) {
  const first = Date.now()+Number(process.argv[3] ?? 3)*60000;
  const text = value => value === null ? "NULL" : "'"+value.replaceAll("'","''")+"'";
  writeFileSync(process.argv[2],originals().map(({ id,body,language,english,inspired },index) =>
    `INSERT OR IGNORE INTO original_posts(id,body,language,english,inspired,due) VALUES (${[id,body,language,english,inspired].map(text).join(",")},${first+(minuteOf(index+sent)-minuteOf(sent))*60000});`).join("\n")+"\n");
}
