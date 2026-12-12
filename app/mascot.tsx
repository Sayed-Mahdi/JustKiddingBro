import Image from "next/image";

export type MascotMood = "laughing" | "crying" | "waiting" | "terrible" | "celebrate" | "confused" | "sleeping";

export function Mascot({ mood, size = 64, className }: { mood: MascotMood; size?: number; className?: string }) {
  return <Image src={"/mascot/"+mood+".svg"} alt="" width={size} height={size} className={className} unoptimized />;
}
