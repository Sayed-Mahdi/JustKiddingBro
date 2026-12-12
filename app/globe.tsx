"use client";

import { useInterface, useText } from "../lib/i18n";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { countryName } from "../lib/world";
import { createGlobeSurface } from "../lib/globe-surface";
import type { RegionActivity } from "../lib/world";

type Coordinate = [number, number];
type Vector = [number, number, number];
type Geography = { centers: Record<string, Coordinate> };
const zoomLevels = [1, 1.3, 1.65, 2.1];
const rad = Math.PI / 180;
const vector = ([lon,lat]: Coordinate): Vector => [Math.cos(lat*rad)*Math.sin(lon*rad), Math.sin(lat*rad), Math.cos(lat*rad)*Math.cos(lon*rad)];
let geographyRequest: Promise<Geography> | undefined;
function geography() {
  geographyRequest ??= fetch("/world/geography.json").then(response => {
    if (!response.ok) throw new Error("Map unavailable");
    return response.json() as Promise<Geography>;
  }).catch(error => { geographyRequest = undefined; throw error; });
  return geographyRequest;
}
type FlagRect = [number, number, number, number];
type FlagAtlas = { image: HTMLImageElement; flags: Record<string, FlagRect> };
let flagRequest: Promise<FlagAtlas> | undefined;
function loadFlags() {
  flagRequest ??= Promise.all([
    fetch("/world/flags.json").then(response => {
      if (!response.ok) throw new Error("Flags unavailable");
      return response.json() as Promise<FlagAtlas["flags"]>;
    }),
    (async () => {
      const image = new window.Image();
      image.src = "/world/flags.webp";
      await image.decode();
      return image;
    })(),
  ]).then(([flags,image]) => ({ flags,image })).catch(error => {
    flagRequest = undefined;
    throw error;
  });
  return flagRequest;
}

export function CountryFlag({ code }: { code: string }) {
  const [atlas,setAtlas] = useState<FlagAtlas>();
  useEffect(() => {
    let active = true;
    void loadFlags().then(value => { if (active) setAtlas(value); }).catch(() => {});
    return () => { active = false; };
  },[]);
  const rect = atlas?.flags[code];
  if (!atlas || !rect) return null;
  const [x,y,w,h] = rect;
  const scale = Math.min(28/w,19/h);
  return <span className="country-flag-badge" aria-hidden="true" style={{
    width:w*scale, height:h*scale, backgroundImage:"url('/world/flags.webp')",
    backgroundSize:atlas.image.naturalWidth*scale+"px "+atlas.image.naturalHeight*scale+"px",
    backgroundPosition:-x*scale+"px "+-y*scale+"px",
  }} />;
}

export function countryStats(region: RegionActivity | undefined, t: (message:string)=>string, language: string) {
  if (!region) return t("Not enough activity yet");
  const available = [[region.active,"active"],[region.joins,"joined in 24h"],[region.posts,"jokes in 24h"]] as const;
  return available.flatMap(([count,label]) => count === null ? [] : [count.toLocaleString(language)+"+ "+t(label)]).join(" · ") || t("Not enough activity yet");
}

const grid = [
  ...Array.from({ length: 12 }, (_, i) => Array.from({ length: 61 }, (_, j) => vector([i*30,j*3-90]))),
  ...Array.from({ length: 5 }, (_, i) => Array.from({ length: 121 }, (_, j) => vector([j*3,i*30-60]))),
];
function connection(a: Vector, b: Vector) {
  const angle = Math.acos(Math.max(-1,Math.min(1,a[0]*b[0]+a[1]*b[1]+a[2]*b[2])));
  if (Math.sin(angle) < .001) return [];
  return Array.from({ length: 47 }, (_, index): Vector => {
    const t = index/46;
    const height = 1 + .1*Math.sin(Math.PI*t);
    const first = height*Math.sin((1-t)*angle)/Math.sin(angle);
    const second = height*Math.sin(t*angle)/Math.sin(angle);
    return [first*a[0]+second*b[0],first*a[1]+second*b[1],first*a[2]+second*b[2]];
  });
}

export default function Globe({ regions, activeOnly, selected, onSelect }: {
  regions: RegionActivity[]; activeOnly: boolean; selected?: string; onSelect: (country: string) => void;
}) {
  const t = useText();
  const { language } = useInterface();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready,setReady] = useState(false);
  const [paused,setPaused] = useState(false);
  const [zoom,setZoom] = useState(0);
  const [hover,setHover] = useState<string>();
  const country = regions.find(region => region.country === hover);
  const controls = useRef({ regions, activeOnly, selected, onSelect, paused, zoom });
  const motion = useRef({ lon: 13, lat: 14, holdUntil: 0 });
  useEffect(() => { controls.current = { regions,activeOnly,selected,onSelect,paused,zoom }; },[regions,activeOnly,selected,onSelect,paused,zoom]);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const context = ctx;
    const target = element;
    let disposed = false;
    let frame = 0;
    let surface: Awaited<ReturnType<typeof createGlobeSurface>> | undefined;
    let hoverPoint: Coordinate | undefined;
    let hoveredCode: string | undefined;
    let drag: { x: number; y: number; moved: boolean } | undefined;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const camera = motion.current;
    let previous = 0;
    let activeKey = "";
    let previousView = "";
    let selectedCode: string | undefined;
    let activeCountries = new Set<string>();
    let arcs: Vector[][] = [];

    function move(dx: number, dy: number) {
      camera.lon -= dx;
      camera.lat = Math.max(-75,Math.min(75,camera.lat+dy));
      camera.holdUntil = performance.now()+3000;
    }
    function localPoint(event: PointerEvent): Coordinate {
      const bounds = target.getBoundingClientRect();
      return [event.clientX-bounds.left,event.clientY-bounds.top];
    }
    function countryAt(point: Coordinate) {
      return surface?.countryAt(...point,target.clientWidth,controls.current.activeOnly ? activeCountries : undefined);
    }
    function updateHover() {
      const next = hoverPoint && countryAt(hoverPoint);
      if (next === hoveredCode) return;
      hoveredCode = next;
      target.classList.toggle("flag-hover",Boolean(next));
      setHover(next);
    }
    function leave() {
      hoverPoint = undefined;
      updateHover();
    }
    function down(event: PointerEvent) {
      if (event.button !== 0) return;
      leave();
      drag = { x: event.clientX, y: event.clientY, moved: false };
      target.setPointerCapture(event.pointerId);
    }
    function pointerMove(event: PointerEvent) {
      if (!drag) {
        if (event.pointerType !== "touch") { hoverPoint = localPoint(event); updateHover(); }
        return;
      }
      const dx = event.clientX-drag.x, dy = event.clientY-drag.y;
      if (Math.abs(dx)+Math.abs(dy) > 1) drag.moved = true;
      move(dx*.65,dy*.65);
      drag.x = event.clientX; drag.y = event.clientY;
    }
    function up(event: PointerEvent) {
      if (drag && !drag.moved) {
        const code = countryAt(localPoint(event));
        if (code) controls.current.onSelect(code);
      }
      drag = undefined;
    }
    function cancel() {
      drag = undefined;
      leave();
    }
    function key(event: KeyboardEvent) {
      const direction: Record<string,Coordinate> = { ArrowLeft:[12,0], ArrowRight:[-12,0], ArrowUp:[0,12], ArrowDown:[0,-12] };
      if (event.key in direction) { event.preventDefault(); move(...direction[event.key]); }
    }

    function draw(time: number, data: Geography) {
      if (disposed) return;
      frame = requestAnimationFrame(next => draw(next,data));
      if (document.hidden || time-previous<32) return;
      const elapsed = previous ? Math.min(time-previous,50) : 0;
      previous = time;
      const settings = controls.current;
      const still = media.matches || settings.paused;
      if (!still && !drag && time>camera.holdUntil) camera.lon += elapsed*.0045;
      if (selectedCode !== settings.selected) {
        selectedCode = settings.selected;
        const center = selectedCode && data.centers[selectedCode];
        if (center) {
          [camera.lon,camera.lat] = center;
          camera.holdUntil = time+6500;
        }
      }
      const key = settings.regions.filter(region => region.active !== null).map(region => region.country).join(",");
      if (key !== activeKey) {
        activeKey = key;
        activeCountries = new Set(key ? key.split(",") : []);
        const points = key.split(",").flatMap(code => data.centers[code] ? [vector(data.centers[code])] : []);
        arcs = points.slice(1,7).map(point => connection(points[0],point));
      }
      const width = target.clientWidth;
      if (!width) return;
      const view = [camera.lon,camera.lat,activeKey,selectedCode,width,still,settings.zoom,settings.activeOnly].join("|");
      if (still && view === previousView) return;
      previousView = view;
      const scale = Math.min(devicePixelRatio || 1,2);
      const pixels = Math.round(width*scale);
      if (target.width !== pixels || target.height !== pixels) { target.width=pixels; target.height=pixels; }
      context.setTransform(pixels/width,0,0,pixels/width,0,0);
      context.clearRect(0,0,width,width);
      const zoomScale = zoomLevels[settings.zoom];
      const center = width/2, radius = width*.424*zoomScale;
      const lon = camera.lon*rad, lat = camera.lat*rad;
      const a = Math.cos(lon), b = Math.sin(lon), c = Math.cos(lat), d = Math.sin(lat);
      function project([x,y,z]: Vector) {
        const rotated = b*x+a*z;
        const depth = d*y+c*rotated;
        return { x:center+radius*(a*x-b*z), y:center-radius*(c*y-d*rotated), front:depth>0, depth };
      }
      function path(line: Vector[]) {
        let visible = false;
        for (const point of line) {
          const p=project(point);
          if (p.front) {
            if (visible) context.lineTo(p.x,p.y);
            else context.moveTo(p.x,p.y);
          }
          visible=p.front;
        }
      }
      surface?.draw(context,width,{
        longitude:lon,latitude:lat,zoom:zoomScale,time,still,
        activeOnly:settings.activeOnly,selected:selectedCode,active:activeCountries,
      });
      context.beginPath(); context.arc(center,center,radius,0,2*Math.PI);
      context.strokeStyle="rgba(240,237,218,.28)"; context.lineWidth=.8; context.stroke();
      context.beginPath(); grid.forEach(path); context.strokeStyle="rgba(237,233,213,.075)"; context.lineWidth=.6; context.stroke();
      context.lineWidth=1;
      for (const [index,arc] of arcs.entries()) {
        context.beginPath(); path(arc); context.strokeStyle="rgba(255,223,89,.23)"; context.stroke();
        if (!still && arc.length) {
          const step=Math.floor(time/55+index*13)%arc.length;
          context.beginPath(); path(arc.slice(step,step+7)); context.strokeStyle="#ffdf59"; context.stroke();
        }
      }
      updateHover();
    }

    void Promise.all([geography(),createGlobeSurface()]).then(([data,renderer]) => {
      if (disposed) return;
      surface = renderer;
      frame=requestAnimationFrame(time=>draw(time,data));
      setReady(true);
    }).catch(() => {});
    target.addEventListener("pointerdown",down);
    target.addEventListener("pointermove",pointerMove);
    target.addEventListener("pointerup",up);
    target.addEventListener("pointercancel",cancel);
    target.addEventListener("pointerleave",leave);
    target.addEventListener("keydown",key);
    return () => {
      disposed=true;
      cancelAnimationFrame(frame);
      target.removeEventListener("pointerdown",down);
      target.removeEventListener("pointermove",pointerMove);
      target.removeEventListener("pointerup",up);
      target.removeEventListener("pointercancel",cancel);
      target.removeEventListener("pointerleave",leave);
      target.removeEventListener("keydown",key);
    };
  },[]);

  return <div className="geographic-globe">
    {!ready && <Image src="/world/globe-textured-static.png" width={440} height={440} alt="Static simplified view of Earth" />}
    <canvas ref={canvas} hidden={!ready} tabIndex={ready ? 0 : -1} aria-label={t("Interactive Earth. Drag or use arrow keys to rotate. Select a country on the map or use the activity table.")} />
    {ready && <button type="button" className="globe-motion" aria-pressed={paused} onClick={() => setPaused(!paused)}>{paused ? "Resume motion" : "Pause motion"}</button>}
    {ready && <div className="globe-zoom" aria-label={t("Globe zoom")}>
      <button type="button" onClick={() => setZoom(level => level-1)} disabled={zoom === 0} aria-label={t("Zoom out")}>−</button>
      <button type="button" onClick={() => setZoom(level => level+1)} disabled={zoom === zoomLevels.length-1} aria-label={t("Zoom in")}>+</button>
    </div>}
    {hover && <div className="flag-preview" role="tooltip">
      <strong>{countryName(hover,language)}</strong>
      <span>{countryStats(country,t,language)}</span>
    </div>}
  </div>;
}
