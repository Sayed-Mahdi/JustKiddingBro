import type { Reaction } from "./comedy";

export type CachedTranslation = { value: string; source: string; target: string };

export type Comment = { id: string; parent: string | null; body: string; created: number; depth: number; country: string | null; language?: string | null; removed?: boolean; house?: boolean; translation?: CachedTranslation };
export type Post = { id: string; body: string; created: number; laughs: number; reactions: number; edited: number | null; comments: Comment[]; challenge: string | null; prompt?: string | null; country: string | null; inspired?: string | null; language: string | null; translation?: CachedTranslation };
export type Pulse = "Daily" | "Weekly" | "All time";
export type Activity = { id: string; post: string; body: string; created: number };
export type CountryPrivacy = { disclose:boolean; aggregate:boolean; decided?:boolean };
// A decision about the reader's own content. `open` means it can still be appealed.
export type Decision = { kind: "post" | "comment" | "guest"; id: string; body: string; rule: string | null; created: number; until: number | null; open: boolean; appeal: "open" | "upheld" | "accepted" | null };
export type Snapshot = {
  detectedCountry?: string | null;
  countryPrivacy?: CountryPrivacy;
  posts: Post[];
  pulse: Record<Pulse, { id: string; score: number }[]>;
  mine: string[];
  laughed: string[];
  myReactions: Record<string, Reaction>;
  received: { id: string; count: number }[];
  appearances: Activity[];
  saved: string[];
  comments: Activity[];
  notifications: Activity[];
  decisions: Decision[];
  challenge: { id: string; body: string };
  session: boolean;
  recovery: { key: boolean; email: boolean; google: boolean; available: boolean; googleAvailable: boolean; captchaSiteKey?:string };
};
