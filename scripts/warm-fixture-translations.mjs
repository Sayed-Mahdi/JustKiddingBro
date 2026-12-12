const origin="http://localhost:3000";
const feed=await fetch(origin+"/api/nobio",{signal:AbortSignal.timeout(5000)});
if (!feed.ok) throw new Error("The local fixture feed is unavailable.");
const state=await feed.json();
if (!state.localFixtures) throw new Error("Only the labeled local development fixtures can be warmed.");
const sampleRanked=state.pulse.Daily.filter(({id})=>id.startsWith("fc80b200-2cd0-4ae9-b2f6-"));
const response=await fetch(origin+"/api/translate",{
  method:"POST",headers:{origin,"Content-Type":"application/json","X-NoBio-Translate":"1"},signal:AbortSignal.timeout(20000),
  body:JSON.stringify({target:process.argv[2] ?? "en",items:sampleRanked.map(({id})=>({kind:"post",id}))}),
});
const result=await response.json();
if (!response.ok) throw new Error(result.error);
for (const item of result.items) console.log(item.state,item.source ?? "",item.id);
if (result.items.some(({state})=>state!=="done" && state!=="same")) process.exitCode=1;
