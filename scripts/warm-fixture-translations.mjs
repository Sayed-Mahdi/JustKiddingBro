const origin="http://localhost:3000";
const feed=await fetch(origin+"/api/nobio",{signal:AbortSignal.timeout(5000)});
if (!feed.ok) throw new Error("The local fixture feed is unavailable.");
const state=await feed.json();
if (!state.localFixtures) throw new Error("Only the labeled local development fixtures can be warmed.");
const sampleRanked=state.pulse.Daily.filter(({id})=>id.startsWith("fc80b200-2cd0-4ae9-b2f6-"));
for (const {id} of sampleRanked) {
  const post=state.posts.find(post=>post.id===id);
  if (!post?.language || post.language==="en") continue;
  const params=new URLSearchParams({id,kind:"post",source:post.language,target:"en"});
  const started=performance.now();
  const response=await fetch(origin+"/api/translate?"+params,{
    method:"POST",headers:{origin,"X-NoBio-Translate":"1"},signal:AbortSignal.timeout(6500),
  });
  console.log(post.language,response.status,response.headers.get("x-translation-cache"),Math.round(performance.now()-started)+" ms");
  if (!response.ok) process.exitCode=1;
}
