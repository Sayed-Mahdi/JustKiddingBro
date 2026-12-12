import Image from "next/image";

export function AuthorFlag({ country }: { country: string | null }) {
  return <span className="author-flag" aria-hidden="true">
    {country ? <Image className="author-flag-image" src={"/flags/"+country.toLowerCase()+".svg"} alt="" width={30} height={30} unoptimized /> :
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55">
        <circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>
      </svg>}
  </span>;
}
