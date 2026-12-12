import NoBio from "./nobio";
export default function Page() { return <NoBio hosted={process.env.NOBIO_BACKEND === "supabase"} fixtures={process.env.NODE_ENV === "development" && process.env.NOBIO_LOCAL_FIXTURES === "1"} />; }
