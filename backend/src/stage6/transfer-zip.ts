/**
 * Stage 6 — confirm the ZIP code before a loan officer transfer rings.
 *
 * The ZIP picks the licensed queue, and it can come from an IP lookup the borrower never saw, so the
 * borrower confirms it (with the area it is in) before anything dials. A different ZIP in the reply
 * is the one they prefer and is used as given. Pure — no LiveKit, no I/O — so it can be unit tested.
 */
import { isLoanOfficerTransferIntent } from '../lib/mlo-transfer-intent.js';
import { stateNameFor } from './wait-segments.js';

// USPS 3-digit ZIP prefixes → state. Exceptions first, then ranges; territories / military → none.
const PREFIX_EXCEPTIONS: Record<number, string> = { 5: 'NY', 55: 'MA', 201: 'VA', 569: 'DC', 733: 'TX', 885: 'TX' };
const PREFIX_RANGES: Array<[number, number, string]> = [
  [10, 27, 'MA'], [28, 29, 'RI'], [30, 38, 'NH'], [39, 49, 'ME'], [50, 59, 'VT'], [60, 69, 'CT'],
  [70, 89, 'NJ'], [100, 149, 'NY'], [150, 196, 'PA'], [197, 199, 'DE'], [200, 205, 'DC'],
  [206, 219, 'MD'], [220, 246, 'VA'], [247, 268, 'WV'], [270, 289, 'NC'], [290, 299, 'SC'],
  [300, 319, 'GA'], [320, 339, 'FL'], [341, 349, 'FL'], [350, 369, 'AL'], [370, 385, 'TN'],
  [386, 397, 'MS'], [398, 399, 'GA'], [400, 427, 'KY'], [430, 459, 'OH'], [460, 479, 'IN'],
  [480, 499, 'MI'], [500, 528, 'IA'], [530, 549, 'WI'], [550, 567, 'MN'], [570, 577, 'SD'],
  [580, 588, 'ND'], [590, 599, 'MT'], [600, 629, 'IL'], [630, 658, 'MO'], [660, 679, 'KS'],
  [680, 693, 'NE'], [700, 714, 'LA'], [716, 729, 'AR'], [730, 749, 'OK'], [750, 799, 'TX'],
  [800, 816, 'CO'], [820, 831, 'WY'], [832, 838, 'ID'], [840, 847, 'UT'], [850, 865, 'AZ'],
  [870, 884, 'NM'], [889, 898, 'NV'], [900, 961, 'CA'], [967, 968, 'HI'], [970, 979, 'OR'],
  [980, 994, 'WA'], [995, 999, 'AK'],
];

/** "37402" → "TN". Not a five-digit ZIP, or a territory / military prefix → null. */
export function stateCodeForZip(zip: string | null | undefined): string | null {
  const z = String(zip || '').trim();
  if (!/^\d{5}$/.test(z)) return null;
  const prefix = Number(z.slice(0, 3));
  if (PREFIX_EXCEPTIONS[prefix]) return PREFIX_EXCEPTIONS[prefix]!;
  for (const [lo, hi, state] of PREFIX_RANGES) if (prefix >= lo && prefix <= hi) return state;
  return null;
}

/**
 * The area to name for a ZIP. The IP-detected ZIP uses the place the lookup returned (it may be outside
 * the US, where the prefix table would name the wrong state); any other ZIP is a US ZIP → its state.
 */
export function zipPlace(zip: string, detected?: { zip?: string | null; place?: string | null }): string | null {
  if (detected?.zip && detected.zip === zip) {
    const place = String(detected.place || '').trim();
    return /^[\p{L}][\p{L} .,'-]{1,60}$/u.test(place) ? place : null;
  }
  return stateNameFor(stateCodeForZip(zip));
}

const inPlace = (place: string | null) => (place ? `, in ${place}` : '');

export function zipConfirmPrompt(zip: string, place: string | null): string {
  return `Before I connect you, I have the ZIP code ${zip}${inPlace(place)}. Is that the right area for your loan officer?`;
}

/** Re-ask after an unclear reply — different wording, never the same question verbatim. */
export function zipConfirmRepeat(zip: string, place: string | null): string {
  return `Just to check: should I connect you with a loan officer for ZIP code ${zip}${inPlace(place)}? You can say yes, or tell me a different ZIP code.`;
}

export const ZIP_ASK = 'I can connect you with a licensed loan officer. What is the five-digit ZIP code for the property, so I can route you to the right licensed team?';
export const ZIP_ASK_AFTER_NO = 'No problem. What five-digit ZIP code should I use for the property?';
export const ZIP_ASK_TYPED = 'I still need the five-digit property ZIP code. You can also type the five digits in Chat, for example 37402.';

export type ZipConfirmReply = 'yes' | 'no' | 'unclear';

/** The borrower's answer to "Is that the right area?" — a "no" anywhere wins over a "yes". */
export function classifyZipConfirmReply(text: string | null | undefined): ZipConfirmReply {
  const t = String(text || '').toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\bno\s+(?:problem|worries)\b/g, ' ')
    .replace(/\b(?:not\s+(?:so\s+|too\s+)?sure|unsure)\b/g, ' '); // doubt is neither yes nor no
  if (/\b(?:no|nope|nah|wrong|incorrect|different|another|isn'?t|is\s+not|not\s+(?:right|correct|it|that|this|the\s+right|quite|really))\b/.test(t)) return 'no';
  if (/\b(?:yes|yeah|yep|yup|ya|yea|uh[\s-]?huh|mm[\s-]?hmm+|mhm+|correct|right|sure|ok|okay|exactly|absolutely|definitely|affirmative|confirm(?:ed)?|go\s+ahead|please\s+do|sounds\s+good|perfect|you\s+got\s+it|that'?s\s+(?:it|fine|good|the\s+one)|it\s+is|that\s+is)\b/.test(t)) return 'yes';
  return 'unclear';
}

/**
 * A ZIP the borrower states outright at any point ("actually my zip is 37403"): only with the word
 * "zip" / "postal" in the message. For a purchase, a ZIP for where they live now is not the ZIP of the
 * home they are looking for; for a refinance or HELOC the home they live in is the property.
 */
export function statedZipIn(text: string | null | undefined, spokenZip: string | null, isPurchase: boolean): string | null {
  const t = String(text || '');
  if (!/\b(?:zip|postal)\b/i.test(t)) return null;
  if (isPurchase && /\b(?:live|living|lives|current(?:ly)?|address|mailing|residence|reside|rent(?:ing)?|move\s+from|moving\s+from)\b/i.test(t)) return null;
  const direct = t.match(/(?<![\d-])(\d{5})(?![\d-])/)?.[1];
  return direct ?? spokenZip ?? null;
}

// ── A ZIP given in reply: dial at once unless something looks off ───────────────────────────

const DIGIT_WORD = /^(?:\d+|zero|oh|o|one|two|three|four|five|six|seven|eight|nine)$/i;

/**
 * Lowest speech-recognition confidence among the digits of one final transcript (0–1), else the
 * transcript's own confidence; null when the recogniser gave none (0 / missing means "not reported").
 */
export function lowestDigitConfidence(alt: { confidence?: number; words?: Array<{ text?: string; confidence?: number }> } | null | undefined): number | null {
  if (!alt) return null;
  const digits = (alt.words ?? [])
    .filter((w) => DIGIT_WORD.test(String(w.text || '').replace(/[^\p{L}\p{N}]/gu, '')))
    .map((w) => w.confidence)
    .filter((c): c is number => typeof c === 'number' && c > 0);
  if (digits.length) return Math.min(...digits);
  return typeof alt.confidence === 'number' && alt.confidence > 0 ? alt.confidence : null;
}

export type ZipReadBackReason = 'low_confidence' | 'state_mismatch' | 'unknown_area';

/**
 * Why a ZIP the borrower just gave needs one more check before dialling, or null to dial now.
 * A typed ZIP was not misheard, so only a conflict with the state they named earlier applies.
 */
export function zipReadBackReason(input: {
  typed: boolean;
  confidence: number | null;
  minConfidence: number;
  zipState: string | null;
  statedState: string | null;
}): ZipReadBackReason | null {
  if (!input.typed && input.confidence !== null && input.confidence < input.minConfidence) return 'low_confidence';
  if (input.zipState && input.statedState && input.zipState !== input.statedState) return 'state_mismatch';
  if (!input.typed && !input.zipState) return 'unknown_area';
  return null;
}

/** "37403" → "3 7 4 0 3" so text-to-speech reads each digit (voice only). */
export const spacedDigits = (zip: string) => zip.split('').join(' ');

export function zipReadBackPrompt(input: {
  zip: string;
  spoken: boolean;
  reason: ZipReadBackReason;
  place: string | null;
  zipStateName: string | null;
  statedStateName: string | null;
}): string {
  const z = input.spoken ? spacedDigits(input.zip) : input.zip;
  if (input.reason === 'state_mismatch' && input.zipStateName && input.statedStateName) {
    return `Just to check: ZIP code ${z} is in ${input.zipStateName}, but earlier you mentioned ${input.statedStateName}. Should I connect you with a loan officer for ${z}?`;
  }
  return `Just to make sure I have it right: ZIP code ${z}${inPlace(input.place)}. Is that correct?`;
}

export function zipNoQueuePrompt(zip: string): string {
  return `I couldn't find a licensed loan officer team for ZIP code ${zip}. What five-digit ZIP code is the property in?`;
}
export const ZIP_NO_QUEUE_GIVE_UP =
  "I couldn't find a licensed loan officer team for that area. I'm still here to help with anything else.";

/**
 * During callback scheduling, a request to be connected live now (which ends scheduling and rings again).
 * "Have a loan officer call me tomorrow" is a callback, not a live connection — scheduling keeps it.
 */
export function isLiveConnectRequest(text: string | null | undefined): boolean {
  const t = String(text || '').toLowerCase();
  if (!isLoanOfficerTransferIntent(t)) return false;
  if (!/\b(?:connect|transfer|forward|speak|talk|reconnect|put\s+me\s+through)\b/.test(t)) return false;
  return !/\b(?:call\s*back|callback|call\s+me|schedule|book|appointment|meeting|tomorrow|later|next\s+week)\b/.test(t);
}

/**
 * A ZIP correction said during callback scheduling. Only a standalone five-digit number, or digits after
 * the word "zip" / "postal" — scheduling turns carry phone numbers and times that must not be read as one.
 */
export function zipCorrectionIn(text: string | null | undefined, spokenZip: string | null): string | null {
  const t = String(text || '');
  const direct = t.match(/(?<![\d-])(\d{5})(?![\d-])/)?.[1];
  if (direct) return direct;
  return spokenZip && /\b(?:zip|postal)\b/i.test(t) ? spokenZip : null;
}
