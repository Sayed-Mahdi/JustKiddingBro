"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Post } from "../lib/model";

export type FeedKind = "Latest" | "Trending" | "Challenge";
type Page = { posts: Post[]; next: number | null };
type Feed = Page & { kind: FeedKind; asOf: number; error: boolean };

export function useFeedPages(kind: FeedKind | null, language: string | null) {
  const [feed,setFeed] = useState<Feed>();
  const [revision,setRevision] = useState(0);
  const request = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const current = feed?.kind === kind ? feed : undefined;

  const load = useCallback(async (type: FeedKind, offset: number, asOf: number) => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    try {
      const query = new URLSearchParams({ feed:type, offset:String(offset), asOf:String(asOf),...(language ? { translate:language } : {}) });
      const response = await fetch("/api/nobio?"+query,{ signal:controller.signal,cache:"no-store" });
      if (!response.ok) throw new Error("Feed unavailable");
      const page: Page = await response.json();
      if (controller.signal.aborted) return;
      setFeed(previous => {
        const posts = offset && previous?.kind === type ? previous.posts : [];
        const unique = new Map([...posts,...page.posts].map(post => [post.id,post]));
        return { ...page, posts:[...unique.values()], kind:type, asOf, error:false };
      });
    } catch {
      if (!controller.signal.aborted) setFeed(previous => ({
        posts:offset && previous?.kind === type ? previous.posts : [],
        next:offset,kind:type,asOf,error:true,
      }));
    } finally {
      if (request.current === controller) request.current = null;
    }
  },[language]);

  useEffect(() => {
    if (!kind) return;
    if (scroller.current) scroller.current.scrollTop = 0;
    const start = requestAnimationFrame(() => void load(kind,0,Date.now()));
    return () => {
      cancelAnimationFrame(start);
      request.current?.abort();
      request.current = null;
    };
  },[kind,load,revision]);

  useEffect(() => {
    if (!current || current.error || current.next === null || !end.current || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void load(current.kind,current.next!,current.asOf);
    },{ root:scroller.current,rootMargin:"100px" });
    observer.observe(end.current);
    return () => observer.disconnect();
  },[current,load]);

  return {
    current,scroller,end,
    refresh:() => setRevision(value => value+1),
    more:() => {
      if (current?.next != null) void load(current.kind,current.next,current.asOf);
    },
    remove:(id:string) => setFeed(previous => previous && ({ ...previous,posts:previous.posts.filter(post=>post.id!==id) })),
  };
}
