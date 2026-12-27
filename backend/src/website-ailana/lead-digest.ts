/**
 * Daily email digest of new Website Ailana leads for the team (plan 7.8 — how David sees leads
 * until the CRM has screens). Runs in the API server process. Each lead appears in exactly one
 * digest, even with several servers running (crm.claimLeadsForDigest marks them atomically).
 *
 *   WEBSITE_LEAD_DIGEST_ENABLED  default: on in production only (needs the database)
 *   WEBSITE_LEAD_DIGEST_HOUR     hour of day to send, in America/New_York (default 8)
 */
import { alertEmails, teamSendsEnabled } from './config.js';
import { sendWebsiteEmail } from './email.js';
import { websiteCrm, type LeadRecord } from './crm.js';
import { isDatabaseEnabled } from '../services/database.js';

const CHECK_EVERY_MS = 15 * 60_000;
const DIGEST_TIME_ZONE = 'America/New_York';

export function buildDigestText(leads: LeadRecord[]): string {
  const lines = [`${leads.length} new website lead${leads.length === 1 ? '' : 's'} from Ailana:`, ''];
  for (const lead of leads) {
    lines.push(
      `• ${lead.name ?? 'Name not given'}${lead.institution ? ` — ${lead.institution}` : ''}`,
      `  ${[lead.email, lead.phone].filter(Boolean).join(' · ') || 'no contact'}`,
      `  Type: ${lead.visitorType ?? 'unknown'} · Interest: ${lead.productInterest ?? 'not stated'}`,
      lead.meetingAt ? `  Meeting: ${lead.meetingAt.toISOString()}` : '',
      lead.callbackWindow ? `  Callback: ${lead.callbackWindow}` : '',
      '',
    );
  }
  return lines.filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n');
}

function hourIn(timeZone: string, date = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(date));
}

export async function sendLeadDigestNow(): Promise<number> {
  const leads = await websiteCrm.claimLeadsForDigest();
  if (!leads.length) return 0;
  const text = buildDigestText(leads);
  await Promise.all(
    alertEmails().map((to) =>
      sendWebsiteEmail({ kind: 'lead_digest', to, subject: `Ailana — ${leads.length} new website lead${leads.length === 1 ? '' : 's'}`, text }),
    ),
  );
  console.log(`[website-digest] Sent digest of ${leads.length} lead(s).`);
  return leads.length;
}

export function startLeadDigest(): void {
  if (!teamSendsEnabled('WEBSITE_LEAD_DIGEST_ENABLED')) {
    console.log('[website-digest] Daily lead digest off here (WEBSITE_LEAD_DIGEST_ENABLED).');
    return;
  }
  if (!isDatabaseEnabled()) {
    console.log('[website-digest] Database not enabled — daily lead digest off.');
    return;
  }
  const sendHour = Math.max(0, Math.min(23, Number(process.env.WEBSITE_LEAD_DIGEST_HOUR ?? 8)));
  let lastDay = '';
  const timer = setInterval(() => {
    const now = new Date();
    const day = now.toLocaleDateString('en-CA', { timeZone: DIGEST_TIME_ZONE });
    if (hourIn(DIGEST_TIME_ZONE, now) !== sendHour || day === lastDay) return;
    lastDay = day;
    sendLeadDigestNow().catch((err) => console.warn('[website-digest] Failed:', (err as Error)?.message ?? err));
  }, CHECK_EVERY_MS);
  timer.unref?.();
  console.log(`[website-digest] Daily lead digest at ${sendHour}:00 ${DIGEST_TIME_ZONE}.`);
}
