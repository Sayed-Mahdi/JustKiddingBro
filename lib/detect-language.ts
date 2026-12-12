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
