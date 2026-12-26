/**
 * Stage 6: the conversation after a completed loan officer call (STAGE_6_ENABLED).
 *
 * When the borrower comes back after a loan officer answered ("Return to Ailana" or Continue Session):
 * - call made mid-application → welcome back and resume the saved question (like Continue Session);
 * - call made after the application (Stage 5) → welcome back once with ONE callback offer, then
 *   open questions. She never offers a transfer or callback herself again; an explicit request
 *   from the borrower is still fulfilled (decision Dec 27, 2026).
 *
 * Code owns the state — it lives in the pending field so it travels in the frontend snapshot:
 *   post_mlo_return  the call ended; the welcome-back has not been said yet
 *   post_mlo_offer   the welcome-back (with its one callback offer) was just said
 *   post_mlo_open    open questions; nothing is offered
 * Pure module — no I/O.
 */

export const POST_CALL_RETURN = 'post_mlo_return';
export const POST_CALL_OFFER = 'post_mlo_offer';
export const POST_CALL_OPEN = 'post_mlo_open';

const POST_CALL_FIELDS: ReadonlySet<string> = new Set([POST_CALL_RETURN, POST_CALL_OFFER, POST_CALL_OPEN]);

export function isPostCallField(field: string | null | undefined): boolean {
  return !!field && POST_CALL_FIELDS.has(field);
}

/** First return after the call: the only time Ailana offers anything. */
export const POST_CALL_WELCOME =
  'Welcome back! How was your call with the loan officer? Would you like to schedule a callback, or is there another question I can answer for you first?';
/** Any later return (Continue Session again): no offer — it was already made. */
export const POST_CALL_WELCOME_AGAIN = 'Welcome back! What questions can I answer for you?';
/** Back from ANOTHER loan officer call after the one offer was already made: no second offer. */
export const POST_CALL_WELCOME_REPEAT = 'Welcome back! I hope your call with the loan officer went well. What else can I help you with?';
/** The calendar cannot be reached — say so; never claim anything was booked. */
export const POST_CALL_CALLBACK_UNAVAILABLE =
  "I'm not able to reach the calendar right now, so I can't book a time yet. Is there anything else I can help you with in the meantime?";

/**
 * Which welcome to say when the borrower comes back, and the state after it.
 * Returns null when the session is not in the post-call state (use the normal resume greeting).
 */
export function postCallWelcomeStep(
  field: string | null | undefined,
  offerAlreadyMade = false,
): { text: string; next: string; first: boolean } | null {
  if (field === POST_CALL_RETURN) {
    return offerAlreadyMade
      ? { text: POST_CALL_WELCOME_REPEAT, next: POST_CALL_OPEN, first: false }
      : { text: POST_CALL_WELCOME, next: POST_CALL_OFFER, first: true };
  }
  if (field === POST_CALL_OFFER || field === POST_CALL_OPEN) return { text: POST_CALL_WELCOME_AGAIN, next: POST_CALL_OPEN, first: false };
  return null;
}

// ── Mid-application calls: resume where the borrower left off ─────────────────────────────
// A transfer requested before the application is finished (up to and including the affordability
// panel, before it is submitted) saves the stage and the open question. After the call Ailana picks up right there —
// the same as Continue Session after the widget was closed — instead of open questions.

const RESUMABLE_STAGES: ReadonlySet<string> = new Set(['0', '1', '2', '2.5', '3', '3A', '3B']);

/**
 * The position to save when a transfer starts, or null (application finished / nothing open).
 * The affordability panel (2.5) counts only until it is submitted — after that the review is running.
 */
export function flowPositionToSave(
  stage: string | null | undefined,
  field: string | null | undefined,
  affordabilitySubmitted = false,
): { stage: string; field: string } | null {
  if (!stage || !field || !RESUMABLE_STAGES.has(stage) || isPostCallField(field)) return null;
  if (stage === '2.5' && affordabilitySubmitted) return null;
  return { stage, field };
}

/** Re-ask lines open with an apology for an interruption; after a loan officer call that makes no sense. */
export function stripApology(text: string): string {
  const withoutSentence = text.replace(/^\s*(?:I apologi[sz]e|Sorry|My apologies)[^.!?]*[.!?]\s*/i, '').trim();
  if (withoutSentence) return withoutSentence;
  // The apology and the question are one sentence ("I apologize — which one would you like to fix…?").
  const rest = text.replace(/^\s*(?:I apologi[sz]e|Sorry|My apologies)\s*[—–,-]?\s*/i, '').trim();
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export const POST_CALL_RESUME_OPENING = "Welcome back! I hope your call with the loan officer went well. Let's pick up where we left off.";

/** Welcome-back that resumes the saved question, or null when that question has no fixed re-ask line. */
export function resumeAfterCallLine(reprompt: string | null | undefined): string | null {
  const question = reprompt ? stripApology(reprompt) : '';
  return question ? `${POST_CALL_RESUME_OPENING} ${question}` : null;
}

export type PostCallRequest = 'callback' | 'transfer' | 'none';

const HANDOFF_WORDS = /\b(call\s*back|callback|call me|ring me|phone me|schedule|reschedule|book|appointment|meeting|set up a (?:call|time)|connect|transfer|loan\s*officer|speak|talk|someone|real person|human|representative|agent)\b/i;
const AGENT_ASKED_ABOUT_HANDOFF = /\b(call\s*back|callback|schedule|connect you)\b/i;

/**
 * Should this post-call turn be classified (one extra model call) before Ailana replies?
 * Only when it could be a callback/transfer request: the reply to the one welcome-back offer,
 * a turn that mentions a callback or a loan officer, or a reply to a question Ailana just asked
 * about one. Every other question goes straight to the answer — no added latency.
 * This only gates the classifier; the classifier decides.
 */
export function shouldClassifyPostCallTurn(field: string | null | undefined, userText: string, lastAgentText: string | null): boolean {
  if (field === POST_CALL_OFFER) return true;
  if (HANDOFF_WORDS.test(userText)) return true;
  const agent = (lastAgentText || '').trim();
  return agent.endsWith('?') && AGENT_ASKED_ABOUT_HANDOFF.test(agent);
}

/** Layer 2 for the post-call state — replaces the Stage 5 escalation prompt, which keeps offering a handoff. */
export function buildPostCallInstructions(): string {
  return `
STAGE: After the loan officer call — open questions.
The borrower has already spoken with a licensed loan officer. Help with whatever they ask.

- Answer general mortgage questions clearly and briefly: loan programs, the process, terms like DTI or PMI, closing costs, timelines.
- Do not offer to connect them with a loan officer or to schedule a callback — this overrides any rule above that says to offer a connection. Do not ask application questions. Do not repeat the welcome-back question.
- Rates, pre-approval, documents, or anything about their own file: say their loan officer is the right person for that. Never quote, estimate or match a rate. Never promise or imply approval.
- If they ask for a callback or a loan officer and the system has not started it, ask once: "Would you like me to schedule a callback with your loan officer?" Never say anything is booked or connected.
- If they say they are done, say one short goodbye: "Thanks for chatting with me today. You can close this window whenever you're ready. Take care!"
`.trim();
}

/** Layer 3 CURRENT TASK for the post-call state. */
export const POST_CALL_TASK =
  'CURRENT TASK:\nThe borrower has already spoken with a licensed loan officer. Answer their question. Do not offer a transfer or a callback, and do not ask for any field.';
