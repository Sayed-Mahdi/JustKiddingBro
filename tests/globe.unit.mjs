import assert from "node:assert/strict";
import test from "node:test";
import { advance,connectionLife,stage } from "../lib/globe-connections.ts";

test("active countries take turns sending an arrow to the island",()=>{
  assert.deepEqual(advance([],0,[],"ISLAND",()=>1),[]);
  for (const codes of [["US"],["US","IN"],["US","IN","BR","DE","JP"]]) {
    let current=[]; const order=[];
    for (let clock=0; clock<150; clock+=.05) {
      const next=advance(current,clock,codes,"ISLAND",()=>1);
      if (next.at(-1)!==current.at(-1) && next.length && next.at(-1).started===clock) order.push(next.at(-1).from);
      current=next;
      assert.ok(current.length<=3 && current.every(item=>item.to==="ISLAND" && codes.includes(item.from)));
    }
    assert.deepEqual([...new Set(order)].sort(),[...codes].sort());
    if (codes.length>1) assert.ok(order.every((code,index)=>code!==order[index-1]));
    assert.deepEqual(advance(current,150,[],"ISLAND",()=>1),[]);
  }
});

test("an arrow keeps its original timing: dot, flight, ripple, fade",()=>{
  const at=clock=>stage({from:"US",to:"ISLAND",started:0},clock);
  assert.ok(Math.abs(connectionLife-6.4)<1e-9);
  assert.equal(at(.5).reach,0);
  assert.equal(at(3).ripple,null);
  assert.ok(at(3.2).reach===1 && at(3.2).ripple>0 && at(3.2).fade===1);
  assert.ok(at(5.7).fade<1 && at(5.7).fade>0);
  assert.ok(at(6.4).fade<1e-9);
});
