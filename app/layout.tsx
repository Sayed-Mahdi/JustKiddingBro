import type { Metadata } from "next";
import "./globals.css";
import { brand } from "../lib/brand";
import { InterfaceLanguage } from "../lib/i18n";
import { interfaceLanguages } from "../lib/interface-locale";
import messages from "../lib/interface-messages/en.json";

const title = brand.name + " — " + brand.tagline;
const headline = "be the reason a stranger laughs today.";
// X prints the title over the bottom of the picture, so its lowest 15% stays empty and the title is only the name.
// Social sites keep a picture by its address, so a new picture needs a new file name. /og.png stays the stand-in for joke cards.
const preview = { url:"/og-home-3.png",width:1200,height:630,alt:brand.name+": "+headline };
export const metadata: Metadata = {
  metadataBase: new URL("https://justkiddingbro.com"),
  title,
  description: brand.description,
  openGraph: { type: "website", siteName: brand.name, title: brand.name, description: brand.description, images: [preview] },
  twitter: { card: "summary_large_image", title: brand.name, description: brand.description, images: [preview] },
};

// The page is static English. Other readers see it once their language has loaded, or after three seconds at worst.
// Static files are served without the Worker, so the page itself sends www and http visitors to the main address.
const chooseLanguage = `(function(d,s){if(/^(www\\.)?justkiddingbro\\.com$/.test(location.hostname)&&location.origin!=="https://justkiddingbro.com")location.replace("https://justkiddingbro.com"+location.pathname+location.search+location.hash);try{var known=${JSON.stringify(Object.keys(interfaceLanguages))},saved=localStorage.getItem("jkb-interface-language"),
old=JSON.parse(localStorage.getItem("nobio-world")||"null"),linked=location.pathname.indexOf("/p/")===0&&new URLSearchParams(location.search).get("lang"),list=[known.indexOf(linked)>=0&&linked,saved,old&&old.interfaceVersion===1&&old.language].concat(navigator.languages||[]),pick="en";
for(var i=0;i<list.length;i++){var code=String(list[i]||"").toLowerCase().split("-")[0];if(known.indexOf(code)>=0){pick=code;break}}
if(localStorage.getItem("nobio-theme")==="dark")d.dataset.theme="dark";
if(pick!=="en"){d.lang=pick;d.dir=pick==="ar"||pick==="ur"?"rtl":"ltr";d.dataset.loadingLanguage="";s(function(){delete d.dataset.loadingLanguage},3000)}}catch(e){}})(document.documentElement,setTimeout)`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en" dir="ltr" suppressHydrationWarning>
    <head><script dangerouslySetInnerHTML={{ __html:chooseLanguage }} /></head>
    <body><InterfaceLanguage initialLocale="en" initialMessages={messages}>{children}</InterfaceLanguage></body></html>;
}
