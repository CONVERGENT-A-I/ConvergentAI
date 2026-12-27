/**
 * Team alerts for Website Ailana (plan Phase 5, system prompt §8.1).
 *
 * Channels (David, 27 Dec): a SIP message via FSPBX to each WEBSITE_ALERT_EXTENSIONS extension
 * (1101) for every event — same two delivery paths as the CTA transfer alert (Ringotel push +
 * FreeSWITCH SIP MESSAGE, delivered if either works) — plus an email to WEBSITE_ALERT_EMAILS for
 * "meeting booked" and "qualified lead". No SMS (out of scope).
 *
 * One alert per event per session. Alerts are fire-and-forget: they never block or fail the
 * conversation, and failures are only logged.
 */
import { alertEmails, alertExtensions, sipDomain, teamSendsEnabled } from './config.js';
import { sendWebsiteEmail } from './email.js';
import { isWebsiteSimulation, recordSim, simAlertsFail } from './sim-mocks.js';
import { buildSessionSummary, interestLabel, type WebsiteSessionState } from './session-state.js';

export type WebsiteAlertEvent =
  | 'new_visitor'
  | 'conversation_started'
  | 'qualified_lead'
  | 'transfer_requested'
  | 'meeting_booked'
  | 'callback_requested'
  | 'high_intent';

/** Events that also get an email (David Q4 / plan 5.1). */
const EMAILED_EVENTS = new Set<WebsiteAlertEvent>(['meeting_booked', 'qualified_lead', 'callback_requested']);

const MAX_SIP_CHARS = 480;

export function alertText(event: WebsiteAlertEvent, state: WebsiteSessionState, detail = ''): string {
  const who = [state.facts.name, state.facts.institution].filter(Boolean).join(', ');
  const type = state.visitorType === 'cuso' ? 'CUSO' : state.visitorType === 'credit_union' ? 'credit union' : null;
  const page = state.browser.currentPage || 'home page';
  switch (event) {
    case 'new_visitor':
      return `Ailana: New visitor on convergentai.tech (${page})${state.browser.returning ? ' — returning visitor' : ''}.`;
    case 'conversation_started':
      return `Ailana: Active conversation started${type ? ` — ${type}` : ''} (by ${state.engagedBy ?? 'voice'}).`;
    case 'qualified_lead':
      return `Ailana: Qualified lead — ${interestLabel(state.facts.productInterest)}${who ? `, ${who}` : ''}${type ? ` (${type})` : ''}.`;
    case 'transfer_requested':
      return `Ailana: Transfer requested — ${interestLabel(state.facts.productInterest)}${who ? `, ${who}` : ''}. ${detail}`.trim();
    case 'meeting_booked':
      return `Ailana: Meeting booked — ${detail}${who ? `, ${who}` : ''}, topic: ${interestLabel(state.facts.productInterest)}.`;
    case 'callback_requested':
      return `Ailana: Callback requested — ${who || 'visitor'}${state.facts.phone ? ` at ${state.facts.phone}` : ''}, ${detail}.`;
    case 'high_intent':
      return `Ailana: High-intent visitor — ${detail}.`;
  }
}

async function sendSipAlert(extension: string, body: string): Promise<boolean> {
  const [{ sendRingotelAlert }, { sendSipMessage }] = await Promise.all([
    import('../utils/sipTransfer.js'),
    import('../utils/fsMessage.js'),
  ]);
  const [ringotel, sip] = await Promise.allSettled([
    sendRingotelAlert(extension, body),
    sendSipMessage(extension, sipDomain(), body),
  ]);
  return (ringotel.status === 'fulfilled' && ringotel.value) || (sip.status === 'fulfilled' && sip.value);
}

export class WebsiteAlerts {
  private sent = new Set<WebsiteAlertEvent>();
  /** Pending sends, so tests and shutdown can wait for them. */
  private pending: Promise<unknown>[] = [];

  constructor(private readonly state: WebsiteSessionState) {}

  hasSent(event: WebsiteAlertEvent): boolean {
    return this.sent.has(event);
  }

  /** Fire-and-forget. Returns false if this event was already sent this session. */
  emit(event: WebsiteAlertEvent, detail = ''): boolean {
    if (this.sent.has(event)) return false;
    this.sent.add(event);
    const body = alertText(event, this.state, detail).slice(0, MAX_SIP_CHARS);
    const extensions = alertExtensions();
    const emailed = EMAILED_EVENTS.has(event);

    if (isWebsiteSimulation()) {
      recordSim('alerts', { event, extensions, emailed });
      if (simAlertsFail()) console.warn(`[website-alerts] simulated SIP alert failure for ${event}`);
      return true;
    }
    if (!teamSendsEnabled('WEBSITE_ALERTS_ENABLED')) {
      console.log(`[website-alerts] ${event}: alerts off here (WEBSITE_ALERTS_ENABLED) — not sent to ${extensions.length} extension(s).`);
      return true;
    }

    const work = (async () => {
      const results = await Promise.allSettled(extensions.map((ext) => sendSipAlert(ext, body)));
      const reached = extensions.filter((_, i) => results[i]?.status === 'fulfilled' && (results[i] as PromiseFulfilledResult<boolean>).value);
      console.log(`[website-alerts] ${event}: SIP reached ${reached.length}/${extensions.length}${reached.length ? ` [${reached.join(',')}]` : ''}`);
      if (emailed) {
        const subject = body.replace(/^Ailana: /, 'Ailana — ').replace(/\.$/, '');
        const text = `${body}\n\n${buildSessionSummary(this.state)}\n\nSession: ${this.state.roomName}`;
        await Promise.all(alertEmails().map((to) => sendWebsiteEmail({ kind: 'alert', to, subject, text })));
      }
    })().catch((err) => console.warn(`[website-alerts] ${event} failed:`, (err as Error)?.message ?? err));
    this.pending.push(work);
    return true;
  }

  /** Wait for alerts already started (used at session shutdown and in tests). */
  async flush(): Promise<void> {
    await Promise.allSettled(this.pending);
  }
}
