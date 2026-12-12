import { setTimeout as delay } from "node:timers/promises";
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const flaky=new Set();
let calls = 0;
const mail = new Map();
createServer(async (request, response) => {
  const url=new URL(request.url,"http://127.0.0.1");
  if (request.method === "GET") {
    if (url.pathname==="/mail") {
      response.setHeader("Content-Type","application/json");
      response.end(JSON.stringify(mail.get(url.searchParams.get("to")) ?? []));
    } else response.end(url.pathname==="/calls" ? String(calls) : "ready");
    return;
  }
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  if (url.pathname==="/google") {
    // Stands in for Google's token endpoint. The test's code carries what Google would remember about the request.
    const form=new URLSearchParams(Buffer.concat(chunks).toString());
    const { sub,nonce,challenge }=JSON.parse(Buffer.from(form.get("code"),"base64url").toString());
    const proven=createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url")===challenge && form.get("client_secret")==="fixture-secret";
    response.statusCode=proven ? 200 : 400;
    const part=value=>Buffer.from(JSON.stringify(value)).toString("base64url");
    response.end(JSON.stringify(proven ? { id_token:[part({alg:"RS256"}),part({iss:"https://accounts.google.com",aud:form.get("client_id"),exp:Date.now()/1000+600,sub,nonce}),"x"].join(".") } : {}));
    return;
  }
  const input = JSON.parse(Buffer.concat(chunks).toString());
  response.setHeader("Content-Type", "application/json");
  if (url.pathname==="/mail") {
    const recipient=input.to[0];
    mail.set(recipient,[...(mail.get(recipient) ?? []),input.text]);
    response.end("{}");
    return;
  }
  if (input.q?.startsWith("fixture slow ")) await delay(6000);
  if (input.q?.startsWith("fixture measured ")) await delay(175);
  if (input.q?.startsWith("fixture unchanged ")) {
    calls++;
    response.end(JSON.stringify({translatedText:input.q,detectedLanguage:{language:"de"}}));
    return;
  }
  if (input.q?.startsWith("fixture flaky ")) {
    calls++;
    const again=flaky.has(input.q);
    flaky.add(input.q);
    if (!again) response.statusCode=503;
    response.end(JSON.stringify(again ? {translatedText:"Recovered translated card",detectedLanguage:{language:"de"}} : {}));
    return;
  }
  if (input.q?.startsWith("fixture broken ")) {
    calls++;
    response.statusCode=503;
    response.end("{}");
    return;
  }
  calls++;
  const detected=input.source !== "auto" ? input.source : /\b(mi|que)\b/i.test(input.q) ? "es" : /\b(un|une|le|voici)\b/i.test(input.q) ? "fr" : "en";
  response.end(JSON.stringify({
    translatedText: detected === input.target ? input.q : input.q.startsWith("fixture echo ") ? "Isolated translated card" : "Isolated provider output " + calls,
    detectedLanguage: { language: detected },
  }));
}).listen(3101,"127.0.0.1");
