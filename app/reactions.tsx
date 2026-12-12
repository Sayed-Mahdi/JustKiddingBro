"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { reactions, type Reaction } from "../lib/comedy";
import { useInterface, useText } from "../lib/i18n";

const choices: Reaction[] = (Object.keys(reactions) as Reaction[]).filter(kind => kind !== "heart");
const holdTime = 450;

// One tap gives a heart. Hovering, holding or the arrow keys open the six emojis.
export function ReactionControl({ reaction, count, disabled, react }: {
  reaction?: Reaction; count: number; disabled: boolean; react: (kind: Reaction) => Promise<void>;
}) {
  const t = useText();
  const { language } = useInterface();
  const [place,setPlace] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const held = useRef(false);
  const describe = useId();
  const open = !!place && !disabled;

  // Fixed to the window, because the feed is a scroll box and would cut the picker off.
  function show() {
    if (disabled || !button.current) return;
    const at = button.current.getBoundingClientRect();
    const width = Math.min(296,innerWidth-16), height = 56;
    const rightToLeft = document.documentElement.dir === "rtl";
    setPlace({ left:Math.max(8,Math.min(innerWidth-width-8,rightToLeft ? at.right-width : at.left)),top:at.top-height-4>8 ? at.top-height-4 : at.bottom+4 });
  }
  const later = (work: () => void, wait: number) => { clearTimeout(timer.current); timer.current = setTimeout(work,wait); };
  const close = () => { clearTimeout(timer.current); setPlace(null); };

  useEffect(() => () => clearTimeout(timer.current),[]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => { if (!box.current?.contains(event.target as Node)) setPlace(null); };
    const moved = () => setPlace(null);
    document.addEventListener("pointerdown",outside);
    document.addEventListener("scroll",moved,true);
    window.addEventListener("resize",moved);
    return () => { document.removeEventListener("pointerdown",outside); document.removeEventListener("scroll",moved,true); window.removeEventListener("resize",moved); };
  },[open]);

  async function choose(kind: Reaction) {
    const typing = picker.current?.contains(document.activeElement);
    close();
    await react(kind);
    if (typing) setTimeout(() => button.current?.focus(),0);
  }
  function press(event: PointerEvent) {
    held.current = false;
    if (event.pointerType !== "mouse") later(() => { held.current = true; show(); },holdTime);
  }
  function keys(event: KeyboardEvent) {
    const items = [...picker.current?.querySelectorAll("button") ?? []];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === "Escape" && open) { event.preventDefault(); close(); button.current?.focus(); }
    else if (at<0 && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      show();
      setTimeout(() => picker.current?.querySelectorAll("button")[Math.max(0,choices.indexOf(reaction ?? "laugh"))]?.focus({ preventScroll:true }),0);
    } else if (at>=0 && ["ArrowLeft","ArrowRight","ArrowUp","ArrowDown","Home","End"].includes(event.key)) {
      event.preventDefault();
      const forward = (event.key === "ArrowRight") !== (document.documentElement.dir === "rtl" && event.key.length>9) || event.key === "ArrowDown";
      items[event.key === "Home" ? 0 : event.key === "End" ? items.length-1 : (at+(forward ? 1 : items.length-1))%items.length].focus();
    }
  }

  return <div className="reaction-control" ref={box} onKeyDown={keys}
    onPointerEnter={event => { if (event.pointerType === "mouse") later(show,140); }}
    onPointerLeave={event => { if (event.pointerType === "mouse") later(() => setPlace(null),260); }}
    onBlur={event => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) close(); }}>
    <button ref={button} className="laugh-action" aria-label={t(reaction ? "Remove reaction" : "Heart")} aria-describedby={describe} aria-haspopup="true" aria-expanded={open}
      aria-pressed={!!reaction} disabled={disabled}
      onPointerDown={press} onPointerUp={event => { if (event.pointerType !== "mouse") clearTimeout(timer.current); }} onPointerCancel={() => clearTimeout(timer.current)}
      onContextMenu={event => { if (held.current || matchMedia("(pointer: coarse)").matches) event.preventDefault(); }}
      onClick={() => {
        // Letting go after a long press must not also count as a tap.
        if (held.current) { held.current = false; return; }
        void choose(reaction ?? "heart");
      }}>
      <span aria-hidden="true">{reaction && reaction !== "heart" ? reactions[reaction].icon :
        <svg viewBox="0 0 24 24" fill={reaction ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M12 20.5 4.3 12.9a5 5 0 0 1 7.1-7.1l.6.6.6-.6a5 5 0 0 1 7.1 7.1z" /></svg>}</span>
      <span className="reaction-count">{count}</span>
      <span id={describe} className="sr-only">{count.toLocaleString(language)} {t(count === 1 ? "reaction" : "reactions")}. {t("Hold or press the down arrow for more reactions.")}</span>
    </button>
    {open && <div className="reaction-picker" role="group" aria-label={t("Comedy reactions")} ref={picker} style={place}>{choices.map(kind =>
      <button key={kind} type="button" aria-label={t(reactions[kind].label)} title={t(reactions[kind].label)} aria-pressed={reaction === kind} onClick={() => void choose(kind)}>{reactions[kind].icon}</button>)}</div>}
  </div>;
}
