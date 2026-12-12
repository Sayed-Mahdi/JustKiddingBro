import { setTimeout as delay } from "node:timers/promises";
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
