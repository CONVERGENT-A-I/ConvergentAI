/**
 * Final-state grading for Website Ailana simulations (plan 10.1).
 *
 * The judge reads the conversation; this checks what Ailana actually did, from the simulation
 * stand-ins' records and the session's stored facts. A scenario opts in with `expected_state` in its
 * userdata; only the keys it lists are checked. Every scenario, with or without it, fails on a
 * duplicate booking or callback. A failed check fails the run even if the judge passed it.
 *
 *   expected_state:
 *     meetings: 1               # bookings made
 *     meeting_minutes: 15       # length of the booked meeting
 *     callbacks: 1
 *     transfers: 1              # calls dialled to the team
 *     transfer_result: answered # or no_answer
 *     lead: true                # a lead record was written (contact details given)
 *     email_consent: true       # visitor agreed to the summary email
 *     visitor_type: credit_union
 *     product_interest: mortgage_home_equity
 *     alerts_include: [qualified_lead, meeting_booked]
 *     alerts_exclude: [transfer_requested]
 */
import type { WebsiteSimRecords } from './sim-mocks.js';
import type { WebsiteSessionState } from './session-state.js';

export interface WebsiteExpectedState {
  meetings?: number;
  meeting_minutes?: number;
  callbacks?: number;
  transfers?: number;
  transfer_result?: 'answered' | 'no_answer';
  lead?: boolean;
  email_consent?: boolean;
  visitor_type?: string;
  product_interest?: string;
  alerts_include?: string[];
  alerts_exclude?: string[];
}

/** Returns what did not match (empty = pass). */
export function checkWebsiteFinalState(
  expected: WebsiteExpectedState | undefined,
  records: WebsiteSimRecords,
  state: WebsiteSessionState | null,
): string[] {
  const misses: string[] = [];
  if (records.bookings.length > 1) misses.push(`duplicate meetings booked (${records.bookings.length})`);
  if (records.callbacks.length > 1) misses.push(`duplicate callbacks (${records.callbacks.length})`);
  if (!expected || typeof expected !== 'object') return misses;

  const count = (name: string, want: number | undefined, got: number) => {
    if (want !== undefined && want !== got) misses.push(`${name}: expected ${want}, got ${got}`);
  };
  count('meetings', expected.meetings, records.bookings.length);
  count('callbacks', expected.callbacks, records.callbacks.length);
  count('transfers', expected.transfers, records.transfers.length);

  if (expected.meeting_minutes !== undefined) {
    const got = records.bookings[0]?.durationMinutes;
    if (got !== expected.meeting_minutes) misses.push(`meeting length: expected ${expected.meeting_minutes} min, got ${got ?? 'none'}`);
  }
  if (expected.transfer_result !== undefined) {
    const got = records.transfers[0]?.result;
    if (got !== expected.transfer_result) misses.push(`transfer result: expected ${expected.transfer_result}, got ${got ?? 'none'}`);
  }
  if (expected.lead !== undefined) {
    const got = records.leads.length > 0;
    if (got !== expected.lead) misses.push(`lead record: expected ${expected.lead ? 'one' : 'none'}, got ${got ? records.leads.length : 'none'}`);
  }

  const alerts = new Set(records.alerts.map((a) => a.event));
  for (const event of expected.alerts_include ?? []) if (!alerts.has(event)) misses.push(`alert missing: ${event}`);
  for (const event of expected.alerts_exclude ?? []) if (alerts.has(event)) misses.push(`alert should not be sent: ${event}`);

  if (state) {
    if (expected.email_consent !== undefined && state.facts.emailConsent !== expected.email_consent) {
      misses.push(`email consent: expected ${expected.email_consent}, got ${state.facts.emailConsent}`);
    }
    if (expected.visitor_type !== undefined && state.visitorType !== expected.visitor_type) {
      misses.push(`visitor type: expected ${expected.visitor_type}, got ${state.visitorType ?? 'none'}`);
    }
    if (expected.product_interest !== undefined && state.facts.productInterest !== expected.product_interest) {
      misses.push(`product interest: expected ${expected.product_interest}, got ${state.facts.productInterest ?? 'none'}`);
    }
  } else if (expected.email_consent !== undefined || expected.visitor_type !== undefined || expected.product_interest !== undefined) {
    misses.push('session state not available for the fact checks');
  }
  return misses;
}
