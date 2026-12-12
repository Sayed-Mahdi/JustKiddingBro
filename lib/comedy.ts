export const reactions = {
  heart: { icon: "❤️", label: "Heart", eligible: true },
  laugh: { icon: "😂", label: "Made me laugh", eligible: true },
  hilarious: { icon: "🤣", label: "Absolutely hilarious", eligible: true },
  dead: { icon: "💀", label: "I’m dead", eligible: true },
  tears: { icon: "😭", label: "Too funny", eligible: true },
  clown: { icon: "🤡", label: "Clown moment", eligible: false },
  relatable: { icon: "🫠", label: "Painfully relatable", eligible: false },
} as const;
export type Reaction = keyof typeof reactions;
export const isReaction = (value: unknown): value is Reaction => typeof value === "string" && Object.hasOwn(reactions,value);
export const feedFilters = ["Latest","Trending"] as const;
export type FeedFilter = typeof feedFilters[number];

export const pulseWindows = { Daily: 86400000, Weekly: 604800000, "All time": Infinity } as const;
export const eligibleReactionSql = Object.entries(reactions).filter(([,reaction]) => reaction.eligible).map(([key]) => "'" + key + "'").join(",");

export const reactionCount = (count: number) => count + (count === 1 ? " reaction" : " reactions");

// A joke holds up to 250 words. The character cap only stops text without real words. Replies stay at 400 characters.
export const jokeWords = 250, jokeCharacters = 2500;
const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter(undefined,{ granularity:"word" }) : null;
export const countWords = (text: string) => segmenter ? [...segmenter.segment(text)].filter(part => part.isWordLike).length : text.split(/\s+/u).filter(Boolean).length;
