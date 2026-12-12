import { cookies, headers } from "next/headers";
import { interfaceDirection, isInterfaceLocale, localeFromHeader } from "../lib/interface-locale";
import { loadInterfaceMessages } from "../lib/load-interface-messages";
import type { Metadata } from "next";
import "./globals.css";
import { InterfaceLanguage } from "../lib/i18n";
import { brand } from "../lib/brand";

export const metadata: Metadata = {
  title: brand.name + " — " + brand.tagline,
  description: brand.description,
  openGraph: {
    type: "website",
    siteName: brand.name,
    title: brand.name + " — " + brand.tagline,
    description: brand.description,
  },
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const preference=(await cookies()).get("jkb_locale")?.value;
  const initialLocale=isInterfaceLocale(preference) ? preference : localeFromHeader((await headers()).get("accept-language"));
  const messages=await loadInterfaceMessages(initialLocale);
  return <html lang={initialLocale} dir={interfaceDirection(initialLocale)}><body><InterfaceLanguage initialLocale={initialLocale} initialMessages={messages}>{children}</InterfaceLanguage></body></html>;
}
