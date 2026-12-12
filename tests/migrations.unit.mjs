import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

test("adding the heart keeps every stored reaction and its totals",()=>{
  const db=new DatabaseSync(":memory:");
  const run=name=>db.exec("BEGIN;"+readFileSync(new URL("../migrations/"+name,import.meta.url),"utf8")+";COMMIT;");
  db.exec("PRAGMA foreign_keys=ON");
  run("0001_initial.sql");
  db.exec("INSERT INTO sessions VALUES ('author',1)");
  db.exec("INSERT INTO posts(id,owner,body,created) VALUES ('joke','author','Joke',1)");
  ["laugh","hilarious","dead","tears","clown","relatable"].forEach((kind,index)=>{
    db.prepare("INSERT INTO sessions VALUES (?,1)").run("reader"+index);
    db.prepare("INSERT INTO likes VALUES ('joke',?,?,?,?)").run("reader"+index,100+index,index===1 ? 0 : 1,kind);
  });
  const rows=()=>db.prepare("SELECT * FROM likes ORDER BY owner").all(), totals=()=>({...db.prepare("SELECT laughs,reactions FROM posts").get()});
  const before=[rows(),totals()];
  run("0002_heart_reaction.sql");
  assert.deepEqual([rows(),totals()],before);
  db.exec("UPDATE likes SET kind='heart' WHERE owner='reader4'");
  assert.deepEqual(totals(),{laughs:4,reactions:5});
  db.exec("DELETE FROM likes WHERE owner='reader4'");
  assert.deepEqual(totals(),{laughs:3,reactions:4});
  assert.throws(()=>db.exec("UPDATE likes SET kind='angry'"));
});
