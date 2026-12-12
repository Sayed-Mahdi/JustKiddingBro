export const brand = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME?.trim().slice(0,40) || "JustKiddingBro",
  secondary: "Seriously unserious.",
  tagline: "No faces. Just funny.",
  description: "Jokes, sharp takes and funny stories from around the world. Anonymous comedy in any language.",
} as const;

// Shown when a sign-in belongs to another guest. The app offers to move the current guest's activity there.
export const accountTaken = "That account belongs to another guest. You can move this browser’s jokes, replies, reactions and bookmarks into it.";

export const challengePrefix = "comedy:";

export const reportReasons = [
  "Harassment", "Hate speech", "Threats", "Personal information", "Sexual content involving minors", "Spam", "Off topic", "Other",
] as const;
