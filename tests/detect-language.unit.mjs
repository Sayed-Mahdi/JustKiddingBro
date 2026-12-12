import test from "node:test";
import assert from "node:assert/strict";
import { confidentLanguage,detectLanguage,likelyLanguage,plausibleTranslation } from "../lib/detect-language.ts";

const samples=[
  ["en","My boss said dress for the job you want. I came in pajamas."],["en","I told my wife she was drawing her eyebrows too high. She looked surprised."],
  ["en","lol same bro"],["en","I am on a seafood diet. I see food and eat it."],["en","Adulthood is just googling how to do stuff."],
  ["es","Mi jefe me dijo que tuviera un buen día, así que me fui a casa."],["es","Jajaja igual yo"],["es","No soy vago, estoy en modo ahorro de energía."],
  ["pt","Meu chefe disse para ter um bom dia, então fui para casa."],["fr","Mon réveil a posé un jour de congé."],["fr","mdr trop vrai"],
  ["fr","Je ne suis pas paresseux, je suis en mode économie."],["de","Ich bin nicht faul, ich spare Energie."],["it","Non sono pigro, sono in modalità risparmio energetico."],
  ["nl","Ik ben niet lui, ik sta in de energiebesparende stand."],["id","Bos saya bilang semoga harimu menyenangkan, jadi saya pulang."],
  ["tr","Çalar saatim bugün izin aldı."],["pl","Nie jestem leniwy, oszczędzam energię."],["vi","Sếp bảo chúc một ngày tốt lành nên tôi về nhà."],
  ["ru","Я не ленивый, я в режиме экономии энергии."],["ar","أخذ منبهي إجازة اليوم."],["ur","میرا الارم آج چھٹی پر ہے۔"],["hi","मेरी घड़ी भी सोमवार को काम नहीं करती।"],
  ["bn","আমার ঘড়িও সোমবার কাজ করে না।"],["ja","目覚まし時計は今日は休みです。"],["zh","我的闹钟今天请假了"],["ko","내 알람시계는 오늘 휴가예요."],["th","นาฬิกาปลุกของฉันลาหยุดวันนี้"],
  ["fi","En ole laiska, olen vain virransäästötilassa koko päivän ja yön."],["da","Jeg er ikke doven, jeg er bare i strømsparetilstand hele dagen lang."],
  ["mr","माझे घड्याळ सोमवारी काम करत नाही, मी पण नाही. खूप छान वेळ आहे."],["bg","Аз не съм мързелив, просто съм в режим на пестене на енергия днес."],
  ["sr","Нисам лењ, само сам у режиму уштеде енергије цео дан и ноћ."],["ms","Saya bukan malas, saya cuma dalam mod jimat tenaga sepanjang hari ini."],
  ["ca","No sóc gandul, estic en mode d'estalvi d'energia tot el dia i la nit."],["gl","Non son preguiceiro, estou en modo de aforro de enerxía todo o día."],
];

test("confident detection never contradicts the actual language",()=>{
  for (const [language,text] of samples) {
    const guess=confidentLanguage(text);
    assert.ok(guess===undefined || guess===language,`${language} detected as ${guess}: ${text}`);
  }
  assert.equal(confidentLanguage("😂😂😂"),undefined);
  assert.equal(confidentLanguage(null),undefined);
});

test("distinctive scripts are recognized even in short jokes",()=>{
  for (const [language,text] of samples.filter(([code])=>["ja","zh","ko","th","bn","ur","ru"].includes(code))) {
    assert.equal(confidentLanguage(text),language);
    assert.equal(likelyLanguage(text),language);
  }
});

test("text handed back in the wrong language is rejected",()=>{
  const portuguese="Pedi ao banco um limite maior. Ele respondeu com uma notificação.";
  assert.equal(plausibleTranslation("Banco se recusou a aumentar meu limite. Recebi uma notificação.",portuguese,"pt","hi"),false);
  assert.equal(plausibleTranslation("मैंने बैंक से बड़ी सीमा माँगी। जवाब WhatsApp पर आया।",portuguese,"pt","hi"),true);
  assert.equal(plausibleTranslation(portuguese,portuguese,"pt","es"),false);
  assert.equal(plausibleTranslation("मेरी घड़ी आज छुट्टी पर है।","Mein Kalender","de","en"),false);
  assert.equal(plausibleTranslation("OK","OK","de","en"),true);
  assert.equal(plausibleTranslation("내 알람시계는 오늘 휴가예요.","내 알람시계는 오늘 휴가예요.","hi","hi"),false);
  assert.equal(plausibleTranslation(portuguese,portuguese,"en","en"),true,"an uncertain language is left to the provider");
  assert.equal(plausibleTranslation("The Korean word 오빠 does a lot of work in this very short sentence.","오빠라는 말은 이 짧은 문장에서 정말 많은 일을 한다.","ko","en"),true);
});

test("short jokes are identified by everyday words",()=>{
  for (const [language,text] of Object.entries({en:"why 6 is afraid of 7",es:"Y esa segunda reunión pudo ser un correo.",fr:"Mon réveil a posé un jour de congé.",id:"Jam weker saya hari ini ambil cuti.",
    it:"La mia sveglia si è presa un giorno libero.",pt:"Meu despertador tirou o dia de folga.",nl:"Mijn wekker heeft vandaag vrij genomen.",pl:"Mój budzik wziął dziś wolne.",tr:"Çalar saatim bugün izin aldı.",hi:"मेरी घड़ी भी काम नहीं करती।",ar:"أخذ منبهي إجازة اليوم."})) {
    assert.equal(detectLanguage(text),language,text);
  }
  assert.equal(detectLanguage("bro😂"),"en");
  for (const text of ["mine only opens indoors","I bought a standing desk.","My cat judges me","That was actually funny","Launch check reply: mine only opens indoors."]) assert.equal(detectLanguage(text),"en",text);
});

test("a translation that repeats the original sentence is rejected",()=>{
  const original="bro really said 'trust me' and then googled it in front of me";
  assert.equal(plausibleTranslation(original+". ブラザーは本当に「私を信頼してください」と言って、私の前でそれをググりました。",original,"en","ja"),false);
  assert.equal(plausibleTranslation("ブラザーは「trust me」と言って、私の前でそれをググりました。",original,"en","ja"),true);
});
