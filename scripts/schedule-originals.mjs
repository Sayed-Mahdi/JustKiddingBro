// Writes the SQL that queues the curated jokes in content/originals.txt, all due now. Running it again changes nothing already queued.
// 001 stands for the world, for jokes tied to no country.
// Usage: node scripts/schedule-originals.mjs <output.sql>
import { readFileSync, writeFileSync } from "node:fs";

export function curated(now = Date.now()) {
  return readFileSync(new URL("../content/originals.txt",import.meta.url),"utf8").split(/^@@ /m).slice(1).map((block,index) => {
    const [head,...lines] = block.split("\n");
    const [inspired,language] = head.split(" | ");
    const [body,english] = lines.join("\n").split("\n--\n").map(text => text.trim());
    if (!/^([A-Z]{2}|001)$/.test(inspired) || !body || language !== "en" && !english) throw new Error("Unreadable joke "+(index+1));
    // One millisecond apart, so the feed keeps the order of the file.
    return { id:"curated-"+String(index+1).padStart(2,"0"),inspired,language,body,english:english ?? null,due:now-index };
  });
}
if (process.argv[2] && import.meta.filename === process.argv[1]) {
  const text = value => value === null ? "NULL" : "'"+value.replaceAll("'","''")+"'";
  writeFileSync(process.argv[2],curated().map(({ id,body,language,english,inspired,due }) =>
    `INSERT OR IGNORE INTO original_posts(id,body,language,english,inspired,due) VALUES (${[id,body,language,english,inspired].map(text).join(",")},${due});`).join("\n")+"\n");
}
