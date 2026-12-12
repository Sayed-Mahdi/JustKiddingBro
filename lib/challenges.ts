import { challengePrefix } from "./brand";
import prompts from "./challenges.json" with { type:"json" };
import type { InterfaceLocale } from "./interface-locale";
import { day } from "./world";

/* One challenge a day for the whole world, changing at 00:00 UTC. Only the server has the list, so the next ones stay a surprise.
   Submissions store the date and look their prompt up here. Never reorder, add or remove lines: that would change what old submissions answered.
   `lib/challenges.json` holds the same 100 lines in every interface language. */

const first = Date.UTC(2026,11,12);
const prompt = (time: number, language: InterfaceLocale) => {
  const turn = Math.floor((time-first)/day);
  return turn<0 ? null : prompts[language][turn%prompts.en.length];
};

export const challengeId = (now = Date.now()) => challengePrefix+new Date(now).toISOString().slice(0,10);
export const dailyChallenge = (language: InterfaceLocale, now = Date.now()) => ({ id:challengeId(now),body:prompt(now,language) ?? prompts.en[0] });

export function challengePrompt(id: string | null, language: InterfaceLocale) {
  if (!id?.startsWith(challengePrefix)) return null;
  const time = Date.parse(id.slice(challengePrefix.length)+"T00:00:00Z");
  return Number.isNaN(time) ? null : prompt(time,language);
}
