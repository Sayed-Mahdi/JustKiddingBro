import type { InterfaceLocale } from "./interface-locale";

export type InterfaceMessages = Record<string,string>;
const loaders = {
  en:()=>import("./interface-messages/en.json").then(module=>module.default),
  ar:()=>import("./interface-messages/ar.json").then(module=>module.default),
  bn:()=>import("./interface-messages/bn.json").then(module=>module.default),
  de:()=>import("./interface-messages/de.json").then(module=>module.default),
  es:()=>import("./interface-messages/es.json").then(module=>module.default),
  fr:()=>import("./interface-messages/fr.json").then(module=>module.default),
  hi:()=>import("./interface-messages/hi.json").then(module=>module.default),
  id:()=>import("./interface-messages/id.json").then(module=>module.default),
  it:()=>import("./interface-messages/it.json").then(module=>module.default),
  ja:()=>import("./interface-messages/ja.json").then(module=>module.default),
  ko:()=>import("./interface-messages/ko.json").then(module=>module.default),
  nl:()=>import("./interface-messages/nl.json").then(module=>module.default),
  pl:()=>import("./interface-messages/pl.json").then(module=>module.default),
  pt:()=>import("./interface-messages/pt.json").then(module=>module.default),
  ru:()=>import("./interface-messages/ru.json").then(module=>module.default),
  th:()=>import("./interface-messages/th.json").then(module=>module.default),
  tr:()=>import("./interface-messages/tr.json").then(module=>module.default),
  ur:()=>import("./interface-messages/ur.json").then(module=>module.default),
  vi:()=>import("./interface-messages/vi.json").then(module=>module.default),
  zh:()=>import("./interface-messages/zh.json").then(module=>module.default),
} satisfies Record<InterfaceLocale,()=>Promise<InterfaceMessages>>;

export function loadInterfaceMessages(locale: InterfaceLocale): Promise<InterfaceMessages> {
  return loaders[locale]();
}
