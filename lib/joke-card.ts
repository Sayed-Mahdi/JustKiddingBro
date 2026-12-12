import { brand } from "./brand";
import { authorIdentity } from "./world";

// Drawn in the visitor's browser, which has the fonts for every language and emoji and costs the server nothing.
export type CardFormat = "wide" | "story";
const ink = "#171717";
const font = (weight: number, size: number) => `${weight} ${size}px Arial,"Helvetica Neue","Noto Sans","Noto Sans JP","Noto Sans KR","Noto Sans SC","Noto Sans Arabic","Noto Sans Devanagari","Noto Sans Bengali","Noto Sans Thai","Segoe UI Emoji","Apple Color Emoji","Noto Color Emoji",sans-serif`;

async function picture(source: string) {
  const image = new Image();
  image.src = source;
  await image.decode();
  return image;
}

function wrap(context: CanvasRenderingContext2D, text: string, width: number) {
  const words = new Intl.Segmenter(undefined,{ granularity:"word" });
  const letters = new Intl.Segmenter(undefined,{ granularity:"grapheme" });
  return text.split(/\r?\n/).flatMap(paragraph => {
    const lines: string[] = [];
    let line = "";
    const add = (piece: string) => {
      if (context.measureText(line+piece).width<=width) { line += piece; return true; }
      return false;
    };
    for (const { segment } of words.segment(paragraph)) {
      if (add(segment)) continue;
      if (line.trim()) { lines.push(line.trimEnd()); line = ""; }
      if (!segment.trim() || add(segment)) continue;
      // A single word wider than the card breaks between letters.
      for (const { segment:letter } of letters.segment(segment)) {
        if (!add(letter)) { lines.push(line); line = letter; }
      }
    }
    return [...lines,line.trimEnd()];
  });
}

export async function drawJokeCard(canvas: HTMLCanvasElement, joke: { body: string; country?: string | null; inspired?: string | null }, format: CardFormat, text: (value: string) => string, language: string) {
  const story = format === "story";
  const [width,height] = story ? [1080,1920] : [1200,630];
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const rtl = getComputedStyle(document.documentElement).direction === "rtl";
  const edge = story ? 88 : 48;
  const unit = story ? 1.6 : 1;
  const author = authorIdentity(joke.inspired ?? joke.country,language);
  const origin = author.label.slice("Someone from ".length);
  // A story of our own names the culture it plays with, never a person from there.
  const name = joke.inspired && !author.country ? "JustKiddingBro" : joke.inspired ? text("Inspired by {country}").replace("{country}",origin)
    : author.country ? text("Someone from {country}").replace("{country}",origin) : text(author.label);
  // The app's bundled fonts load on first use, and a canvas does not wait for them.
  const words = [joke.body,...["Think you’re funnier? Prove it.","Someone somewhere","Someone from {country}"].map(text),author.label,name].join(" ");
  await Promise.race([Promise.allSettled([400,600,700].map(weight => document.fonts.load(font(weight,40),words))),new Promise(resolve => setTimeout(resolve,4000))]);
  const [mascot,flag] = await Promise.all([picture("/mascot/laughing.svg"),
    author.country ? picture("/flags/"+author.country.toLowerCase()+".svg").catch(() => null) : null]);
  const side = (size: number, end = false) => rtl !== end ? width-edge-size : edge;

  context.fillStyle = "#ffdf59";
  context.fillRect(0,0,width,height);
  context.fillStyle = ink;
  context.textBaseline = "middle";
  const fit = (value: string, weight: number, size: number, room: number) => {
    context.font = font(weight,size);
    while (size>12 && context.measureText(value).width>room) context.font = font(weight,--size);
  };
  const label = (value: string, x: number, y: number, align: CanvasTextAlign, direction: CanvasDirection = rtl ? "rtl" : "ltr") => {
    context.direction = direction;
    context.textAlign = align;
    context.fillText(value,x,y);
  };
  const start = rtl ? width-edge : edge;

  const mascotSize = story ? 170 : 84;
  const top = story ? 250 : 36;
  context.drawImage(mascot,side(mascotSize,true),top,mascotSize,mascotSize);
  context.font = font(700,story ? 62 : 40);
  label(brand.name,start,top+mascotSize/2,rtl ? "right" : "left","ltr");

  // Instagram covers the lowest part of a Story with its own controls, so the address stays above them.
  const footer = story ? 1450 : 490;
  const boxTop = top+mascotSize+(story ? 50 : 20);
  const boxHeight = footer-boxTop-(story ? 60 : 24);
  const padding = story ? 56 : 30;
  context.fillStyle = "#fff8dd";
  context.fillRect(edge,boxTop,width-edge*2,boxHeight);
  context.lineWidth = 3;
  context.strokeStyle = ink;
  context.strokeRect(edge,boxTop,width-edge*2,boxHeight);

  const room = width-edge*2-padding*2;
  const depth = boxHeight-padding*2;
  let size = story ? 92 : 60;
  let lines: string[];
  for (;; size -= 2) {
    context.font = font(400,size);
    lines = wrap(context,joke.body.trim(),room);
    if (lines.length*size*1.25<=depth || size<=18) break;
  }
  const visible = Math.floor(depth/(size*1.25));
  if (lines.length>visible) lines = [...lines.slice(0,visible-1),lines[visible-1]+"…"];
  context.fillStyle = ink;
  // The first strong letter sets the joke's own direction, whatever language the app is in.
  const first = joke.body.match(/\p{L}/u)?.[0] ?? "";
  const backwards = /[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(first);
  const firstLine = boxTop+boxHeight/2-(lines.length-1)*size*1.25/2;
  lines.forEach((line,index) => label(line,backwards ? width-edge-padding : edge+padding,firstLine+index*size*1.25,backwards ? "right" : "left",backwards ? "rtl" : "ltr"));

  const badge = 42*unit;
  const badgeTop = footer;
  const badgeLeft = side(badge);
  const middle = badgeTop+badge/2;
  context.save();
  context.beginPath();
  context.arc(badgeLeft+badge/2,middle,badge/2,0,Math.PI*2);
  if (flag) {
    context.clip();
    const scale = Math.max(badge/(flag.naturalWidth || 4),badge/(flag.naturalHeight || 3));
    const [w,h] = [(flag.naturalWidth || 4)*scale,(flag.naturalHeight || 3)*scale];
    context.drawImage(flag,badgeLeft+(badge-w)/2,badgeTop+(badge-h)/2,w,h);
  } else {
    context.moveTo(badgeLeft,middle); context.lineTo(badgeLeft+badge,middle);
    context.moveTo(badgeLeft+badge*.7,middle); context.ellipse(badgeLeft+badge/2,middle,badge*.2,badge/2,0,0,Math.PI*2);
  }
  context.restore();
  context.lineWidth = 2;
  if (!flag) context.stroke();
  context.beginPath();
  context.arc(badgeLeft+badge/2,middle,badge/2,0,Math.PI*2);
  context.stroke();
  fit(name,600,Math.round(26*unit),width*(joke.inspired ? .8 : .5));
  label(name,rtl ? badgeLeft-14*unit : badgeLeft+badge+14*unit,middle,rtl ? "right" : "left");

  const invitation = text("Think you’re funnier? Prove it.");
  const bottom = footer+badge+(story ? 72 : 32);
  fit(invitation,700,Math.round(28*unit),width-edge*2);
  label(invitation,start,bottom,rtl ? "right" : "left");
  context.font = font(600,Math.round(22*unit));
  label("justkiddingbro.com",start,bottom+34*unit,rtl ? "right" : "left","ltr");
}

export async function jokeCardFile(joke: { body: string; country?: string | null; inspired?: string | null }, format: CardFormat, text: (value: string) => string, language: string) {
  const canvas = document.createElement("canvas");
  await drawJokeCard(canvas,joke,format,text,language);
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,"image/png"));
  if (!blob) throw new Error("Card unavailable");
  return new File([blob],"justkiddingbro-joke"+(format === "story" ? "-story" : "")+".png",{ type:"image/png" });
}

// Whether this browser's share sheet takes pictures. Some in-app browsers and desktops have none.
export function sharesPictures() {
  try { return typeof navigator.share === "function" && !!navigator.canShare?.({ files:[new File(["x"],"card.png",{ type:"image/png" })] }); } catch { return false; }
}

export function download(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href),1000);
}
