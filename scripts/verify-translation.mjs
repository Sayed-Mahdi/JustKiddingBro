// Sends fixed sample jokes to the configured provider. Usage: npm run verify:translation -- [reader language | all]
import { registerHooks } from "node:module";

const hooks=registerHooks({resolve:(specifier,context,next)=>next(context.parentURL?.includes("/lib/") && specifier.startsWith("./") && !specifier.endsWith(".ts") ? specifier+".ts" : specifier,context)});
const { providers,translateTexts }=await import("../lib/translation-provider.ts");
hooks.deregister();
const [config]=providers(false).filter(item=>!process.env.VERIFY_ENGINE || item.engine===process.env.VERIFY_ENGINE);
if (!config) {
  console.error("No translation provider is configured. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, or NOBIO_TRANSLATION_URL for a local model.");
  process.exit(2);
}
console.log(`Provider: ${config.engine} at ${new URL(config.endpoint).host}. Languages are detected, not supplied.`);
const samples={
  hi:"मेरी घड़ी भी सोमवार को काम नहीं करती।",de:"Mein Kalender nimmt sich heute frei.",tr:"Çalar saatim bugün izin aldı.",fr:"Mon réveil a posé un jour de congé.",
  ja:"目覚まし時計は今日は休みです。",ar:"أخذ منبهي إجازة اليوم.",es:"Mi despertador se tomó el día libre.",en:"My alarm clock took the day off.",
  pt:"Meu despertador tirou o dia de folga.",ru:"Мой будильник сегодня взял выходной.",ko:"내 알람시계는 오늘 휴가예요.",zh:"我的闹钟今天请假了。",
  ur:"میرا الارم آج چھٹی پر ہے۔",bn:"আমার অ্যালার্ম ঘড়ি আজ ছুটিতে।",th:"นาฬิกาปลุกของฉันลาหยุดวันนี้",vi:"Đồng hồ báo thức của tôi hôm nay nghỉ phép.",
  id:"Jam weker saya hari ini ambil cuti.",it:"La mia sveglia si è presa un giorno libero.",pl:"Mój budzik wziął dziś wolne.",nl:"Mijn wekker heeft vandaag vrij genomen.",
};
const requested=process.argv[2] ?? "en";
const targets=requested==="all" ? Object.keys(samples) : [requested];
let wrong=0;
for (const target of targets) {
  const started=performance.now();
  const results=await translateTexts(config,Object.values(samples),null,target).catch(error=>{ console.error(error.message,error.cause?.code ?? ""); process.exit(1); });
  const problems=[];
  Object.keys(samples).forEach((language,index)=>{
    const result=results[index];
    const text=result.status==="fulfilled" ? `detected ${result.value.source}: ${result.value.value}` : result.reason.message;
    const ok=result.status==="fulfilled" && result.value.source===language;
    if (!ok) problems.push(`${language} ${text}`);
    if (targets.length===1) console.log(ok ? "ok  " : "FAIL",language,text);
  });
  wrong+=problems.length;
  console.log(`${target}: ${results.length-problems.length} of ${results.length} accepted in ${Math.round(performance.now()-started)} ms`,problems.join(" | "));
}
if (wrong) process.exitCode=1;
