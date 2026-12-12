const key=process.env.NOBIO_AZURE_TRANSLATOR_KEY;
if (!key) {
  console.error("NOBIO_AZURE_TRANSLATOR_KEY is required for a live provider check.");
  process.exit(2);
}
const examples={
  hi:"मेरी घड़ी भी सोमवार को काम नहीं करती।",de:"Mein Kalender nimmt sich heute frei.",
  tr:"Çalar saatim bugün izin aldı.",fr:"Mon réveil a posé un jour de congé.",
  ja:"目覚まし時計は今日は休みです。",ar:"أخذ منبهي إجازة اليوم.",es:"Mi despertador se tomó el día libre.",
};
for (const [language,text] of Object.entries(examples)) {
  const start=performance.now();
  try {
    const query=new URLSearchParams({"api-version":"3.0",from:language,to:"en"});
    const headers={"Content-Type":"application/json","Ocp-Apim-Subscription-Key":key};
    if (process.env.NOBIO_AZURE_TRANSLATOR_REGION) headers["Ocp-Apim-Subscription-Region"]=process.env.NOBIO_AZURE_TRANSLATOR_REGION;
    const response=await fetch("https://api.cognitive.microsofttranslator.com/translate?"+query,{
      method:"POST",headers,body:JSON.stringify([{Text:text}]),redirect:"error",signal:AbortSignal.timeout(3500),
    });
    if (!response.ok) throw new Error("Provider HTTP "+response.status);
    const data=await response.json();
    const translation=data[0]?.translations?.[0]?.text;
    if (!translation?.trim() || translation===text) throw new Error("Unexpected translation response");
    console.log(language,Math.round(performance.now()-start)+" ms",translation);
  } catch(error) {
    console.error(language,Math.round(performance.now()-start)+" ms",error.message);
    process.exitCode=1;
  }
}
