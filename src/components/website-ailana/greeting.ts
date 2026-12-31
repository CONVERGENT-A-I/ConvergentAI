// Website Ailana greeting flow — David's Dev-Team-Responses (25 Dec 2026) and
// greeting-handoff-architecture v2.0. Tracked in AilanaNewUI/WEBSITE_AILANA_FINAL_PLAN.md, Phase 1.
// The text hook is also in backend/src/website-ailana/system-prompt.ts — keep both identical.

/** Shown next to the silent live avatar at T+10. */
export const TEXT_HOOK =
  "Would you like to learn how ConvergentAI may be able to help you double your market share?";

/** One-line AI disclosure under the avatar (David A4). */
export const AI_DISCLOSURE = "Ailana is an AI assistant.";

/**
 * Avatar video didn't start, but Ailana is connected (architecture §4.1 fallback 1).
 * David prefers falling back to voice, so "right here" (text chat) became "by voice".
 */
export const VOICE_FALLBACK_MESSAGE =
  "Hi — I'm Ailana, ConvergentAI's AI concierge. I'm having a little trouble with my video connection today, but I can still help you by voice. Tap Speak to Ailana or type a message below.";

/** The avatar video arrived late, within 60 s of falling back (§4.1 fallback 2). */
export const VIDEO_RECOVERED_MESSAGE =
  "Great news — my video connection is ready now. Want to switch to a face-to-face conversation?";

/** Nothing real-time could connect (§4.1 fallback 3). */
export const SCHEDULE_FALLBACK_MESSAGE =
  "I'm having some trouble with our live connection today. Can I schedule a call or demo for you instead?";

/** The avatar dropped during a conversation (§4.2), adapted for voice ("by text" → "by voice"). */
export const VIDEO_LOST_MESSAGE =
  "It looks like we lost our video connection. Everything we've discussed is saved. Want to keep talking by voice, or shall I schedule a call?";

export const SCHEDULE_URL = "https://convergentai.neetocal.com/meeting-with-david-patten";

/** Timing model (architecture §2): fixed 10 s absorb, then a 5 s grace before falling back. */
export const ABSORB_MS = 10_000;
export const JOIN_GRACE_MS = 5_000;
/** With no agent at all by this point, offer to schedule instead. */
export const GIVE_UP_MS = 30_000;
/** A late video can still offer the switch for this long after falling back to voice. */
export const VIDEO_RECOVERY_WINDOW_MS = 60_000;
/** Cost safeguard (David A3): sleep if the visitor hasn't engaged this long after she appears (90 s, Sohail 29 Dec). */
export const NO_ENGAGEMENT_SLEEP_MS = 90_000;
/** Cost safeguard (Sohail): sleep after this long with no activity in an engaged conversation. */
export const QUIET_CONVERSATION_SLEEP_MS = 3 * 60_000;
/** After her goodbye the backend closes the room; the card sleeps by this point at the latest (David: ≤ 15 s). */
export const ENDED_SLEEP_FALLBACK_MS = 15_000;
/** A fresh room takes 8–14 s to show video; hold this long (plus the grace) before falling back. */
export const REJOIN_HOLD_MS = 10_000;
