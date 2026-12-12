// Drops unused strings and adds missing ones in English. The unit tests reject leftover English before release.
import { readFileSync, writeFileSync } from "node:fs";
import { interfaceMessageKeys } from "./interface-message-keys.mjs";
import { nativeInterfaceNames } from "../lib/interface-language-names.ts";

const keys=interfaceMessageKeys();
for (const locale of Object.keys(nativeInterfaceNames)) {
  const path=new URL("../lib/interface-messages/"+locale+".json",import.meta.url);
  const current=JSON.parse(readFileSync(path,"utf8"));
  const missing=keys.filter(key=>!current[key]);
  writeFileSync(path,JSON.stringify(Object.fromEntries(keys.map(key=>[key,current[key] ?? key])),null,2)+"\n");
  if (missing.length) console.log(locale,"needs",missing.length,locale==="en" ? "" : missing.join(" | "));
}
