/**
 * Affordability panel → account setup → soft pull: small pure rules shared by the voice and
 * text-chat paths in agent.ts (kept here so they can be tested without starting an agent).
 */

/**
 * Account setup and the soft pull (Stage 3A). The affordability panel may still be marked as shown
 * while the borrower is here, but a "yes please" / "go ahead" now answers the setup question in
 * front of them — it is never a request to submit or upgrade (which restarted setup and wiped
 * the contact details, code and consent already given).
 */
export const ACCOUNT_SETUP_FIELDS: ReadonlySet<string> = new Set([
  'contact_full_name',
  'contact_name',
  'contact_email',
  'contact_mobile',
  'contact_confirm_display',
  'contact_confirm_correction',
  'otp_verification',
  'soft_pull_authorization',
  'prefill_name_address',
  'prefill_employer',
  'prefill_accounts',
  'prefill_credit_range',
]);

export function inAccountSetup(stage: string | null | undefined, pendingField: string | null | undefined): boolean {
  return stage === '3A' || ACCOUNT_SETUP_FIELDS.has(String(pendingField || ''));
}

/** The question Ailana ended her last message with ("" when it ended without one). */
export function lastQuestionOf(agentText: string | null | undefined): string {
  const questions = String(agentText || '').match(/[^.!?]*\?/g);
  return questions?.length ? String(questions[questions.length - 1]).trim() : '';
}

/**
 * On the affordability panel: does this turn ask to submit for the formal review? Saying "submit"
 * always does. A plain agreement ("sounds good", "go ahead", "yes please") only does when Ailana's
 * last question was about submitting — "Shall we walk through it together?" → "sounds good" is not
 * a request to submit (it used to start account setup).
 */
export function isSubmitRequest(userText: string, agentText: string | null | undefined, submitPattern: RegExp): boolean {
  if (!submitPattern.test(userText)) return false;
  if (/\bsubmit|\brun\s+the\s+review|\bproceed\s+with\s+review|\bsend\s+(?:my\s+scenario|it)\b/i.test(userText)) return true;
  return /\bsubmit|\b(?:formal|eligibility)\s+review\b/i.test(lastQuestionOf(agentText));
}

/** Stated mode: what submitting involves, asked before account setup starts. */
export const UPGRADE_OFFER_SCRIPT = "To send this for the formal eligibility review, I'll first need to verify a few details and run a soft credit check — it won't affect your credit score. We'd start by setting up your secure account, which takes about a minute. Would you like to do that now?";
export const UPGRADE_START_SCRIPT = "Great — let's get your secure account set up. First, what's your full name?";
export const UPGRADE_DECLINED_SCRIPT = "No problem — you're welcome to keep exploring your summary, and we can do that whenever you're ready.";

/** Contact details and the one-time code are done — e.g. the borrower declined only the soft pull. */
export function hasVerifiedAccount(profile: any): boolean {
  return !!profile?.otp_verified && !!(profile.contact_name || (profile.contact_first_name && profile.contact_last_name));
}

/** Stated mode with the account already set up: only the soft credit check is left. */
export const SOFT_PULL_ONLY_OFFER_SCRIPT = "To send this for the formal eligibility review, I'll first need to run a soft credit check — it won't affect your credit score, and your account is already set up. Would you like to do that now?";

export function upgradeOfferScript(profile: any): string {
  return hasVerifiedAccount(profile) ? SOFT_PULL_ONLY_OFFER_SCRIPT : UPGRADE_OFFER_SCRIPT;
}

export const SOFT_PULL_DISCLOSURE_SCRIPT = "Before we proceed, I want to be clear about what this involves. This is a soft credit inquiry — it will not affect your credit score in any way. You are the one authorizing it, and your data is used only to process your initial eligibility review and pre-fill your mortgage application. Do you authorize the soft credit inquiry on that basis?";

/** Plain words for the contact fields the borrower said were wrong ("name and email"). */
export function contactFieldWords(fields: string[]): string {
  const words = fields.map(f => (f === 'name' ? 'name' : f === 'email' ? 'email' : 'mobile number'));
  return words.length <= 1 ? (words[0] || '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/**
 * The re-ask for a contact field the borrower is correcting (profile._contactCorrectionFields, set
 * when the correction is routed). null when this field is not being corrected — then the normal
 * first-time question is used. Never the account-setup opener, so a correction never sounds like
 * starting over.
 */
export function buildContactCorrectionPrompt(pendingField: string | null | undefined, profile: any): string | null {
  const fields: string[] = Array.isArray(profile?._contactCorrectionFields) ? profile._contactCorrectionFields : [];
  const field = pendingField === 'contact_full_name' || pendingField === 'contact_name' ? 'name'
    : pendingField === 'contact_email' ? 'email'
      : pendingField === 'contact_mobile' ? 'mobile' : null;
  if (!field || !fields.includes(field)) return null;
  const first = fields[0] === field;
  const lead = first ? `Got it — let's fix your ${contactFieldWords(fields)}. ` : 'Thank you. ';
  if (field === 'name') return `${lead}${first && fields.length > 1 ? 'First, could' : 'Could'} you spell your full name for me, the way it should appear?`;
  if (field === 'email') return `${lead}What's the correct email address? You can spell it out for me.`;
  return `${lead}What's the correct mobile number?`;
}

export const PREFILL_FIELDS: ReadonlySet<string> = new Set([
  'prefill_name_address',
  'prefill_employer',
  'prefill_accounts',
  'prefill_credit_range',
]);

/**
 * The soft-pull read-back for the step the borrower is on, worded for repeating it after answering a
 * question they asked instead ("Coming back to your results — I have your employer listed as …").
 * Same facts and question as the step's first read-back. null when not on a read-back step.
 */
export function prefillReadBackAgain(pending: string | null | undefined, profile: any): string | null {
  const p = profile ?? {};
  let core: string;
  if (pending === 'prefill_name_address') {
    const name = p.contact_name || p.legal_name || p.borrower_name || 'Valued Borrower';
    const address = p.physical_address || (p.zip_code ? `address on file in zip code ${p.zip_code}` : 'address on file');
    core = `I have your name listed as ${name}, and your physical address as ${address}. Does that sound right, or is anything out of date?`;
  } else if (pending === 'prefill_employer') {
    core = `I have your employer listed as ${p.employer || 'Convergent AI'}. Does that sound correct, or has anything changed?`;
  } else if (pending === 'prefill_accounts') {
    const open = p.crs_open_accounts ?? 3;
    const late = p.crs_late_payments ?? 0;
    const lateText = late === 0 ? 'no late payments' : `${late} late ${late === 1 ? 'payment' : 'payments'}`;
    core = `For your accounts summary, I have ${open} open ${open === 1 ? 'account' : 'accounts'} and ${lateText} in the last 24 months. Does that match what you know, or is anything off?`;
  } else if (pending === 'prefill_credit_range') {
    const score = parseInt(String(p.credit_range ?? '').match(/\d+/)?.[0] ?? '700', 10);
    const category = score >= 740 ? 'Excellent' : score >= 670 ? 'Good' : score >= 580 ? 'Fair' : 'Poor';
    core = `We retrieved your credit profile showing a category rating in the ${category} range. Does that match what you expect or is anything out of date?`;
  } else {
    return null;
  }
  return `Coming back to your results — ${core}`;
}
