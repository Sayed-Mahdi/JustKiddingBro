// Writes the SQL that queues the curated posts in content/originals.txt. The first 20 went out together. The rest follow one every five minutes,
// the first of them five minutes from now. Running it again changes nothing already queued, and text that is already in the app is skipped.
// 001 stands for the world, for jokes tied to no country.
// Usage: node scripts/schedule-originals.mjs <output.sql>
import { readFileSync, writeFileSync } from "node:fs";

export const together = 20;
export function curated(now = Date.now()) {
  return readFileSync(new URL("../content/originals.txt",import.meta.url),"utf8").split(/^@@ /m).slice(1).map((block,index) => {
    const [head,...lines] = block.split("\n");
    const [inspired,language] = head.split(" | ");
    const [body,english] = lines.join("\n").split("\n--\n").map(text => text.trim());
    if (!/^([A-Z]{2}|001)$/.test(inspired) || !body || language !== "en" && !english) throw new Error("Unreadable joke "+(index+1));
    // The first 20 are one millisecond apart, so the feed keeps the order of the file.
    return { id:"curated-"+String(index+1).padStart(2,"0"),inspired,language,body,english:english ?? null,due:index<together ? now-index : now+(index-together+1)*300000 };
  });
}
if (process.argv[2] && import.meta.filename === process.argv[1]) {
  const text = value => value === null ? "NULL" : "'"+value.replaceAll("'","''")+"'";
  writeFileSync(process.argv[2],curated().slice(together).map(({ id,body,language,english,inspired,due }) =>
    `INSERT OR IGNORE INTO original_posts(id,body,language,english,inspired,due) SELECT ${[id,body,language,english,inspired].map(text).join(",")},${due} WHERE NOT EXISTS(SELECT 1 FROM posts WHERE lower(trim(body))=lower(${text(body)})) AND NOT EXISTS(SELECT 1 FROM original_posts WHERE body=${text(body)});`).join("\n")+"\n");
}
