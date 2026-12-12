import type { Metadata } from "next";
import { StaffQueue } from "./queue";

export const metadata: Metadata = { title:"Staff review", robots:{ index:false,follow:false } };
export default function StaffPage() { return <StaffQueue />; }
