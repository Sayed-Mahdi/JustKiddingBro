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
  // "Already in your language" needs the same evidence, or the reader is left with the original.
  return source === target ? written(original) : value.trim() !== original.trim() && written(value);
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
