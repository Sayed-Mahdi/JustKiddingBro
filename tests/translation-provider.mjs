import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:http";

let calls = 0;
const mail = new Map();
createServer(async (request, response) => {
  const url=new URL(request.url,"http://127.0.0.1");
  if (request.method === "GET") {
    if (url.pathname==="/mail") {
      response.setHeader("Content-Type","application/json");
      response.end(JSON.stringify(mail.get(url.searchParams.get("to")) ?? []));
    } else response.end("ready");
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
  if (input.q?.startsWith("fixture slow ")) await delay(5000);
  if (input.q?.startsWith("fixture measured ")) await delay(175);
  response.end(JSON.stringify({
    translatedText: "Isolated provider output " + ++calls,
    detectedLanguage: { language: input.source === "auto" ? "fr" : input.source },
  }));
}).listen(3101,"127.0.0.1");
