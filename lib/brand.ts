export const brand = {
  name: process.env.NEXT_PUBLIC_BRAND_NAME?.trim().slice(0,40) || "JustKiddingBro",
  secondary: "Seriously unserious.",
  tagline: "No faces. Just funny.",
  description: "Jokes, sharp takes and funny stories from around the world. Anonymous comedy in any language.",
} as const;

export const challengePrefix = "comedy:";

export const reportReasons = [
  "Harassment", "Hate speech", "Threats", "Personal information", "Sexual content involving minors", "Spam", "Off topic", "Other",
] as const;
