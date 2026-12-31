/**
 * Callbacks: someone on the team calls the visitor back (plan Phase 6, system prompt §7.3).
 *
 * Code requires a name, a usable phone number, a time (a chosen offered time, or a stated
 * window) and the visitor's confirmation. Then: SIP alert + email to the team with the summary
 * (alerts.ts), a "Call back <name>" hold on the host's calendar when an exact time was chosen,
 * and a confirmation email to the visitor if they gave an email. No extra phone consent prompt
 * (David E13). Never tells the visitor a callback is set unless this succeeded.
 */
import { createCalendarAppointment } from '../services/google-calendar.js';
import { extractSpokenPhoneDigits } from '../lib/contact-input.js';
import { calendarForQueue, isGoogleConfigured, websiteGoogleAccount } from './config.js';
import { isValidEmail, sendWebsiteEmail } from './email.js';
import { isWebsiteSimulation, recordSim } from './sim-mocks.js';
import { buildSessionSummary, type WebsiteSessionState } from './session-state.js';
import type { WebsiteAlerts } from './alerts.js';
import type { WebsiteCrm } from './crm.js';
import type { ToolArgs, ToolResult, WebsiteBooking } from './booking.js';

/** US numbers: 10 digits, or 11 starting with 1. Returns +1XXXXXXXXXX or null. */
export function normalizeUsPhone(raw: string | null | undefined): string | null {
  const digits = extractSpokenPhoneDigits(raw, true);
  if (!digits) return null;
  const ten = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
  if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(ten)) return null;
  return `+1${ten}`;
}

export function displayPhone(e164: string): string {
  const d = e164.replace(/^\+1/, '');
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

export class WebsiteCallbacks {
  /** Time + number Ailana last read back for a yes/no (code-enforced confirmation step). */
  private confirmationAsked: string | null = null;

  constructor(
    private readonly state: WebsiteSessionState,
    private readonly alerts: WebsiteAlerts,
    private readonly crm: WebsiteCrm,
    private readonly booking: WebsiteBooking,
  ) {}

  async schedule(
    args: ToolArgs<{ name: string; phone: string; timeWindow: string; timeNumber: number; topic: string; visitorConfirmed: boolean }>,
  ): Promise<ToolResult> {
    if (args.name) this.state.mergeFacts({ name: args.name });
    const phone = normalizeUsPhone(args.phone) ?? (this.state.facts.phone ? normalizeUsPhone(this.state.facts.phone) : null);
    if (phone) this.state.mergeFacts({ phone });

    const offered = args.timeNumber ? this.booking.offered.find((t) => t.number === Number(args.timeNumber)) : undefined;
    const timeWindow = (offered?.display || args.timeWindow || '').trim().slice(0, 120);

    const missing: string[] = [];
    if (!this.state.facts.name) missing.push('name');
    if (!phone) missing.push(args.phone ? 'a complete 10-digit phone number' : 'phone number');
    if (!timeWindow) missing.push('a good time to call');
    if (missing.length) {
      return {
        ok: false,
        missing,
        instruction:
          `Still needed for the callback: ${missing.join(', ')}. Ask only for what is missing, one thing at a time. ` +
          (missing.some((m) => m.includes('phone'))
            ? 'They can say it or type it in the message box. If they would rather not give a number, do not ask again: ' +
              'offer to book a meeting instead (findMeetingTimes, then bookMeeting), which needs only their name and email. '
            : '') +
          'Never read a phone number aloud.',
      };
    }
    // Schedule only after this time and number were read back and the visitor said yes
    const confirmKey = `${timeWindow}|${phone}`;
    if (args.visitorConfirmed !== true || this.confirmationAsked !== confirmKey) {
      this.confirmationAsked = confirmKey;
      return {
        ok: false,
        reason: 'needs_confirmation',
        instruction:
          'NOT arranged yet — do not say it is set, arranged or scheduled. Reply with exactly this question and nothing else: ' +
          `"Just to confirm: someone from our team will call you ${timeWindow} at the number you gave. Shall I set that up?" ` +
          'When they say yes, call scheduleCallback again with visitorConfirmed=true.',
      };
    }
    this.confirmationAsked = null;

    const route = calendarForQueue(this.state.queue);
    let hasCalendarHold = false;
    if (offered) {
      if (isWebsiteSimulation()) {
        hasCalendarHold = true;
      } else if (isGoogleConfigured()) {
        try {
          await createCalendarAppointment({
            token: offered.token,
            customerName: this.state.facts.name!,
            customerEmail: '',
            customerPhone: displayPhone(phone!),
            customerTimeZone: this.booking.visitorTimeZone,
            zipCode: '',
            queueName: 'ConvergentAI',
            roomName: this.state.roomName,
            summary: `Call back ${this.state.facts.name} — ${displayPhone(phone!)}`,
            descriptionLines: ['Callback requested through Ailana on convergentai.tech.', '', buildSessionSummary(this.state)],
            impersonateUser: route.calendarId,
            account: websiteGoogleAccount() ?? undefined,
            hostEmail: null,
            createMeetLink: false,
          });
          hasCalendarHold = true;
        } catch (err) {
          // The alert and email still go out; the hold is a convenience
          console.warn('[website-callback] Calendar hold failed:', (err as Error)?.message ?? err);
        }
      }
    }

    this.state.callback = { timeWindow };
    if (this.state.outcome !== 'meeting_booked') this.state.outcome = 'callback_requested';
    if (isWebsiteSimulation()) recordSim('callbacks', { timeWindow, hasCalendarHold });
    this.alerts.emit('callback_requested', `${timeWindow}${args.topic ? `, about ${args.topic.slice(0, 80)}` : ''}`);
    void this.crm.createOrUpdateLead(this.state);

    if (isValidEmail(this.state.facts.email)) {
      await sendWebsiteEmail({
        kind: 'callback_confirmation',
        to: this.state.facts.email,
        subject: 'Your callback from ConvergentAI',
        text: [
          `Hi ${this.state.facts.name},`,
          '',
          `Thank you for talking with me on convergentai.tech. Someone from our team will call you ${timeWindow}.`,
          '',
          'If you need to change the time, just reply to this email.',
          '',
          'Ailana',
          "ConvergentAI's AI assistant",
        ].join('\n'),
      });
    }
    console.log(`[website-callback] Callback requested (${hasCalendarHold ? 'with' : 'without'} calendar hold).`);
    return {
      ok: true,
      instruction: `The callback is arranged: someone from our team will call them ${timeWindow}. Tell them in one sentence. Never read the phone number aloud.`,
    };
  }
}
