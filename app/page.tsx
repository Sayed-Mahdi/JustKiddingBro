import NoBio from "./nobio";
export default function Page() { return <NoBio hosted={process.env.NODE_ENV === "production"} fixtures={process.env.NOBIO_LOCAL_FIXTURES === "1"} />; }
