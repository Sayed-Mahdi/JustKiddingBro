"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { interfaceDirection, isInterfaceLocale, linkedLocale, preferredLocale, type InterfaceLocale } from "./interface-locale";
import { loadInterfaceMessages, type InterfaceMessages } from "./load-interface-messages";

const LanguageContext=createContext({
  language:"en" as InterfaceLocale,messages:{} as InterfaceMessages,setLanguage:(_value:InterfaceLocale)=>{void _value;},
});
export const useInterface=()=>useContext(LanguageContext);
export function useText() {
  const {messages}=useInterface();
  return (text:string)=>Object.hasOwn(messages,text) ? messages[text] : text;
}

const reveal=()=>{ delete document.documentElement.dataset.loadingLanguage; };

function rememberLocale(locale: InterfaceLocale) {
  try { localStorage.setItem("jkb-interface-language",locale); } catch {}
}

export function InterfaceLanguage({children,initialLocale,initialMessages}:{
  children:ReactNode; initialLocale:InterfaceLocale; initialMessages:InterfaceMessages;
}) {
  const [current,setCurrent]=useState({language:initialLocale,messages:initialMessages});
  const revision=useRef(0);
  useEffect(()=>{
    let active=true;
    const frame=requestAnimationFrame(()=>{
      const version=revision.current;
      let next:InterfaceLocale=initialLocale;
      const linked=linkedLocale();
      if (linked) next=linked;
      else try {
        const explicit=localStorage.getItem("jkb-interface-language");
        const legacy=JSON.parse(localStorage.getItem("nobio-world") ?? "null");
        next=isInterfaceLocale(explicit) ? explicit :
          legacy?.interfaceVersion===1 && isInterfaceLocale(legacy.language) ? legacy.language :
          navigator.languages.length ? preferredLocale(navigator.languages) : initialLocale;
      } catch {}
      if (next===initialLocale) {
        reveal();
        if (!linked) rememberLocale(next);
        return;
      }
      void loadInterfaceMessages(next).then(messages=>{
        if (!active || revision.current!==version) return;
        setCurrent({language:next,messages});
        if (!linked) rememberLocale(next);
        requestAnimationFrame(reveal);
      }).catch(reveal);
    });
    return ()=>{active=false;cancelAnimationFrame(frame);};
  },[initialLocale]);
  useEffect(()=>{
    document.documentElement.lang=current.language;
    document.documentElement.dir=interfaceDirection(current.language);
  },[current.language]);
  function setLanguage(next:InterfaceLocale) {
    const version=++revision.current;
    void loadInterfaceMessages(next).then(messages=>{
      if (revision.current!==version) return;
      rememberLocale(next);
      // The reader chose for themselves, so the link's language no longer applies.
      if (linkedLocale()) history.replaceState(history.state,"",location.pathname+location.hash);
      setCurrent({language:next,messages});
    }).catch(()=>{});
  }
  return <LanguageContext.Provider value={{...current,setLanguage}}>{children}</LanguageContext.Provider>;
}
