import { nativeInterfaceNames } from "./interface-language-names";

export const interfaceLanguages = nativeInterfaceNames;
export type InterfaceLocale = keyof typeof interfaceLanguages;

export function isInterfaceLocale(value: unknown): value is InterfaceLocale {
  return typeof value==="string" && Object.hasOwn(interfaceLanguages,value);
}

export function preferredLocale(values: readonly string[]): InterfaceLocale {
  for (const value of values) {
    const code=value.trim().toLowerCase().split("-")[0];
    if (isInterfaceLocale(code)) return code;
  }
  return "en";
}

export function localeFromHeader(header: string|null): InterfaceLocale {
  const weighted=(header ?? "").split(",").map(value=>{
    const [tag,quality]=value.split(";");
    return {tag,weight:quality ? Number(quality.trim().replace(/^q=/,"")) : 1};
  }).filter(({weight})=>weight>0 && weight<=1);
  return preferredLocale(weighted.sort((a,b)=>b.weight-a.weight).map(({tag})=>tag));
}

// A shared joke opens in the language it was shared in. That lasts for the visit and never replaces the reader's own choice.
export function linkedLocale() {
  const value = location.pathname.startsWith("/p/") ? new URLSearchParams(location.search).get("lang") : null;
  return isInterfaceLocale(value) ? value : undefined;
}

export const interfaceDirection = (locale: InterfaceLocale) => locale==="ar" || locale==="ur" ? "rtl" : "ltr";
