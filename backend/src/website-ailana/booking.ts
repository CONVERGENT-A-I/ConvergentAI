/**
 * Meetings with the ConvergentAI team, booked by voice (plan Phase 3, system prompt §7.2).
 *
 * Calendar: WEBSITE_CALENDAR_ROUTING_JSON (david@convergentai.tech for launch), reached through the
 * backend's Google service account acting as the calendar owner (G1). 30 min by default, 15 min for
 * a quick question. Code keeps the offered times and refuses to book until it has a chosen time,
 * a name, a valid email and the visitor's confirmation. Under simulation nothing external is called.
 */
import { createCalendarAppointment, listAvailableSlots, type SchedulingRoute } from '../services/google-calendar.js';
import { calendarForQueue, isGoogleConfigured, websiteGoogleAccount, type WebsiteCalendarRoute } from './config.js';
import { isValidEmail, sendWebsiteEmail } from './email.js';
import { isWebsiteSimulation, recordSim, recordSimSlotLookup, simBookingFails, simCalendarHasSlots, simNow } from './sim-mocks.js';
import { buildSessionSummary, EMAIL_GIVE_UP_INSTRUCTION, EMAIL_RETRY_LIMIT, interestLabel, type WebsiteSessionState } from './session-state.js';
import { meetingDetailsQuestion } from './turn-notes.js';
import type { WebsiteAlerts } from './alerts.js';
import type { WebsiteCrm } from './crm.js';

export interface OfferedTime {
  number: number;
  start: string;
  end: string;
  display: string;
  durationMinutes: number;
  /** Signed booking token from the calendar service (never shown to the LLM). */
  token: string;
}

export type ToolResult = Record<string, unknown> & { ok: boolean; instruction: string };

/** Tool arguments: every field optional and may arrive as undefined (exactOptionalPropertyTypes). */
export type ToolArgs<T> = { [K in keyof T]?: T[K] | undefined };

/** No times to offer (none open, or the look-up failed): straight to David's callback line, no reason given. */
const NO_TIMES_INSTRUCTION =
  'Do not offer or invent any time, and do not mention a calendar, availability or any system. Reply with exactly this ' +
  'and nothing else: "I can have someone from our team call you back at a time that works for you. What number should they reach you at, and when is a good time?" ' +
  'If they would rather pick a time themselves, they can use the "Schedule a Demo" button on this page.';

const OFFER_COUNT = 3;
const SPREAD_MS = 3 * 60 * 60_000;

/** Never read contact details aloud (system prompt §6). */
const NO_READ_BACK = 'Never read an email address or phone number aloud; say "I have your contact details."';

export function formatForVisitor(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
}

/** 2–3 times spread across the day/week rather than three back-to-back slots. */
export function spreadTimes<T extends { start: string }>(slots: T[], count = OFFER_COUNT): T[] {
  const picked: T[] = [];
  for (const slot of slots) {
    const t = new Date(slot.start).getTime();
    if (picked.every((p) => Math.abs(new Date(p.start).getTime() - t) >= SPREAD_MS)) picked.push(slot);
    if (picked.length >= count) break;
  }
  return picked;
}

/** Simulation: the next business days at 10:00 and 14:00 Eastern; only that day if one was asked for. */
function simulatedSlots(durationMinutes: number, preferredDate: string | undefined, timeZone: string): Array<{ start: string; end: string; token: string }> {
  const out: Array<{ start: string; end: string; token: string }> = [];
  const day = simNow();
  for (let i = 0; i < 30 && out.length < (preferredDate ? 20 : 4); i++) {
    day.setUTCDate(day.getUTCDate() + 1);
    const weekday = day.getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    for (const hourUtc of [15, 19]) {
      const start = new Date(Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), hourUtc, 0));
      out.push({ start: start.toISOString(), end: new Date(start.getTime() + durationMinutes * 60_000).toISOString(), token: `sim-${out.length}` });
    }
  }
  if (!preferredDate) return out;
  // Same day check as the real lookup: the calendar's local date
  return out.filter((s) => new Date(s.start).toLocaleDateString('en-CA', { timeZone }) === preferredDate);
}

function schedulingRoute(route: WebsiteCalendarRoute, queue: string): SchedulingRoute {
  return {
    queueExtension: queue,
    queueName: 'ConvergentAI',
    stateCode: '',
    calendars: [{ calendarId: route.calendarId, loanOfficerName: route.hostName, loanOfficerEmail: route.hostEmail, timeZone: route.timeZone }],
  };
}

export class WebsiteBooking {
  offered: OfferedTime[] = [];
  /** Times found to be taken when booking: never offered again in this session. */
  private takenStarts = new Set<string>();
  demoRequested = false;
  /** Offered time Ailana last read back for a yes/no (code-enforced confirmation step). */
  private confirmationAsked: number | null = null;
  /** The institution / what-to-cover question goes out once per session; skipping it never blocks a booking. */
  private detailsQuestionGiven = false;

  /** The extra question to ask with the name and email, the first time only; '' when nothing is missing. */
  private detailsAsk(): string {
    if (this.detailsQuestionGiven) return '';
    const question = meetingDetailsQuestion(this.state);
    if (!question) return '';
    this.detailsQuestionGiven = true;
    return (
      `In the same message where you ask for their name and email, also ask once: "${question}" ` +
      'Save their answer with recordVisitorFacts (institution, credit union or CUSO, product interest) and pass anything ' +
      'else they want covered as the bookMeeting topic. If they skip it, book anyway and never ask it again. '
    );
  }

  constructor(
    private readonly state: WebsiteSessionState,
    private readonly alerts: WebsiteAlerts,
    private readonly crm: WebsiteCrm,
  ) {}

  private get route(): WebsiteCalendarRoute {
    return calendarForQueue(this.state.queue);
  }

  /** Meeting length for this session: 30 by default, 15 once the visitor asks for a quick one. */
  private meetingMinutes: 15 | 30 = 30;

  /** Visitor's own time zone when the browser told us, else the host's. */
  get visitorTimeZone(): string {
    return this.state.browser.timeZone || this.route.timeZone;
  }

  async findTimes(args: ToolArgs<{ durationMinutes: number; preferredDate: string; purpose: 'meeting' | 'callback' }>): Promise<ToolResult> {
    const purpose = args.purpose ?? 'meeting';
    // A length the visitor chose stays until they change it — a later lookup (another day) often omits it
    if (purpose === 'meeting' && (args.durationMinutes === 15 || args.durationMinutes === 30)) this.meetingMinutes = args.durationMinutes;
    const durationMinutes = purpose === 'callback' ? 15 : this.meetingMinutes;
    const preferredDate = /^\d{4}-\d{2}-\d{2}$/.test(args.preferredDate ?? '') ? args.preferredDate : undefined;
    if (purpose === 'meeting') this.demoRequested = true;
    const signals = this.state.highIntentSignals(this.demoRequested);
    if (signals.length) this.alerts.emit('high_intent', signals.join(', '));

    let slots: Array<{ start: string; end: string; token: string }> = [];
    if (isWebsiteSimulation()) {
      recordSimSlotLookup();
      slots = simCalendarHasSlots() ? simulatedSlots(durationMinutes, preferredDate, this.route.timeZone) : [];
    } else if (!isGoogleConfigured()) {
      return {
        ok: false,
        reason: 'scheduling_unavailable',
        instruction: NO_TIMES_INSTRUCTION,
      };
    } else {
      try {
        const route = this.route;
        const found = await listAvailableSlots(schedulingRoute(route, this.state.queue), this.visitorTimeZone, 10, preferredDate, {
          durationMinutes,
          intervalMinutes: 30,
          impersonateUser: route.calendarId,
          account: websiteGoogleAccount() ?? undefined,
          maxSlots: 40,
        });
        slots = found.map((s) => ({ start: s.start, end: s.end, token: s.bookingToken }));
      } catch (err) {
        console.warn('[website-booking] Slot lookup failed:', (err as Error)?.message ?? err);
        return {
          ok: false,
          reason: 'lookup_failed',
          instruction: NO_TIMES_INSTRUCTION,
        };
      }
    }

    const picked = spreadTimes(slots.filter((s) => !this.takenStarts.has(s.start)));
    this.confirmationAsked = null;
    this.offered = picked.map((s, i) => ({
      number: i + 1,
      start: s.start,
      end: s.end,
      token: s.token,
      durationMinutes,
      display: formatForVisitor(s.start, this.visitorTimeZone),
    }));

    if (!this.offered.length) {
      return {
        ok: false,
        reason: preferredDate ? 'no_times_that_day' : 'no_times',
        instruction: preferredDate
          ? 'Reply with exactly this question and nothing else: "I don\'t have an open time that day. Would another day work, or would you prefer a callback?"'
          : NO_TIMES_INSTRUCTION,
      };
    }
    console.log(`[website-booking] Offered ${this.offered.length} ${durationMinutes}-min ${purpose} times.`);
    return {
      ok: true,
      durationMinutes,
      times: this.offered.map((t) => ({ number: t.number, when: t.display })),
      instruction:
        `Offer these ${this.offered.length} times briefly and ask which works. ` +
        (purpose === 'callback'
          ? 'Then call scheduleCallback with the chosen number.'
          : 'Before booking you need their name and email — ask them to type the email in the message box. ' +
            this.detailsAsk() +
            'When they pick a time, call bookMeeting with visitorConfirmed=false; it gives you the question to confirm it.'),
    };
  }

  async book(args: ToolArgs<{ timeNumber: number; name: string; email: string; phone: string; topic: string; visitorConfirmed: boolean }>): Promise<ToolResult> {
    if (args.name) this.state.mergeFacts({ name: args.name });
    // A typed email (captured exactly from the message box) wins over one heard by speech
    if (args.email && isValidEmail(args.email) && !this.state.facts.email) this.state.mergeFacts({ email: args.email.trim() });
    else if (args.email && !isValidEmail(args.email) && !isValidEmail(this.state.facts.email)) this.state.failedEmailAttempts += 1;
    if (args.phone) this.state.mergeFacts({ phone: args.phone });

    const time = this.offered.find((t) => t.number === Number(args.timeNumber));
    const missing: string[] = [];
    if (!time) missing.push('time');
    if (!this.state.facts.name) missing.push('name');
    if (!isValidEmail(this.state.facts.email)) missing.push('email');
    if (missing.length) {
      return {
        ok: false,
        missing,
        instruction:
          (!this.offered.length ? 'Call findMeetingTimes first. ' : '') +
          `Still needed before booking: ${missing.join(', ')}. Ask only for what is missing, one thing at a time. ` +
          (missing.includes('name') || missing.includes('email') ? this.detailsAsk() : '') +
          (missing.includes('email')
            ? this.state.failedEmailAttempts >= EMAIL_RETRY_LIMIT
              ? `${EMAIL_GIVE_UP_INSTRUCTION} `
              : 'Ask them to type their email in the message box. '
            : '') +
          NO_READ_BACK,
      };
    }
    // Book only after this exact time was read back and the visitor said yes — choosing a time is not a yes
    if (args.visitorConfirmed !== true || this.confirmationAsked !== time!.number) {
      this.confirmationAsked = time!.number;
      return {
        ok: false,
        reason: 'needs_confirmation',
        instruction:
          'NOT booked yet — do not say it is booked, set or scheduled. Reply with exactly this question and nothing else: ' +
          `"Just to confirm: ${time!.display}, for ${time!.durationMinutes} minutes, with the invite going to the email you gave. Shall I book it?" ` +
          'When they say yes, call bookMeeting again with visitorConfirmed=true. If they want a different time, call bookMeeting with that time number instead.',
      };
    }

    const route = this.route;
    const topic = (args.topic || interestLabel(this.state.facts.productInterest)).slice(0, 200);
    const name = this.state.facts.name!;
    const email = this.state.facts.email!;
    let meetLink: string | null = null;

    if (isWebsiteSimulation()) {
      if (simBookingFails()) return this.slotTaken(time!);
      recordSim('bookings', { start: time!.start, durationMinutes: time!.durationMinutes, topic });
    } else {
      try {
        const result = await createCalendarAppointment({
          token: time!.token,
          customerName: name,
          customerEmail: email,
          ...(this.state.facts.phone ? { customerPhone: this.state.facts.phone } : {}),
          customerNotes: topic,
          customerTimeZone: this.visitorTimeZone,
          zipCode: '',
          queueName: 'ConvergentAI',
          roomName: this.state.roomName,
          summary: `ConvergentAI ${time!.durationMinutes}-min meeting — ${name}${this.state.facts.institution ? ` (${this.state.facts.institution})` : ''}`,
          descriptionLines: ['Booked by Ailana on convergentai.tech.', '', buildSessionSummary(this.state), '', `Ailana session: ${this.state.roomName}`],
          impersonateUser: route.calendarId,
          account: websiteGoogleAccount() ?? undefined,
          hostEmail: null,
        });
        meetLink = result.meetLink;
      } catch (err) {
        const message = (err as Error)?.message ?? String(err);
        console.warn('[website-booking] Booking failed:', message);
        if (message.includes('SLOT_NO_LONGER_AVAILABLE')) return this.slotTaken(time!);
        return {
          ok: false,
          reason: 'booking_failed',
          instruction:
            'The booking did not go through. Do not say it is booked and do not mention any system. Apologize briefly ' +
            'and offer another time or a callback.',
        };
      }
    }

    this.state.meeting = { start: time!.start, display: time!.display, durationMinutes: time!.durationMinutes };
    this.state.outcome = 'meeting_booked';
    this.offered = [];
    this.confirmationAsked = null;
    this.alerts.emit('meeting_booked', `${time!.display} (${time!.durationMinutes} min)`);
    void this.crm.createOrUpdateLead(this.state);
    const confirmation = await sendWebsiteEmail({
      kind: 'meeting_confirmation',
      to: email,
      subject: `Your meeting with ConvergentAI — ${time!.display}`,
      text: [
        `Hi ${name},`,
        '',
        `Thank you for talking with me on convergentai.tech. Your ${time!.durationMinutes}-minute meeting with ${route.hostName} is booked for ${time!.display}.`,
        meetLink ? `Video link: ${meetLink}` : 'A calendar invitation with the meeting details is on its way.',
        '',
        `Topic: ${topic}`,
        '',
        'If you need to change the time, just reply to this email.',
        '',
        'Ailana',
        "ConvergentAI's AI assistant",
      ].join('\n'),
    });
    console.log(`[website-booking] Meeting booked (${time!.durationMinutes} min); confirmation email ${confirmation.sent ? 'sent' : 'not sent'}.`);
    return {
      ok: true,
      when: time!.display,
      instruction:
        `The meeting is booked for ${time!.display} with ${route.hostName}. Tell the visitor in one or two sentences ` +
        `and that a calendar invite is on its way to their email. ${NO_READ_BACK}`,
    };
  }

  private slotTaken(time: OfferedTime): ToolResult {
    this.takenStarts.add(time.start);
    this.confirmationAsked = null;
    this.offered = [];
    return {
      ok: false,
      reason: 'time_taken',
      instruction:
        'Not booked: someone else just took that time. Do not guess why and never mention a system or calendar. ' +
        'Say "I\'m sorry, that time was just taken." and call findMeetingTimes again to offer other times.',
    };
  }
}
