import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { interfaceMessageKeys } from "../scripts/interface-message-keys.mjs";
import { nativeInterfaceNames } from "../lib/interface-language-names.ts";

const read=code=>JSON.parse(readFileSync(new URL("../lib/interface-messages/"+code+".json",import.meta.url),"utf8"));
const source=interfaceMessageKeys();
const placeholders=text=>(text.match(/\{[a-zA-Z]+\}/g) ?? []).sort();

for (const locale of Object.keys(nativeInterfaceNames)) test(locale+" interface covers every audited key and preserves placeholders",()=>{
  const dictionary=read(locale);
  assert.deepEqual(Object.keys(dictionary).sort(),source);
  for (const key of source) {
    assert.ok(dictionary[key]?.trim(),locale+" missing "+key);
    assert.deepEqual(placeholders(dictionary[key]),placeholders(key),locale+" placeholders for "+key);
  }
});
