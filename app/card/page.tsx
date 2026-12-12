import type { Metadata } from "next";
import { CardPage } from "./card";

// Cloudflare's browser takes a picture of this page for link previews. Nothing links here.
export const metadata: Metadata = { robots:{ index:false } };
export default function Page() { return <CardPage />; }
