/**
 * Short notes code adds to each turn from the session state, so the model only fills what is missing
 * and never asks again for something it already has.
 */
import { isValidEmail } from './email.js';
import type { WebsiteSessionState } from './session-state.js';

/** Facts the session has no value for yet (the ones that route the lead and fill the team summary). */
export function missingFactLabels(state: WebsiteSessionState): string[] {
  const out: string[] = [];
  if (!state.facts.visitorType) out.push('kind of organization (credit union / CUSO)');
  if (!state.facts.productInterest) out.push('product interest');
  if (!state.facts.name) out.push('name');
  if (!state.facts.institution) out.push('institution');
  return out;
}

/**
 * One short question asked with the name and email when a meeting is booked, for what David needs to know
 * and is still empty (Sohail, 31 Dec 2026: meetings arrived as "Institution: Not given / Interest: Not
 * stated yet"). null = nothing to ask.
 */
export function meetingDetailsQuestion(state: WebsiteSessionState): string | null {
  const needOrg = !state.facts.institution;
  const needInterest = !state.facts.productInterest;
  if (needOrg && needInterest) {
    return 'And which credit union or CUSO are you with, and is there anything specific you\'d like David to cover?';
  }
  if (needOrg) return 'And which credit union or CUSO are you with?';
  if (needInterest) return 'Is there anything specific you\'d like David to cover?';
  return null;
}

/** Once an email is on file she never asks for it again (David's review, 28 Dec 2026: she asked twice). */
export function contactNote(state: WebsiteSessionState): string {
  if (!isValidEmail(state.facts.email)) return '';
  return state.facts.emailConsent
    ? "You already have the visitor's email and they agreed to the summary email. Never ask for the email again or read it back."
    : 'You already have the visitor\'s email. Never ask for it again or read it back. To offer the summary email, ask only: "Shall I send a summary of our conversation to the email you gave?"';
}
