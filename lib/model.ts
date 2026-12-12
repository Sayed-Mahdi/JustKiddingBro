import type { Reaction } from "./comedy";

export type CachedTranslation = { value: string; source: string; target: string };

export type Comment = { id: string; parent: string | null; body: string; created: number; depth: number; country: string | null; language?: string | null; removed?: boolean; translation?: CachedTranslation };
export type Post = { id: string; body: string; created: number; laughs: number; reactions: number; edited: number | null; comments: Comment[]; challenge: string | null; country: string | null; language: string | null; translation?: CachedTranslation };
export type Pulse = "Daily" | "Weekly" | "All time";
export type Activity = { id: string; post: string; body: string; created: number };
export type CountryPrivacy = { disclose:boolean; aggregate:boolean };
export type Snapshot = {
  localFixtures?: boolean;
  detectedCountry?: string | null;
  countryPrivacy?: CountryPrivacy;
  posts: Post[];
  pulse: Record<Pulse, { id: string; score: number }[]>;
  mine: string[];
  laughed: string[];
  myReactions: Record<string, Reaction>;
  challengeEntries: string[];
  trending: string[];
  received: { id: string; count: number }[];
  appearances: Activity[];
  saved: string[];
  comments: Activity[];
  notifications: Activity[];
  challenge: { id: string; body: string };
  session: boolean;
  recovery: { key: boolean; email: boolean; available: boolean; google?:boolean; hosted?:boolean; captchaSiteKey?:string };
};
