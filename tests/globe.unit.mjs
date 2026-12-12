import assert from "node:assert/strict";
import test from "node:test";
import { advance,stage } from "../lib/globe-connections.ts";
import { spiral } from "../lib/globe-island.ts";

test("arrows come only from the links given and never exceed three",()=>{
  const links=[{from:"US",to:"ISLAND",flight:4.2},{from:"IN",to:"ISLAND",flight:4.2},{from:"US",to:"IN"},{from:"BR",to:"ISLAND",flight:4.2}];
  assert.deepEqual(advance([],0,[],()=>1),[]);
  let current=[]; const seen=new Set();
  for (let clock=0; clock<200; clock+=.1) {
    current=advance(current,clock,links,()=>1);
    assert.ok(current.length<=3);
    for (const item of current) { assert.ok(links.some(link=>link.from===item.from && link.to===item.to)); seen.add(item.from+item.to); }
  }
  assert.equal(seen.size,4);
  assert.deepEqual(advance(current,200,[],()=>1),[]);
});

test("a spiral starts at the country, winds around and lands at the island",()=>{
  const point=(lon,lat)=>{const [a,b]=[lon,lat].map(value=>value*Math.PI/180); return [Math.cos(b)*Math.sin(a),Math.sin(b),Math.cos(b)*Math.cos(a)];};
  const island=point(-135,8);
  for (const country of [point(-98,39),point(79,22),point(134,-25)]) {
    const line=spiral(country,island), gap=(a,b)=>Math.hypot(...a.map((value,axis)=>value-b[axis]));
    assert.ok(gap(line[0],country)<.03);
    assert.ok(gap(line.at(-1),island)<.05);
    assert.ok(line.every(item=>Math.hypot(...item)>=.999 && Math.hypot(...item)<1.16));
  }
  assert.equal(stage({from:"US",to:"ISLAND",flight:4.2,started:0},3.5).ripple,null);
  assert.ok(stage({from:"US",to:"ISLAND",flight:4.2,started:0},5.5).ripple>0);
});
