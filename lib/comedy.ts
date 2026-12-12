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

// For visitors. Our own scheduled stories may be longer. Replies stay at 400 characters.
export const jokeLimit = 250;
