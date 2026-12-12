"use client";

import { useInterface, useText } from "../lib/i18n";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { countryName } from "../lib/world";
import { createGlobeSurface, globeRadius, type Surface } from "../lib/globe-surface";
import { advance, arc, stage, type Connection, type Vector } from "../lib/globe-connections";
import { drawIsland, islandCenter, islandCode } from "../lib/globe-island";
import type { RegionActivity } from "../lib/world";

type Coordinate = [number, number];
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

// A country that only inspired a story of ours says so, and never reads as somebody being there.
export function countrySummary(code: string, regions: RegionActivity[], inspired: RegionActivity[], t: (message:string)=>string, language: string) {
  const region = regions.find(row => row.country === code), story = inspired.find(row => row.country === code);
  const name = countryName(code,language);
  return { name:region || !story ? name : t("Inspired by {country}").replace("{country}",name),
    stats:[...(region || !story ? [t("Jokes")+": "+(region?.jokes ?? 0).toLocaleString(language)] : []),
      ...(story ? [(region ? t("Inspired by {country}").replace("{country}",name) : t("Jokes"))+": "+story.jokes.toLocaleString(language)] : [])].join(" · ") };
}

const flagImages = new Map<string,HTMLImageElement>();
function flagImage(code: string) {
  let image = flagImages.get(code);
  if (!image) {
    image = new window.Image();
    image.src = code === islandCode ? "/mascot/laughing.svg" : "/flags/"+code.toLowerCase()+".svg";
    flagImages.set(code,image);
  }
  return image.complete && image.naturalWidth ? image : null;
}

const none: RegionActivity[] = [];
export default function Globe({ regions, inspired = none, selected, onSelect }: {
  regions: RegionActivity[]; inspired?: RegionActivity[]; selected?: string; onSelect: (country: string) => void;
}) {
  const t = useText();
  const { language } = useInterface();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ready,setReady] = useState(false);
  const [paused,setPaused] = useState(false);
  const [zoom,setZoom] = useState(0);
  const [hover,setHover] = useState<string>();
  const hovered = hover && countrySummary(hover,regions,inspired,t,language);
  const controls = useRef({ regions, inspired, selected, onSelect, paused, zoom });
  const motion = useRef({ lon: 13, lat: 14, holdUntil: 0 });
  useEffect(() => { controls.current = { regions,inspired,selected,onSelect,paused,zoom }; },[regions,inspired,selected,onSelect,paused,zoom]);

  useEffect(() => {
    const element = canvas.current;
    const ctx = element?.getContext("2d");
    if (!element || !ctx) return;
    const context = ctx;
    const target = element;
    let disposed = false;
    let frame = 0;
    let surface: Surface | undefined;
    let hoverPoint: Coordinate | undefined;
    let hoveredCode: string | undefined;
    let drag: { x: number; y: number; moved: boolean } | undefined;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const camera = motion.current;
    let previous = 0;
    let activeKey: string | undefined;
    let sharpness = 1;
    let slow = 0;
    let previousView = "";
    let selectedCode: string | undefined;
    let activeCountries = new Set<string>();
    let storyCountries = new Set<string>();
    let connections: Connection[] = [];
    let storyConnections: Connection[] = [];
    const arcs = new Map<string,Vector[]>();
    // Only runs while the globe moves, so pausing holds every arrow where it is.
    let clock = 0;
    let level = zoomLevels[controls.current.zoom];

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
      return surface?.countryAt(...point,target.clientWidth,new Set([...activeCountries,...storyCountries]));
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
      if (document.hidden) return;
      const elapsed = previous ? Math.min(time-previous,50) : 0;
      previous = time;
      const settings = controls.current;
      const still = media.matches || settings.paused;
      if (!still) clock += elapsed/1000;
      if (!still && !drag && time>camera.holdUntil) camera.lon += elapsed*.0045;
      const wanted = zoomLevels[settings.zoom];
      level = still || Math.abs(wanted-level)<.002 ? wanted : level+(wanted-level)*Math.min(1,elapsed/130);
      if (wanted>1.3) void surface?.sharpen().then(sharper => { if (sharper) previousView = ""; });
      if (selectedCode !== settings.selected) {
        selectedCode = settings.selected;
        const center = selectedCode && data.centers[selectedCode];
        if (center) {
          [camera.lon,camera.lat] = center;
          camera.holdUntil = time+6500;
        }
      }
      const key = settings.regions.map(region => region.country).join(",");
      if (key !== activeKey) {
        // Open facing a country with jokes, unless the visitor has already moved the globe.
        const first = !activeCountries.size && !camera.holdUntil && settings.regions.map(region => data.centers[region.country]).find(Boolean);
        if (first) [camera.lon,camera.lat] = first;
        activeKey = key;
        activeCountries = new Set(key ? key.split(",") : []);
      }
      const stories = settings.inspired.map(region => region.country).join(",");
      if (stories !== [...storyCountries].join(",")) storyCountries = new Set(stories ? stories.split(",") : []);
      const width = target.clientWidth;
      if (!width) return;
      const view = [camera.lon,camera.lat,activeKey,stories,selectedCode,width,still,level,flagImages.size,[...flagImages.values()].filter(image => image.complete).length,document.documentElement.dataset.theme].join("|");
      if (still && view === previousView) return;
      previousView = view;
      // Devices that cannot keep up get fewer pixels rather than a stutter.
      slow = elapsed>34 ? slow+1 : Math.max(0,slow-1);
      if (slow>20 && sharpness>.5) { sharpness -= .25; slow = 0; }
      const scale = Math.min(devicePixelRatio || 1,2)*sharpness;
      const pixels = Math.round(width*scale);
      if (target.width !== pixels || target.height !== pixels) { target.width=pixels; target.height=pixels; }
      context.setTransform(pixels/width,0,0,pixels/width,0,0);
      context.clearRect(0,0,width,width);
      const zoomScale = level;
      const center = width/2, radius = width*globeRadius*zoomScale;
      const lon = camera.lon*rad, lat = camera.lat*rad;
      const a = Math.cos(lon), b = Math.sin(lon), c = Math.cos(lat), d = Math.sin(lat);
      function project([x,y,z]: Vector) {
        const rotated = b*x+a*z;
        const depth = d*y+c*rotated;
        return { x:center+radius*(a*x-b*z), y:center-radius*(c*y-d*rotated), front:depth>0, depth };
      }
      // A raised point stays in view past the horizon until the Earth itself covers it.
      const seen = (point: ReturnType<typeof project>) => point.depth>0 || Math.hypot(point.x-center,point.y-center)>radius;
      if (surface) context.drawImage(surface.draw(pixels,{ longitude:lon,latitude:lat,zoom:zoomScale,selected:selectedCode,active:activeCountries }),0,0,width,width);

      const shown = [...activeCountries].filter(code => data.centers[code]);
      const stored = [...storyCountries].filter(code => data.centers[code] && !activeCountries.has(code));
      const spot = (code: string) => vector(code === islandCode ? islandCenter : data.centers[code]);
      const at = (code: string) => project(spot(code));
      connections = advance(connections,clock,shown,islandCode,code => at(code).depth);
      storyConnections = advance(storyConnections,clock,stored,islandCode,code => at(code).depth);
      const size = Math.max(.85,Math.min(1.25,width/340));
      const yellow = "#ffd94a", outline = "rgba(23,23,23,.5)";
      context.lineCap = context.lineJoin = "round";
      drawIsland(context,project,{ width,size,zoom:level,clock:media.matches ? 0 : clock,mascot:flagImage(islandCode) });
      // Solid arrows come from visitors. Dotted ones come from countries that inspired a story of ours.
      for (const connection of [...storyConnections,...connections]) {
        const dotted = storyConnections.includes(connection);
        const name = connection.from+connection.to;
        if (!arcs.has(name)) arcs.set(name,arc(spot(connection.from),spot(connection.to)));
        const line = arcs.get(name)!;
        const now = media.matches ? { dot:1,reach:1,ripple:null,fade:1 } : stage(connection,clock);
        const from = at(connection.from), to = at(connection.to);
        context.globalAlpha = now.fade;
        if (from.front) {
          context.beginPath(); context.arc(from.x,from.y,3*size*now.dot,0,2*Math.PI);
          context.fillStyle = yellow; context.fill(); context.strokeStyle = outline; context.lineWidth = .8; context.stroke();
        }
        if (now.reach>0 && line.length) {
          const end = now.reach*(line.length-1), whole = Math.floor(end);
          const points = line.slice(0,whole+1);
          if (whole<line.length-1) points.push(line[whole].map((value,axis) => value+(line[whole+1][axis]-value)*(end-whole)) as Vector);
          const flat = points.map(project);
          const route = () => {
            context.beginPath();
            flat.forEach((point,index) => { if (seen(point)) { if (index && seen(flat[index-1])) context.lineTo(point.x,point.y); else context.moveTo(point.x,point.y); } });
            context.stroke();
          };
          if (dotted) context.setLineDash([.1,5*size]);
          context.strokeStyle = outline; context.lineWidth = (dotted ? 3.2 : 2.5)*size; route();
          context.strokeStyle = yellow; context.lineWidth = (dotted ? 2.2 : 1.35)*size; route();
          context.setLineDash([]);
          const tip = flat.at(-1)!, before = flat.at(-3) ?? flat[0];
          if (seen(tip) && now.reach>.03) {
            context.save();
            context.translate(tip.x,tip.y);
            context.rotate(Math.atan2(tip.y-before.y,tip.x-before.x));
            context.beginPath(); context.moveTo(1.5*size,0); context.lineTo(-6*size,-3.1*size); context.lineTo(-4.4*size,0); context.lineTo(-6*size,3.1*size); context.closePath();
            context.strokeStyle = outline; context.lineWidth = .9; context.stroke(); context.fillStyle = yellow; context.fill();
            context.restore();
          }
        }
        if (now.ripple !== null && to.front) {
          for (const delay of [0,.3]) {
            const spread = (now.ripple-delay)/(1-delay);
            if (spread<=0) continue;
            context.globalAlpha = now.fade*.75*(1-spread);
            context.beginPath(); context.ellipse(to.x,to.y,(3+13*spread)*size,(3+13*spread)*size*Math.max(.35,to.depth),Math.atan2(to.y-center,to.x-center)+Math.PI/2,0,2*Math.PI);
            context.strokeStyle = yellow; context.lineWidth = 1.1; context.stroke();
          }
        }
        context.globalAlpha = 1;
      }

      const ends = new Set([...connections,...storyConnections].flatMap(item => [item.from,item.to]));
      const pins = [...new Set([...shown,...stored,...(selectedCode && data.centers[selectedCode] ? [selectedCode] : [])])]
        .map(code => ({ code,...at(code) })).filter(pin => pin.depth>.12).sort((one,two) => one.y-two.y);
      const placed: typeof pins = [];
      for (const pin of [...pins].sort((one,two) => Number(two.code === selectedCode)-Number(one.code === selectedCode) || Number(activeCountries.has(two.code))-Number(activeCountries.has(one.code)) || Number(ends.has(two.code))-Number(ends.has(one.code)))) {
        if (placed.every(other => Math.abs(other.x-pin.x)>27*size || Math.abs(other.y-pin.y)>19*size)) placed.push(pin);
      }
      for (const pin of placed.sort((one,two) => one.y-two.y)) {
        const image = flagImage(pin.code);
        if (!image) continue;
        // Visitors get a flag. A story of ours gets a round badge, so the two never look the same.
        const story = storyCountries.has(pin.code) && !activeCountries.has(pin.code);
        const [w,h,stem,round] = story ? [17*size,17*size,6*size,8.5*size] : [24*size,16*size,9*size,2];
        const left = pin.x-w/2, top = pin.y-stem-h;
        // Near the rim a flag fades out while it is still over the Earth, so none is left floating beside it.
        const inside = (radius-Math.hypot(pin.x-center,top+h/2-center)-h/2)/(10*size);
        const opacity = Math.min(1,(pin.depth-.12)*5,inside);
        if (opacity<=0) continue;
        context.globalAlpha = opacity;
        context.strokeStyle = "#fffdf4"; context.lineWidth = 1.4;
        context.beginPath(); context.moveTo(pin.x,pin.y); context.lineTo(pin.x,pin.y-stem); context.stroke();
        context.save();
        context.beginPath(); context.roundRect(left,top,w,h,round); context.clip();
        const fill = Math.max(w/image.naturalWidth,h/image.naturalHeight);
        context.drawImage(image,left+(w-image.naturalWidth*fill)/2,top+(h-image.naturalHeight*fill)/2,image.naturalWidth*fill,image.naturalHeight*fill);
        context.restore();
        context.beginPath(); context.roundRect(left,top,w,h,round); context.lineWidth = 1.2; context.strokeStyle = pin.code === selectedCode ? yellow : "#fffdf4"; context.stroke();
        context.globalAlpha = 1;
      }
      updateHover();
    }

    void Promise.all([geography(),createGlobeSurface()]).then(([data,renderer]) => {
      if (disposed) { renderer.dispose(); return; }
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
      surface?.dispose();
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
    <canvas ref={canvas} hidden={!ready} tabIndex={ready ? 0 : -1} aria-label={t("Interactive Earth. Drag or use arrow keys to rotate. Select a country on the map.")} />
    {ready && <button type="button" className="globe-motion" aria-pressed={paused} onClick={() => setPaused(!paused)}>{t(paused ? "Resume motion" : "Pause motion")}</button>}
    {ready && <div className="globe-zoom" aria-label={t("Globe zoom")}>
      <button type="button" onClick={() => setZoom(level => level-1)} disabled={zoom === 0} aria-label={t("Zoom out")}>−</button>
      <button type="button" onClick={() => setZoom(level => level+1)} disabled={zoom === zoomLevels.length-1} aria-label={t("Zoom in")}>+</button>
    </div>}
    {hovered && <div className="flag-preview" role="tooltip">
      <strong>{hovered.name}</strong>
      <span>{hovered.stats}</span>
    </div>}
  </div>;
}
