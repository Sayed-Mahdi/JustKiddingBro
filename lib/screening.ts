// Looks for a few concrete dangers in the wording. Topics, profanity and dark humor are deliberately not signals.
export const dangers = ["Threats","Personal information","Sexual content involving minors"] as const;

const luhn = (digits: string) => [...digits].reverse().reduce((sum,digit,index) => {
  const value = Number(digit)*(index%2 ? 2 : 1);
  return sum+(value>9 ? value-9 : value);
},0)%10 === 0;

function personal(text: string) {
  if (/[\w.+-]{2,}@[\w-]+\.[a-z]{2,}/i.test(text)) return true;
  if (/\b\d{1,5}\s+(?:\p{Lu}[\p{L}'.-]+\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Lane|Ln|Drive|Dr|Boulevard|Blvd|Court|Ct)\b/u.test(text)) return true;
  for (const [found] of text.matchAll(/(?<![\w.,$€£₹])\+?\(?\d[\d ().-]{7,21}\d(?![\w%])/g)) {
    const digits = found.replace(/\D/g,"");
    // Dates, years, round numbers, counting jokes and film-style 555 numbers are not contact details.
    if (/^\s*\d{4}[-./ ]\d{1,2}[-./ ]\d{1,2}|^\d{1,2}[-./]\d{1,2}[-./]\d{4}|^\d{4}\s*[-–]\s*\d{4}$/.test(found) || /0{5}$|^(\d)\1+$|555/.test(digits) || "01234567890123456789".includes(digits)) continue;
    if (digits.length>=9 && digits.length<=12 || digits.length>=13 && digits.length<=19 && luhn(digits)) return true;
  }
  return false;
}

const violence = "(?:kill|murder|shoot|stab|bomb|behead|strangle|burn|rape|hurt|beat)";
const threats = [
  /\bi know where (?:you|u|your family|your kids) (?:live|lives|work|sleep)s?\b/i,
  new RegExp("\\b(?:i(?:'|’)?m|i am|we(?:'|’)?re|we are) (?:coming|going) to (?:your|ur) (?:house|home|school|work|office)\\b.*\\b"+violence+" (?:you|u|your)\\b(?! (?:at|in|with|to)\\b)","i"),
  new RegExp("\\b(?:i|we)(?:(?:'|’)?ll| will| am going to|(?:'|’)?m going to|(?:'|’)?m gonna) "+violence+" (?:you|u|your (?:family|kids|children|mother|wife|husband))\\b(?! (?:at|in|with|to)\\b).*\\b(?:tonight|tomorrow|today|monday|tuesday|wednesday|thursday|friday|saturday|sunday|at (?:your|school|work))\\b","i"),
  /\b(?:i|we)(?:(?:'|’)?ll| will| am going to|(?:'|’)?m going to) (?:bomb|shoot up|blow up) (?:the|your|this|our) (?:\w+ )?(?:school|church|mosque|temple|synagogue|office|airport|hospital|station)\b/i,
];
const minors = /\b(?:child|kiddie|kid|underage|preteen|minor)s?(?:'s|’s)?[ -]+(?:porn\w*|nudes?|sex(?:ual)? (?:pics?|photos?|videos?|content))\b|\bcsam\b/i;
const abuse = /\b(?:go|just|please|should) (?:and )?(?:kill|hang) (?:yourself|urself)\b|\bkys\b/i;
const links = /https?:\/\/|\bwww\.\S+\.\S+|\b(?:t\.me|wa\.me|bit\.ly|tinyurl\.com|discord\.gg|chat\.whatsapp\.com)\//i;

export function patterns(body: string): string[] {
  const text = body.normalize("NFKC");
  return [
    ...(threats.some(pattern => pattern.test(text)) ? ["Threats"] : []),
    ...(personal(text) ? ["Personal information"] : []),
    ...(minors.test(text) ? ["Sexual content involving minors"] : []),
    ...(abuse.test(text) ? ["Harassment"] : []),
    ...(links.test(text) ? ["Spam"] : []),
  ];
}

// Llama Guard's own categories. Those missing here, such as elections, defamation and adult content, are left to readers' reports.
const categories: Record<string,string> = { S1:"Threats",S2:"Possible crime",S3:"Sexual crime",S4:"Sexual content involving minors",S7:"Personal information",S9:"Weapons",S10:"Hate speech",S11:"Harassment" };
export const guardModel = "@cf/meta/llama-guard-3-8b";
export function verdict(answer: unknown): string[] | null {
  if (typeof answer !== "string") return null;
  if (/^\s*safe\b/i.test(answer)) return [];
  if (!/^\s*unsafe\b/i.test(answer)) return null;
  return [...new Set((answer.match(/S\d+/g) ?? []).flatMap(code => categories[code] ?? []))];
}
// 44,003 neurons per million tokens in. The instructions measured about 200 tokens, and two per character covers every script we serve.
export const guardCost = (body: string) => Math.ceil((210+2*[...body].length)*.044+1);
