export const languages = {
  ar: "Arabic", bn: "Bengali", zh: "Chinese", nl: "Dutch", en: "English", fr: "French",
  de: "German", hi: "Hindi", id: "Indonesian", it: "Italian", ja: "Japanese", ko: "Korean",
  fa: "Persian", pl: "Polish", pt: "Portuguese", ru: "Russian", es: "Spanish", sv: "Swedish",
  ta: "Tamil", th: "Thai", tr: "Turkish", uk: "Ukrainian", ur: "Urdu", vi: "Vietnamese",
} as const;
export type Language = keyof typeof languages;
export const isLanguage = (value: unknown): value is Language => typeof value === "string" && Object.hasOwn(languages, value);

// ISO 3166-1 alpha-2 selection. A country can be disclosed only with consent.
const codes = "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(" ");
const regions = new Intl.DisplayNames(["en"], { type: "region" });
export const countries = codes.map(code => ({ code, name: regions.of(code) ?? code })).sort((a,b) => a.name.localeCompare(b.name));
export const isCountry = (value: unknown): value is string => typeof value === "string" && codes.includes(value);
export function countryName(code: string, locale = "en") {
  if (locale === "en") return code === "TR" ? "Turkey" : code === "US" ? "USA" : regions.of(code) ?? code;
  return new Intl.DisplayNames([locale],{ type:"region" }).of(code) ?? code;
}

// `jokes` counts visible jokes that publicly say "Someone from" the country. Presence stays rounded and hidden below the threshold.
export type RegionActivity = { country: string; jokes: number; active: number | null; joins: number | null };
// Visible replies from one country to another country's jokes, where both labels are already public.
export type CountryLink = { from: string; to: string };
export type WorldActivity = { asOf: number; active: number | null; activeCountries: number; jokes?: number | null; laughs?: number | null; regions: RegionActivity[]; links: CountryLink[] };
export const presenceThreshold = 5;
export const presenceBucket = 60 * 1000;
export const day = 24 * 60 * 60 * 1000;
export function publishedCount(count: number) {
  return count >= presenceThreshold ? Math.floor(count / presenceThreshold) * presenceThreshold : null;
}

export function authorIdentity(value: unknown, locale = "en") {
  const country = isCountry(value) ? value : null;
  if (!country) return { country, label: "Someone somewhere" };
  const name = countryName(country,locale);
  return { country, label: "Someone from "+name };
}
