/**
 * What Website Ailana knows about the visitor in this session (plan 5.3, 7.1).
 *
 * The LLM only translates what the visitor says into these fields (recordVisitorFacts tool).
 * Code decides everything else from them: "qualified lead", which queue, what to book.
 * Never holds an SSN or a property address — free text is scrubbed before it is stored.
 */
import { queueForInterest, type ProductInterest, type WebsiteQueue } from './config.js';
import type { VisitorType } from './knowledge-router.js';

export type FactVisitorType = 'credit_union' | 'cuso' | 'other';

export interface VisitorFacts {
  name: string | null;
  email: string | null;
  phone: string | null;
  institution: string | null;
  role: string | null;
  visitorType: FactVisitorType | null;
  productInterest: ProductInterest | null;
  /** Visitor agreed to receive the conversation summary email (7.2). */
  emailConsent: boolean;
}

export interface BrowserContext {
  /** Visitor has been to the site before (browser flag, no identifier). */
  returning: boolean;
  /** Pages viewed this visit, oldest first. */
  pagesViewed: string[];
  currentPage: string | null;
  /** IANA time zone reported by the browser, used to say meeting times. */
  timeZone: string | null;
  /** Fresh room after sleep/reconnect — not a new visitor. */
  resumed: boolean;
  /** An earlier session in this visit (browser tab) already told the team about the visitor. */
  announced: boolean;
  /** The visitor already talked or typed to Ailana earlier in this visit. */
  engagedBefore: boolean;
}

export type SessionOutcome = 'transferred' | 'meeting_booked' | 'callback_requested' | 'lead_captured' | 'engaged' | 'not_engaged';

const SSN_RE = /\b\d{3}[-\s.]?\d{2}[-\s.]?\d{4}\b/g;
// "123 Main Street" style street addresses
const STREET_RE = /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s){0,4}(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|boulevard|blvd|court|ct|way|place|pl|circle|cir|terrace|parkway|pkwy|highway|hwy)\b\.?/gi;

/** Remove SSN-like numbers and street addresses from free text before storing or sending it. */
/** The one place code reads raw wording: an SSN must never reach the model, a store or a reply. */
export function containsSsn(text: string): boolean {
  return new RegExp(SSN_RE.source).test(text);
}

/** After two emails that don't come through, stop asking (never loop) and offer another way. */
export const EMAIL_RETRY_LIMIT = 2;
export const EMAIL_GIVE_UP_INSTRUCTION =
  'The email still is not coming through. Do not ask for it again. Offer once, in one sentence: someone from our team ' +
  'can call them instead (scheduleCallback — needs their phone number), or they can pick a time with the "Schedule a ' +
  'Demo" button on this page. If it was only for the summary email, carry on without it.';

export function scrubSensitive(text: string): string {
  return text.replace(SSN_RE, '[removed]').replace(STREET_RE, '[address removed]');
}

export class WebsiteSessionState {
  readonly startedAt = new Date();
  facts: VisitorFacts = {
    name: null,
    email: null,
    phone: null,
    institution: null,
    role: null,
    visitorType: null,
    productInterest: null,
    emailConsent: false,
  };
  browser: BrowserContext = { returning: false, pagesViewed: [], currentPage: null, timeZone: null, resumed: false, announced: false, engagedBefore: false };
  /** Visitor's own words, scrubbed, for the summary (latest last). */
  visitorLines: string[] = [];
  /** Classifier result from the knowledge router (used when the visitor never said it). */
  classifiedType: VisitorType = 'unknown';
  engaged = false;
  /** She said goodbye and called end_call; the session closes after the goodbye. */
  conversationEnded = false;
  /** Emails given that did not validate (speech often garbles them). */
  failedEmailAttempts = 0;
  engagedBy: 'voice' | 'text' | null = null;
  outcome: SessionOutcome = 'not_engaged';
  meeting: { start: string; display: string; durationMinutes: number } | null = null;
  callback: { timeWindow: string } | null = null;
  /** Live transfer attempt: connected to a person, or nobody picked up. */
  transfer: { connected: boolean } | null = null;
  resourcesDiscussed: Array<{ id: string; title: string; available: boolean }> = [];
  leadId: string | null = null;
  recapSent = false;

  constructor(readonly roomName: string) {}

  addVisitorLine(text: string): void {
    const clean = scrubSensitive(text.trim()).slice(0, 400);
    if (clean) this.visitorLines.push(clean);
    if (this.visitorLines.length > 40) this.visitorLines.shift();
  }

  /** Merge newly stated facts; a later value overwrites an earlier one (self-corrections). */
  mergeFacts(update: Partial<VisitorFacts>): string[] {
    const changed: string[] = [];
    for (const [key, value] of Object.entries(update) as Array<[keyof VisitorFacts, unknown]>) {
      if (value === undefined || value === null || value === '') continue;
      const next = typeof value === 'string' ? scrubSensitive(value.trim()).slice(0, 200) : value;
      if ((this.facts as unknown as Record<string, unknown>)[key] !== next) {
        (this.facts as unknown as Record<string, unknown>)[key] = next;
        changed.push(key);
      }
    }
    return changed;
  }

  get visitorType(): string | null {
    if (this.facts.visitorType) return this.facts.visitorType;
    return this.classifiedType === 'unknown' ? null : this.classifiedType;
  }

  get queue(): WebsiteQueue {
    return queueForInterest(this.facts.productInterest, this.visitorType);
  }

  /** Code's definition of a qualified lead: we know who they are and what they want (5.2). */
  get isQualified(): boolean {
    return (this.visitorType === 'credit_union' || this.visitorType === 'cuso') && this.facts.productInterest !== null;
  }

  get hasContact(): boolean {
    return Boolean(this.facts.email || this.facts.phone);
  }

  /** High-intent signals from the browser and the conversation (5.2). */
  highIntentSignals(demoRequested: boolean): string[] {
    const signals: string[] = [];
    if (this.browser.returning) signals.push('returning visitor');
    if (this.browser.pagesViewed.length >= 3) signals.push(`${this.browser.pagesViewed.length} pages viewed`);
    if (demoRequested) signals.push('demo request');
    return signals;
  }
}

const VISITOR_TYPE_LABEL: Record<string, string> = {
  credit_union: 'Credit union',
  cuso: 'CUSO',
  other: 'Other',
};

const INTEREST_LABEL: Record<ProductInterest, string> = {
  platform_overview: 'Platform overview',
  mortgage_home_equity: 'Mortgage & home equity',
  auto_consumer_loans: 'Auto & consumer loans',
  business_lending_sba: 'Business lending & SBA',
  new_account_opening: 'New account opening',
  insurance: 'Insurance',
  wealth_management: 'Wealth management',
  business_member_deployment: 'Ailana for business members',
  cuso_multi_tenant: 'CUSO multi-tenant',
  branchportal: 'BranchPortal',
  pricing: 'Pricing',
  security_compliance: 'Security & compliance',
  integration: 'Integration',
};

export function interestLabel(interest: ProductInterest | null): string {
  return interest ? INTEREST_LABEL[interest] : 'Not stated yet';
}

/**
 * Plain-text summary for the team (transfer, alerts, callback, emails) — plan 7.1.
 * `forVisitor` leaves out internal details and the visitor's contact data.
 */
export function buildSessionSummary(state: WebsiteSessionState, opts: { forVisitor?: boolean } = {}): string {
  const f = state.facts;
  const lines: string[] = [];
  if (!opts.forVisitor) {
    lines.push(`Visitor: ${f.name ?? 'Name not given'}${f.role ? `, ${f.role}` : ''}`);
    lines.push(`Institution: ${f.institution ?? 'Not given'}`);
    lines.push(`Visitor type: ${VISITOR_TYPE_LABEL[state.visitorType ?? ''] ?? 'Unknown'}`);
  }
  lines.push(`Interest: ${interestLabel(f.productInterest)}`);
  if (!opts.forVisitor) {
    const contact = [f.email ? `email ${f.email}` : null, f.phone ? `phone ${f.phone}` : null].filter(Boolean);
    lines.push(`Contact: ${contact.length ? contact.join(', ') : 'none given'}`);
    if (state.browser.pagesViewed.length) lines.push(`Pages viewed: ${state.browser.pagesViewed.slice(-8).join(', ')}`);
    if (state.browser.returning) lines.push('Returning visitor');
  }
  if (state.meeting) lines.push(`Meeting: ${state.meeting.display} (${state.meeting.durationMinutes} min)`);
  if (state.callback) lines.push(`Callback requested: ${state.callback.timeWindow}`);
  if (state.transfer && !opts.forVisitor) lines.push(state.transfer.connected ? 'Live call with the team: connected' : 'Live call with the team: nobody picked up');

  const points = state.visitorLines.slice(-6);
  if (points.length) {
    lines.push('', opts.forVisitor ? 'What you asked about:' : 'Key points (visitor\'s words):');
    for (const p of points) lines.push(`- ${p.length > 160 ? `${p.slice(0, 157)}...` : p}`);
  }
  return lines.join('\n');
}
