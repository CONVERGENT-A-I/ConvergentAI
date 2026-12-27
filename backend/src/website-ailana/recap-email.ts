/**
 * Conversation recap email to the visitor at the end of the session (plan 7.2, 7.3; prompt §9.3).
 * Only sent when the visitor gave an email AND agreed to receive the summary. Resources that are
 * not published yet are listed as "Coming soon". Sender can differ per queue (WEBSITE_EMAIL_FROM_BY_QUEUE_JSON).
 */
import { isValidEmail, sendWebsiteEmail } from './email.js';
import { buildSessionSummary, type WebsiteSessionState } from './session-state.js';
import { findResource, resourceLink } from './content-catalog.js';

export function buildRecapText(state: WebsiteSessionState): string {
  const lines = [
    `Hi ${state.facts.name ?? 'there'},`,
    '',
    'Thank you for spending time with me on convergentai.tech. Here is a short summary of our conversation.',
    '',
    buildSessionSummary(state, { forVisitor: true }),
  ];
  if (state.resourcesDiscussed.length) {
    lines.push('', 'Resources we discussed:');
    for (const r of state.resourcesDiscussed) {
      if (!r.available) {
        lines.push(`- ${r.title} (Coming soon)`);
        continue;
      }
      const resource = findResource(r.id);
      lines.push(resource ? `- ${r.title}: ${resourceLink(resource)}` : `- ${r.title}`);
    }
  }
  lines.push(
    '',
    state.meeting
      ? `Your meeting is booked for ${state.meeting.display}. The calendar invitation has the details.`
      : 'If you would like to continue the conversation, reply to this email and we will set up a time that works for you.',
    '',
    'Ailana',
    "ConvergentAI's AI assistant",
    '',
    'ConvergentAI is a technology provider and does not directly offer financial services, rates, approvals, or financial advice.',
  );
  return lines.join('\n');
}

/** Sends at most once per session. Returns true if sent. */
export async function sendRecapIfConsented(state: WebsiteSessionState): Promise<boolean> {
  if (state.recapSent || !state.facts.emailConsent || !isValidEmail(state.facts.email)) return false;
  state.recapSent = true;
  const result = await sendWebsiteEmail({
    kind: 'recap',
    to: state.facts.email,
    subject: 'Your conversation with Ailana — ConvergentAI',
    text: buildRecapText(state),
    queue: state.queue,
  });
  return result.sent;
}
