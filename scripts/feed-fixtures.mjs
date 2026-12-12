import { existsSync, readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../lib/dev-database.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const database = fileURLToPath(new URL("../.nobio/d1.sqlite", import.meta.url));
if (process.env.NODE_ENV === "production") {
  throw new Error("Feed fixtures may run only in local development.");
}

const seedFile = new URL("../.local-fixtures/feed.json", import.meta.url);
const fixtureCount = 10;
const ids = Array.from({length:fixtureCount},(_,index) => "fc80b200-2cd0-4ae9-b2f6-"+String(index+1).padStart(12,"0"));
const author = index => "fixture:feed:author:"+index;
const reader = index => "fixture:feed:reader:"+index;
const fixtureSessions = [...ids.map((_,i)=>author(i)),...Array.from({length:14},(_,i)=>reader(i))];
const mode = process.argv[2];

function clean(sql) {
  for (const id of ids) {
    for (const table of ["likes","bookmarks","reports","reply_reports","pulse_entries","comments"]) {
      sql.prepare("DELETE FROM "+table+" WHERE post=?").run(id);
    }
    sql.prepare("DELETE FROM posts WHERE id=?").run(id);
  }
  for (const id of fixtureSessions) sql.prepare("DELETE FROM sessions WHERE id=?").run(id);
}

async function update() {
  if (mode==="cleanup" && !existsSync(database)) return;
  const { store:sql } = openDatabase(database);
  sql.exec("BEGIN IMMEDIATE");
  try {
    if (mode==="cleanup") clean(sql);
    else {
      if (!existsSync(seedFile)) throw new Error("Place the local sample data in .local-fixtures/feed.json before seeding.");
      const {jokes,comments}=JSON.parse(readFileSync(seedFile,"utf8"));
      if (!Array.isArray(jokes) || jokes.length!==fixtureCount || !Array.isArray(comments)) {
        throw new Error("Invalid local feed fixture file.");
      }
      for (const id of fixtureSessions) sql.prepare("INSERT OR IGNORE INTO sessions VALUES (?,0)").run(id);
      const now=Date.now();
      for (const [index,[country,language,body]] of jokes.entries()) {
        const id=ids[index];
        sql.prepare(`INSERT INTO posts(id,owner,body,created,country,language) VALUES (?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET body=excluded.body,created=excluded.created,country=excluded.country,language=excluded.language,hidden=0`)
          .run(id,author(index),body,now-60000-index*45000,country,language);
        for (let count=0;count<12-index;count++) {
          sql.prepare(`INSERT INTO likes(post,owner,first,active,kind) VALUES (?,?,?,1,?)
            ON CONFLICT(post,owner) DO UPDATE SET first=excluded.first,active=1,kind=excluded.kind`)
            .run(id,reader(count),now-30000-count*1000,count%2 ? "laugh" : "hilarious");
        }
      }
      for (const [index,[post,parent,body]] of comments.entries()) {
        sql.prepare("INSERT OR IGNORE INTO comments(id,post,owner,parent,body,created,depth,country) VALUES (?,?,?,?,?,?,?,NULL)")
          .run("fixture:feed:comment:"+index,ids[post],reader(12+index%2),parent===null ? null : "fixture:feed:comment:"+parent,
            body,now-20000+index*1000,parent===null ? 0 : 1);
      }
    }
    sql.exec("COMMIT");
  } catch (error) {
    sql.exec("ROLLBACK");
    throw error;
  } finally { sql.close(); }
  console.log(mode==="cleanup" ? "Removed the ten feed fixtures and their interactions." : "Seeded ten feed fixtures and sample engagement.");
}

if (["seed","cleanup","dev"].includes(mode)) await update();
else throw new Error("Use seed, cleanup or dev.");
if (mode==="dev") {
  const port=process.env.NOBIO_FIXTURE_PORT ?? "3000";
  if (!/^\d{4,5}$/.test(port) || Number(port)>65535) throw new Error("Invalid fixture server port.");
  const next=spawn(process.execPath,["node_modules/next/dist/bin/next","dev","--hostname","127.0.0.1","--port",port],{
    cwd:root,stdio:"inherit",env:{
      ...process.env,NOBIO_LOCAL_DB:database,NOBIO_LOCAL_FIXTURES:"1",
      NOBIO_PUBLIC_URL:"http://127.0.0.1:"+port,
      NOBIO_RECOVERY_MAIL_KEY:"",NOBIO_RECOVERY_TEST_MAIL_URL:"",
    },
  });
  for (const signal of ["SIGINT","SIGTERM"]) process.on(signal,()=>next.kill(signal));
  next.on("exit",code=>{process.exitCode=code??0;});
}
