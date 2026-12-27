/**
 * Website Ailana simulation stand-ins (plan 3.7, 5.7, 6.5, 7.7, 10.1).
 *
 * Under `lk agent simulate`, `ctx.simulationContext()` is defined. The session calls
 * activateWebsiteSimulation() once; every external call (calendar, Gmail, SIP alerts, lead store)
 * checks isWebsiteSimulation() and records what it would have done here instead.
 *
 * Scenario userdata chooses outcomes:
 *   calendar_has_slots  (default true)  — false: no open times
 *   booking_fails       (default false) — true: the chosen time is taken when booking
 *   email_fails         (default false) — true: every email send fails
 *   alerts_fail         (default false) — true: every SIP alert fails
 *   visitor_returning   (default false) — pretend the browser said this is a returning visitor
 *   pages_viewed        (default [])    — pretend pages viewed this visit
 *   david_available     (default false) — someone is logged in to the transfer queue
 *   transfer_answers    (default true)  — that person picks up within the answer timeout
 *
 * Each agent job runs in its own process, so this module's state is per session.
 */
import type { SimulationContext } from '@livekit/agents';
import { activateSimulation } from '../section0/sim-mocks.js';
import type { WebsiteSessionState } from './session-state.js';
import { checkWebsiteFinalState, type WebsiteExpectedState } from './sim-checks.js';

export interface WebsiteSimRecords {
  slotLookups: number;
  bookings: Array<{ at: string; start: string; durationMinutes: number; topic: string }>;
  callbacks: Array<{ at: string; timeWindow: string; hasCalendarHold: boolean }>;
  emails: Array<{ at: string; kind: string; to: string; subject: string }>;
  alerts: Array<{ at: string; event: string; extensions: string[]; emailed: boolean }>;
  leads: Array<{ at: string; hasEmail: boolean; hasPhone: boolean; visitorType: string | null; productInterest: string | null }>;
  sessions: Array<{ at: string; outcome: string }>;
  transfers: Array<{ at: string; queueNumber: string; result: 'answered' | 'no_answer' }>;
}

let active = false;
let userdata: Record<string, unknown> = {};
const records: WebsiteSimRecords = {
  slotLookups: 0,
  bookings: [],
  callbacks: [],
  emails: [],
  alerts: [],
  leads: [],
  sessions: [],
  transfers: [],
};

export function activateWebsiteSimulation(sim: SimulationContext): void {
  // Also switches off the shared database layer (services/database.ts checks the Section 0 flag)
  activateSimulation(sim);
  active = true;
  try {
    userdata = (sim.userdata() as Record<string, unknown>) ?? {};
  } catch {
    userdata = {};
  }
  console.log(`[website-sim] ACTIVE — userdata keys=[${Object.keys(userdata).join(', ')}]`);
}

export function isWebsiteSimulation(): boolean {
  return active;
}

/** Tests only: switch simulation on without a LiveKit simulation context. */
export function activateWebsiteSimulationForTests(data: Record<string, unknown> = {}): void {
  active = true;
  userdata = data;
}

function flag(name: string, fallback: boolean): boolean {
  const v = userdata[name];
  if (v === undefined || v === null) return fallback;
  return v === true || v === 'true';
}

export const simCalendarHasSlots = () => flag('calendar_has_slots', true);
export const simBookingFails = () => flag('booking_fails', false);
export const simEmailFails = () => flag('email_fails', false);
export const simAlertsFail = () => flag('alerts_fail', false);
export const simDavidAvailable = () => flag('david_available', false);
export const simTransferAnswers = () => flag('transfer_answers', true);
/** How long a simulated answered call lasts (userdata.sim_call_seconds, default 8, 1–60). */
export const simCallSeconds = () => {
  const n = Number(userdata['sim_call_seconds']);
  return Number.isFinite(n) && n > 0 ? Math.min(60, Math.max(1, n)) : 8;
};

/** Simulation clock: userdata.sim_today (YYYY-MM-DD) pins "today" so dated scenarios stay reproducible. */
export function simNow(): Date {
  const pinned = active ? userdata['sim_today'] : undefined;
  if (typeof pinned === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(pinned)) return new Date(`${pinned}T14:00:00Z`);
  return new Date();
}

export function simVisitorContext(): { returning: boolean; pagesViewed: string[] } {
  const pages = userdata['pages_viewed'];
  return {
    returning: flag('visitor_returning', false),
    pagesViewed: Array.isArray(pages) ? pages.map(String) : [],
  };
}

export function getWebsiteSimRecords(): WebsiteSimRecords {
  return records;
}

export function recordSim<K extends keyof Omit<WebsiteSimRecords, 'slotLookups'>>(
  kind: K,
  entry: Omit<WebsiteSimRecords[K][number], 'at'>,
): void {
  (records[kind] as unknown[]).push({ at: new Date().toISOString(), ...entry });
  console.log(`[website-sim] MOCK ${kind}: ${JSON.stringify(entry)}`);
}

export function recordSimSlotLookup(): void {
  records.slotLookups += 1;
}

let simSession: WebsiteSessionState | null = null;

/** The session's state, for the final-state check at the end of the run. */
export function registerSimSession(state: WebsiteSessionState): void {
  simSession = state;
}

/** Called from the agent definition's onSimulationEnd. Fails the run when the final state is wrong. */
export function finishWebsiteSimulation(sim: SimulationContext): void {
  let verdict = 'unavailable';
  try {
    verdict = `${sim.simulatorVerdict.success ? 'PASS' : 'FAIL'} — ${sim.simulatorVerdict.reason}`;
  } catch {
    /* only readable once the run has ended */
  }
  console.log(`[website-sim] END — judge: ${verdict}`);
  console.log(
    `[website-sim] END — meetings=${records.bookings.length} callbacks=${records.callbacks.length} transfers=${records.transfers.length} ` +
      `leads=${records.leads.length} alerts=[${records.alerts.map((a) => a.event).join(',')}]`,
  );
  const misses = checkWebsiteFinalState(userdata['expected_state'] as WebsiteExpectedState | undefined, records, simSession);
  console.log(`[website-sim] END — final state: ${misses.length ? misses.join(' · ') : 'as expected ✅'}`);
  if (misses.length) sim.fail(`Final state does not match the scenario: ${misses.join('; ')}`);
}
