import type { Vector } from "./globe-connections";

// A made-up home for the jokes, in open ocean well away from any real island.
export const islandCode = "ISLAND";
export const islandName = "JustKiddingBro Island";
export const islandCenter: [number, number] = [-135,8];

type Point = { x: number; y: number; depth: number };
const rad = Math.PI/180;
// An uneven outline, as distances from the middle in degrees.
const shore = Array.from({ length:40 },(_,index) => {
  const angle = index/40*2*Math.PI;
  return { angle,reach:3.1+.5*Math.sin(2*angle+.6)+.28*Math.sin(3*angle+2)+.14*Math.sin(7*angle) };
});
const place = (angle: number, reach: number): Vector => {
  const lon = (islandCenter[0]+reach*1.25*Math.cos(angle)/Math.cos(islandCenter[1]*rad))*rad, lat = (islandCenter[1]+reach*.85*Math.sin(angle))*rad;
  return [Math.cos(lat)*Math.sin(lon),Math.sin(lat),Math.cos(lat)*Math.cos(lon)];
};
// Shallow water, sand, then greenery. Muted to sit beside the satellite picture.
const layers = ([[1.42,"rgba(64,150,158,.42)"],[1.17,"rgba(92,178,172,.6)"],[1,"#d9c795"],[.78,"#56733a"],[.42,"#3d5a2c"]] as const)
  .map(([scale,color]) => ({ color,outline:shore.map(({ angle,reach }) => place(angle,reach*scale)) }));
const trees = [[2.7,1.7],[3.6,2],[.35,2]].map(([angle,reach]) => place(angle,reach));

export function drawIsland(context: CanvasRenderingContext2D, project: (point: Vector) => Point, options: { width: number; size: number; zoom: number; clock: number; mascot: HTMLImageElement | null }) {
  const middle = project(place(0,0));
  if (middle.depth<.1) return;
  const { zoom,clock,mascot } = options, size = options.size*Math.min(1.5,zoom);
  context.save();
  context.globalAlpha = Math.min(1,(middle.depth-.1)*5);
  context.lineCap = context.lineJoin = "round";
  for (const { color,outline } of layers) {
    context.beginPath();
    for (const point of outline) { const { x,y } = project(point); context.lineTo(x,y); }
    context.closePath();
    context.fillStyle = color;
    context.fill();
  }
  for (const [index,tree] of trees.entries()) {
    const { x,y } = project(tree), height = (5.5+index%2)*size, lean = (index === 2 ? 1 : -1)*1.6*size;
    context.beginPath(); context.moveTo(x,y); context.quadraticCurveTo(x,y-height*.6,x+lean,y-height);
    context.strokeStyle = "#6d5233"; context.lineWidth = .9*size; context.stroke();
    context.strokeStyle = "#4b7a34"; context.lineWidth = 1*size;
    for (const [dx,dy] of [[-3.4,1.2],[-2.6,-1.3],[0,-2],[2.6,-1.3],[3.4,1.2]]) {
      context.beginPath(); context.moveTo(x+lean,y-height); context.quadraticCurveTo(x+lean+dx*.5*size,y-height+(dy-1.3)*size,x+lean+dx*size,y-height+dy*size); context.stroke();
    }
  }
  // The flag moves with the globe's own clock, so pausing and reduced motion hold it still.
  const [w,h,pole] = [25*size,17*size,9*size], left = middle.x, top = middle.y-pole-h, steps = 12;
  const wave = (part: number) => Math.sin(part*5-clock*2.2)*1.1*size*part;
  context.strokeStyle = "#fffdf4"; context.lineWidth = 1.5*size;
  context.beginPath(); context.moveTo(left,middle.y); context.lineTo(left,top-1.5*size); context.stroke();
  context.beginPath();
  for (let step=0; step<=steps; step++) context.lineTo(left+w*step/steps,top+wave(step/steps));
  for (let step=steps; step>=0; step--) context.lineTo(left+w*step/steps,top+h+wave(step/steps));
  context.closePath();
  context.fillStyle = "#ffd94a"; context.fill();
  context.strokeStyle = "rgba(23,23,23,.55)"; context.lineWidth = .8; context.stroke();
  if (mascot) context.drawImage(mascot,left+w/2-7.5*size,top+h/2-7.5*size+wave(.5),15*size,15*size);
  if (middle.depth>.35) {
    context.globalAlpha = Math.min(1,(middle.depth-.35)*5);
    context.font = "600 "+Math.round(10.5*Math.min(1.25,size))+"px system-ui, sans-serif";
    context.textAlign = "center"; context.textBaseline = "top"; context.direction = "ltr";
    const below = middle.y+Math.max(...layers[0].outline.map(point => project(point).y-middle.y))+3;
    // Keep the whole name inside the round canvas when the island nears the edge.
    const half = options.width/2, room = Math.sqrt(Math.max(0,half**2-(below+6-half)**2))-context.measureText(islandName).width/2-5;
    const x = room>0 ? Math.max(half-room,Math.min(half+room,middle.x)) : middle.x;
    context.strokeStyle = "rgba(10,20,40,.75)"; context.lineWidth = 3; context.strokeText(islandName,x,below);
    context.fillStyle = "#fffdf4"; context.fillText(islandName,x,below);
  }
  context.restore();
}

// Flies straight from far away, then winds around the island and in to its shore.
export function spiral(from: Vector, to: Vector): Vector[] {
  const dot = Math.max(-1,Math.min(1,from[0]*to[0]+from[1]*to[1]+from[2]*to[2])), distance = Math.acos(dot);
  if (Math.sin(distance)<.001) return [];
  const along = from.map((value,axis) => (value-dot*to[axis])/Math.sin(distance));
  const aside = [to[1]*along[2]-to[2]*along[1],to[2]*along[0]-to[0]*along[2],to[0]*along[1]-to[1]*along[0]];
  const landing = .035;
  return Array.from({ length:141 },(_,index): Vector => {
    const t = index/140, away = landing+(distance-landing)*(1-t)**1.25, turn = 2*Math.PI*1.5*Math.max(0,1-away/Math.min(distance,1.1))**2.1;
    const height = 1+(.02+Math.min(.13,.09*distance)*Math.sin(Math.PI*Math.min(1,t*1.15)))*(1-t**6);
    return to.map((value,axis) => height*(Math.cos(away)*value+Math.sin(away)*(Math.cos(turn)*along[axis]+Math.sin(turn)*aside[axis]))) as Vector;
  });
}
