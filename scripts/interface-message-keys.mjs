import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";

// The JSON list holds labels that reach t() through a variable, such as tab names and challenge prompts.
export function interfaceMessageKeys() {
  const keys=new Set(JSON.parse(readFileSync(new URL("./interface-dynamic-keys.json",import.meta.url),"utf8")));
  const files=["app/nobio.tsx","app/reactions.tsx","app/decisions.tsx","app/account.tsx","app/share-menu.tsx","app/private-settings.tsx","app/world-controls.tsx","app/globe.tsx","app/recover/page.tsx","lib/turnstile.ts",
    "lib/translation.ts","lib/joke-card.ts","lib/store.ts","lib/moderation.ts","lib/accounts.ts","lib/api.ts","lib/turnstile-server.ts"];
  for (const name of files) {
    const tree=ts.createSourceFile(name,readFileSync(resolve(name),"utf8"),ts.ScriptTarget.Latest,true);
    function literals(node) {
      if (ts.isStringLiteral(node) && node.text.trim()) keys.add(node.text);
      // Traverse output branches, not comparisons used to decide which message to show.
      else if (ts.isConditionalExpression(node)) { literals(node.whenTrue); literals(node.whenFalse); }
    }
    function visit(node) {
      if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && node.arguments?.length) {
        const fn=node.expression.getText(tree);
        if (["t","text","setMessage","setStatus","tell","authFailure","RequestError","Error"].includes(fn)) literals(node.arguments[0]);
        if (fn==="change") node.arguments.slice(1,2).forEach(literals);
      }
      if (ts.isPropertyAssignment(node) && node.name.getText(tree)==="error") literals(node.initializer);
      ts.forEachChild(node,visit);
    }
    visit(tree);
  }
  return [...keys].sort();
}
