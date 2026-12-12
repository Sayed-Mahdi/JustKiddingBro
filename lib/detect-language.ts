import { francAll } from "franc-min";

const iso3: Record<string,string> = {
  arb:"ar",ben:"bn",cmn:"zh",nld:"nl",eng:"en",fra:"fr",deu:"de",hin:"hi",
  ind:"id",ita:"it",jpn:"ja",kor:"ko",pes:"fa",pol:"pl",por:"pt",rus:"ru",
  spa:"es",swe:"sv",tam:"ta",tha:"th",tur:"tr",ukr:"uk",urd:"ur",vie:"vi",
};

// Writing systems that settle the question even for very short jokes.
function byScript(text: string) {
  if (/\p{Script=Hangul}/u.test(text)) return "ko";
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return "ja";
  if (/\p{Script=Thai}/u.test(text)) return "th";
  if (/\p{Script=Tamil}/u.test(text)) return "ta";
  if (/\p{Script=Bengali}/u.test(text) && !/[ৰৱ]/.test(text)) return "bn";
  if (/\p{Script=Han}{4}/u.test(text)) return "zh";
  if (/[ٹڈڑےں]/.test(text)) return "ur";
  if (/[ыэ]/i.test(text) && !/[іўїєґ]/i.test(text)) return "ru";
  if (/[їєґ]/i.test(text)) return "uk";
  return undefined;
}

const scripts: Record<string,RegExp> = {
  ar:/\p{Script=Arabic}/u, ur:/\p{Script=Arabic}/u, bn:/\p{Script=Bengali}/u, hi:/\p{Script=Devanagari}/u, ja:/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
  ko:/\p{Script=Hangul}/u, ru:/\p{Script=Cyrillic}/u, th:/\p{Script=Thai}/u, zh:/\p{Script=Han}/u,
};

// Catches a provider that hands back the original, or another language, as if it were a translation.
export function plausibleTranslation(value: string, original: string, source: string, target: string) {
  const letters = (text: string) => text.match(/\p{L}/gu) ?? [];
  // Names, "OK" and other fragments carry too little evidence either way.
  if (letters(original).length<12) return true;
  const script = scripts[target] ?? /\p{Script=Latin}/u;
  const share = (text: string, expression: RegExp) => letters(text).filter(letter => expression.test(letter)).length/(letters(text).length || 1);
  const written = (text: string) => {
    if (share(text,script)<.4 || target === "zh" && share(text,/[\p{Script=Hiragana}\p{Script=Katakana}]/u)>.2) return false;
    // A quoted foreign word is fine, so only the reader's own script is judged.
    const found = confidentLanguage(text.replace(/\p{L}/gu,letter => script.test(letter) ? letter : " "));
    return !found || found === target || target === "ja" && found === "zh";
  };
  // Some models repeat a whole sentence of the original next to its translation.
  const repeated = () => original.split(/(?<=[.!?…।۔؟。！？])\s*|\n/u).some(part => letters(part).length>=20 && value.includes(part.replace(/[.!?…।۔؟。！？\s]+$/u,"")));
  // "Already in your language" needs the same evidence, or the reader is left with the original.
  return source === target ? written(original) : value.trim() !== original.trim() && !repeated() && written(value);
}

// Statistical detection confuses close relatives such as Spanish and Catalan or Indonesian and Malay.
const distinctive = new Set(["en","de","fr","tr","vi","pl","hi","ar"]);

// Used to skip provider work, so a wrong answer would leave a joke untranslated.
// Anything uncertain stays unknown and the translation provider identifies it.
export function confidentLanguage(value: unknown) {
  if (typeof value!=="string") return undefined;
  const script=byScript(value);
  if (script) return script;
  const [first,second]=francAll(value);
  const language=first && iso3[first[0]];
  const margin=first && second ? first[1]-second[1] : 1;
  return language && distinctive.has(language) && value.trim().length>=50 && margin>=.12 ? language : undefined;
}

// A best guess for self-hosted and on-device models that cannot identify the source themselves.
export function likelyLanguage(text: string) {
  const script=byScript(text);
  if (script) return script;
  const [first,second]=francAll(text,{only:Object.keys(iso3),minLength:3});
  // A weak lead is usually wrong, and translating from the wrong language produces nonsense.
  return first && (!second || first[1]-second[1]>=.055) ? iso3[first[0]] : undefined;
}

// Everyday words that rarely appear in the other languages listed. Short jokes give letter statistics little to work with.
const everyday: Record<string,string> = {
  en:"the and is my to of i you that it was what why how he she they this with for are have not don't i'm it's at who when said we me on just told only mine your yours our his her him its if or but not no yes can can't could would should will won't did didn't does doesn't do got get had has been were be by from out up down about because then than there their them these those some any all every never always still again after before into over really actually very too same here now my i've i'll you're he's she's that's bought said says think know like want need make made good funny day today people work",
  de:"der die das und ist ich nicht ein eine mein meine mit auch wir sich auf zu hat dem den wie was wenn aber er sie es bin war noch von heute",
  fr:"le la les et est je un une mon ma des du que qui pas dans pour sur il elle nous vous c'est j'ai au avec mais ce sont aujourd'hui m'a a",
  es:"el la los las y es un una mi que de en por con para se no lo pero yo su del como más cuando me qué está hoy al muy le fue ya",
  pt:"o a os as e é um uma meu minha que de em por com para se não mas eu do da no na ele ela você está hoje foi ao muito seu são",
  it:"il lo la i gli le e è un una mio mia che di in per con si non ma io del della al sono ho ha più come anche oggi mi questo perché",
  nl:"de het een en is ik niet mijn met van dat op te voor je zijn heeft er maar wat naar ook aan hij ze wij vandaag heb nog toen dan",
  pl:"i w na nie to się jest z że mój moja do jak ale mi po co o ja mam dziś już tylko był jestem przez czy od go za",
  tr:"ve bir bu ben benim çok için de da ne ama gibi daha var yok değil mi o sonra kadar bugün diye her şey artık hâlâ annem dedi",
  vi:"và là tôi của không có một cho được này với người đã thì mà như hôm nay khi bạn anh em cái rồi nhưng lại đi ở",
  id:"yang dan di saya ini itu tidak untuk dengan aku ada dari ke sudah akan bisa kamu nya lagi hari karena tapi juga gak mau kalau apa",
};
const languagesByWord = new Map<string,string[]>();
for (const [language,words] of Object.entries(everyday)) {
  for (const word of new Set(words.split(" "))) languagesByWord.set(word,[...languagesByWord.get(word) ?? [],language]);
}

// For providers that must be told the source language. Undefined means there is no honest answer.
export function detectLanguage(text: string) {
  const script = byScript(text);
  if (script) return script;
  if (/\p{Script=Devanagari}/u.test(text)) return "hi";
  if (/\p{Script=Arabic}/u.test(text)) return /[پچژگ]/.test(text) ? "fa" : "ar";
  if (/\p{Script=Cyrillic}/u.test(text)) return "ru";
  if (/\p{Script=Han}/u.test(text)) return "zh";
  const confident = confidentLanguage(text);
  if (confident) return confident;
  const words = text.toLowerCase().replace(/’/g,"'").match(/\p{L}[\p{L}\p{M}']*/gu) ?? [];
  const votes = new Map<string,number>();
  for (const word of words) {
    const languages = languagesByWord.get(word) ?? [];
    for (const language of languages) votes.set(language,(votes.get(language) ?? 0)+1/languages.length);
  }
  const [best,second] = [...votes].sort((a,b) => b[1]-a[1]);
  if (best && best[1]>=1 && best[1]>=(second?.[1] ?? 0)*1.3) return best[0];
  // "bro" and "lol" travel in English, and letter statistics are noise at this length.
  return words.join("").length<12 ? "en" : likelyLanguage(text);
}
