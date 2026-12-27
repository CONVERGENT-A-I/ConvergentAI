/**
 * Website Ailana LLM tools (plan 3.2, 3.3, 5.3, 6.1).
 *
 * The LLM only translates what the visitor said into fields and choices. Code (session-state,
 * booking, callback, alerts, crm) decides what is missing, what is qualified, and what happens.
 * Tool results say exactly what the LLM may tell the visitor.
 */
import { llm } from '@livekit/agents';
import { z } from 'zod';
import { PRODUCT_INTERESTS } from './config.js';
import { isValidEmail } from './email.js';
import { normalizeUsPhone } from './callback.js';
import { EMAIL_GIVE_UP_INSTRUCTION, EMAIL_RETRY_LIMIT, type WebsiteSessionState } from './session-state.js';
import type { WebsiteAlerts } from './alerts.js';
import type { WebsiteCrm } from './crm.js';
import type { ToolArgs, WebsiteBooking } from './booking.js';
import type { WebsiteCallbacks } from './callback.js';
import type { WebsiteTransfer } from './transfer.js';

export interface WebsiteToolDeps {
  state: WebsiteSessionState;
  alerts: WebsiteAlerts;
  crm: WebsiteCrm;
  booking: WebsiteBooking;
  callbacks: WebsiteCallbacks;
  transfer: WebsiteTransfer;
}

const optionalText = (description: string) => z.string().max(200).optional().describe(description);

/** Apply stated facts, then let code react (qualified-lead alert, lead record). Shared with tests. */
export function applyVisitorFacts(
  deps: Pick<WebsiteToolDeps, 'state' | 'alerts' | 'crm'>,
  args: ToolArgs<{
    name: string;
    institution: string;
    role: string;
    visitorType: 'credit_union' | 'cuso' | 'other';
    productInterest: (typeof PRODUCT_INTERESTS)[number];
    email: string;
    phone: string;
    emailConsent: boolean;
  }>,
): { recorded: string[]; problems: string[] } {
  const { state, alerts, crm } = deps;
  const problems: string[] = [];
  const update: Parameters<WebsiteSessionState['mergeFacts']>[0] = {};
  if (args.name) update.name = args.name;
  if (args.institution) update.institution = args.institution;
  if (args.role) update.role = args.role;
  if (args.visitorType) update.visitorType = args.visitorType;
  if (args.productInterest) update.productInterest = args.productInterest;
  if (args.email) {
    if (isValidEmail(args.email)) update.email = args.email.trim();
    else {
      state.failedEmailAttempts += 1;
      problems.push(
        state.failedEmailAttempts >= EMAIL_RETRY_LIMIT
          ? EMAIL_GIVE_UP_INSTRUCTION
          : 'email looks incomplete — ask them to type it in the message box',
      );
    }
  }
  if (args.phone) {
    const phone = normalizeUsPhone(args.phone);
    if (phone) update.phone = phone;
    else problems.push('phone number looks incomplete — ask for the full 10-digit number');
  }
  if (args.emailConsent === true) update.emailConsent = true;

  const recorded = state.mergeFacts(update);
  if (state.isQualified) alerts.emit('qualified_lead');
  if (recorded.length && state.hasContact) {
    if (state.outcome === 'engaged' || state.outcome === 'not_engaged') state.outcome = 'lead_captured';
    void crm.createOrUpdateLead(state);
  }
  return { recorded, problems };
}

export function buildWebsiteTools(deps: WebsiteToolDeps) {
  const { booking, callbacks, transfer } = deps;

  const recordVisitorFacts = llm.tool({
    description:
      'Save facts the visitor has stated about themselves: name, institution, role, whether they are a credit union or CUSO, ' +
      'the product they are interested in, email, phone, or that they agreed to receive the conversation summary email. ' +
      'Call it only when the visitor states something new or corrects something; pass only those fields.',
    parameters: z.object({
      name: optionalText("Visitor's name."),
      institution: optionalText('Credit union, CUSO or company name.'),
      role: optionalText("Visitor's job title or role."),
      visitorType: z.enum(['credit_union', 'cuso', 'other']).optional().describe('What kind of organization they represent.'),
      productInterest: z.enum(PRODUCT_INTERESTS).optional().describe('Main product or topic they are interested in.'),
      email: optionalText('Email address exactly as the visitor gave it.'),
      phone: optionalText('Phone number as the visitor gave it.'),
      emailConsent: z.boolean().optional().describe('true only if the visitor said yes to receiving the conversation summary by email.'),
    }),
    execute: async (args) => {
      const { recorded, problems } = applyVisitorFacts(deps, args);
      console.log(`[website-tools] recordVisitorFacts: ${recorded.join(', ') || 'nothing new'}${problems.length ? ` | ${problems.length} problem(s)` : ''}`);
      return {
        ok: true,
        recorded,
        ...(problems.length ? { problems } : {}),
        instruction:
          (problems.length ? `${problems.join('; ')}. ` : '') +
          'Continue the conversation naturally. Acknowledge new details in a few words at most. Never read an email address or phone number aloud.',
      };
    },
  });

  const findMeetingTimes = llm.tool({
    description:
      'Look up open times with the ConvergentAI team. Use when the visitor wants a demo or a meeting later ' +
      '(purpose "meeting"), or wants a callback at an exact time (purpose "callback"). Returns 2–3 times to offer.',
    parameters: z.object({
      purpose: z.enum(['meeting', 'callback']).describe('"meeting" for a video meeting, "callback" for a phone callback.'),
      durationMinutes: z.number().int().optional().describe('30 by default; 15 if they only want a quick question or overview.'),
      preferredDate: z.string().optional().describe('A specific day the visitor asked for, as YYYY-MM-DD.'),
    }),
    execute: async (args) => {
      const result = await booking.findTimes(args);
      console.log(`[website-tools] findMeetingTimes(${args.purpose}): ${result.ok ? 'times offered' : String(result.reason)}`);
      return result;
    },
  });

  const bookMeeting = llm.tool({
    description:
      'Book one of the times from findMeetingTimes. Call it as soon as the visitor picks a time, with visitorConfirmed=false: ' +
      'it says what is still missing, then gives you the exact question to confirm the booking. Call again with ' +
      'visitorConfirmed=true only after they say yes to that question. Only an ok:true result means it is booked.',
    parameters: z.object({
      timeNumber: z.number().int().describe('Number of the chosen time from findMeetingTimes.'),
      name: optionalText("Visitor's name."),
      email: optionalText('Email exactly as given (a typed email is already saved).'),
      phone: optionalText('Phone number, if they gave one.'),
      topic: optionalText('What they want to discuss, in a few words.'),
      visitorConfirmed: z.boolean().describe('true only after the visitor said yes to the confirmation question this tool gave you.'),
    }),
    execute: async (args) => {
      const result = await booking.book(args);
      console.log(`[website-tools] bookMeeting: ${result.ok ? 'booked' : String(result.reason ?? (result.missing as string[] | undefined)?.join(','))}`);
      return result;
    },
  });

  const scheduleCallback = llm.tool({
    description:
      'Arrange for someone from the ConvergentAI team to call the visitor back. Needs their name, phone number, and either ' +
      'a time window they stated or a time number from findMeetingTimes(purpose "callback"). Call it with visitorConfirmed=false ' +
      'as soon as you have them: it says what is missing, then gives you the exact question to confirm. Call again with ' +
      'visitorConfirmed=true only after they say yes to that question. Only an ok:true result means it is arranged.',
    parameters: z.object({
      name: optionalText("Visitor's name."),
      phone: optionalText('Phone number as given.'),
      timeWindow: optionalText('When to call, in the visitor\'s words, e.g. "tomorrow afternoon".'),
      timeNumber: z.number().int().optional().describe('Chosen time number from findMeetingTimes, if one was picked.'),
      topic: optionalText('What they want to talk about.'),
      visitorConfirmed: z.boolean().describe('true only after the visitor said yes to the confirmation question this tool gave you.'),
    }),
    execute: async (args) => {
      const result = await callbacks.schedule(args);
      console.log(`[website-tools] scheduleCallback: ${result.ok ? 'arranged' : String(result.reason ?? (result.missing as string[] | undefined)?.join(','))}`);
      return result;
    },
  });

  const requestLiveTransfer = llm.tool({
    description:
      'Connect the visitor live by phone audio with someone on the ConvergentAI team, right now, from this page. Use when ' +
      'they ask to talk to a person, a human, sales, or David now. The tool checks whether someone is free and says ' +
      'exactly what to say; pass visitorConfirmed=true only after they said yes to being connected.',
    parameters: z.object({
      topic: optionalText('What they want to talk about, in a few words.'),
      visitorConfirmed: z.boolean().describe('true only after the visitor said yes to "Ready for me to connect you?"'),
    }),
    execute: async (args) => {
      const result = await transfer.request(args);
      console.log(`[website-tools] requestLiveTransfer: ${result.ok ? 'connecting' : String(result.reason)}`);
      return result;
    },
  });

  return { recordVisitorFacts, findMeetingTimes, bookMeeting, scheduleCallback, requestLiveTransfer };
}
