"use client";

import { useEffect, useRef } from "react";
import { drawJokeCard } from "../../lib/joke-card";
import type { Snapshot } from "../../lib/model";

export function CardPage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("id");
    if (!id) return;
    void (async () => {
      const { posts } = await (await fetch("/api/nobio?"+new URLSearchParams({ post:id }))).json() as Snapshot;
      const joke = posts.find(post => post.id === id);
      if (!joke || !canvas.current) return;
      await drawJokeCard(canvas.current,joke,"wide",text => text,"en");
      canvas.current.dataset.ready = "";
    })();
  },[]);
  return <canvas ref={canvas} style={{ position:"fixed",top:0,left:0,width:1200,height:630 }} />;
}
