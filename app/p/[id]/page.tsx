import type { Metadata } from "next";
import { brand } from "../../../lib/brand";
import { JokePage } from "./joke";

// One static page serves every joke. The Worker adds each joke's preview text.
export const metadata: Metadata = { title:"A joke from "+brand.name };
export const generateStaticParams = () => [{ id:"_" }];
export default function Page() { return <JokePage hosted={process.env.NODE_ENV === "production"} fixtures={process.env.NOBIO_LOCAL_FIXTURES === "1"} />; }
