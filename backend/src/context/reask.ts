/**
 * Asking again for a field the borrower has not answered.
 *
 * CLAUDE.md: "Never stall, loop, or repeat the same question verbatim" and "After two failed
 * attempts, offer an MLO transfer." Code decides from the context manager's attempt count; the
 * model only words the re-ask, and is told never to reuse the sentence it already said.
 *
 *  - 1 unanswered reply  → the CURRENT TASK's scripted question becomes "ask again, in new words".
 *  - 2 unanswered replies → the model only acknowledges; code appends one fixed offer: a licensed
 *    loan officer, or skip the question and keep going. Made once per field.
 *  - the reply to that offer → a transfer if they want one; otherwise the question is skipped
 *    (the field's existing decline default) and the flow moves on.
 */

/** Intake stages where the offer applies. Section 0's opening (stage "0") has its own two-strike rule. */
const OFFER_STAGES: ReadonlySet<string> = new Set(['1', '2']);

/** Fields with their own scripted flow — never interrupted with the offer. */
const NO_OFFER_FIELDS: ReadonlySet<string> = new Set([
  'mortgage_goal', // flag-off opening routing (Q9) owns this one
  'borrower_name', // Section 0: never blocks; declined after one try
  'stage2_closing_offer',
  'affordability_panel_active',
]);

export const STUCK_FIELD_TRANSFER_OFFER =
  'Would you like me to connect you with a licensed loan officer, or shall we skip that question for now and keep going?';

/** The model's part of the offer turn: acknowledge only, no question (code adds the offer). */
export const STUCK_FIELD_OFFER_NOTE =
  'THIS TURN: the borrower has not been able to answer the CURRENT TASK question twice. Do NOT ask it again and do not ask any other question. Reply with one short, warm sentence acknowledging what they just said. A follow-up question is added automatically right after your sentence.';

export function transferOfferApplies(stage: string, field: string | null | undefined): boolean {
  if (!field) return false;
  return OFFER_STAGES.has(String(stage)) && !NO_OFFER_FIELDS.has(field);
}

/**
 * The CURRENT TASK for a field asked before and not answered. A scripted `Ask: "…"` line is
 * replaced (so the model is no longer told to say that sentence) by an instruction to ask for the
 * same information in new words. A task with no scripted line gets the same instruction appended.
 */
export function rephraseTaskOnReask(taskLine: string): string {
  const scripted = /(?:Transition warmly and )?[Aa]sk(?: EXACTLY this)?:\s*"([^"]+)"/;
  const m = taskLine.match(scripted);
  const rule = 'Ask for the same information again in new, shorter words — one simple question. Do not repeat that sentence or start the same way, and do not mention that you are asking again.';
  if (!m) return `${taskLine}\nThe borrower has not answered this yet. ${rule}`;
  return taskLine.replace(m[0], `You already asked: "${m[1]}" — their reply did not answer it. ${rule}`);
}
