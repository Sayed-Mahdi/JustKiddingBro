"use client";

import { useEffect, useRef } from "react";
import type { CardJoke } from "../../lib/cards";
import { interfaceDirection } from "../../lib/interface-locale";
import { drawJokeCard } from "../../lib/joke-card";
import { loadInterfaceMessages } from "../../lib/load-interface-messages";

export function CardPage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = new URLSearchParams(location.search).get("draw");
    if (!draw) return;
    void (async () => {
      const list = "/api/card?"+new URLSearchParams({ draw });
      const jokes = await (await fetch(list)).json() as CardJoke[];
      const sent: Promise<unknown>[] = [];
      for (const joke of jokes) {
        const language = joke.lang || "en";
        const messages = await loadInterfaceMessages(language);
        document.documentElement.lang = language;
        document.documentElement.dir = interfaceDirection(language);
        await drawJokeCard(canvas.current!,joke,"wide",text => messages[text] ?? text,language);
        const image = await new Promise<Blob | null>(resolve => canvas.current!.toBlob(resolve,"image/png"));
        sent.push(fetch(list+"&version="+joke.version,{ method:"POST",body:image }).catch(() => {}));
      }
      await Promise.all(sent);
      canvas.current!.dataset.ready = "";
    })();
  },[]);
  return <canvas ref={canvas} style={{ position:"fixed",top:0,left:0,width:1200,height:630 }} />;
}
