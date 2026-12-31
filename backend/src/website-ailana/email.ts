/**
 * Website Ailana email sender (plan 3.5, 5.1, 6.2, 6.3, 7.3, 7.8).
 *
 * Sends as WEBSITE_EMAIL_FROM (ailana@convergentai.tech) with the display name
 * "Ailana — ConvergentAI", through the Gmail API using the backend's Google service account with
 * domain-wide delegation (G1). No user passwords are involved. Under simulation nothing is sent.
 * Never throws: callers get { sent, error } so a failed email never breaks the conversation.
 */
import { google } from 'googleapis';
import { emailSender, isGoogleConfigured, websiteGoogleAccount, type WebsiteQueue } from './config.js';
import { isWebsiteSimulation, recordSim, simEmailFails } from './sim-mocks.js';

export type WebsiteEmailKind =
  | 'meeting_confirmation'
  | 'meeting_notice'
  | 'callback_confirmation'
  | 'callback_notice'
  | 'alert'
  | 'recap'
  | 'resources'
  | 'lead_digest';

export interface WebsiteEmail {
  kind: WebsiteEmailKind;
  to: string;
  subject: string;
  text: string;
  /** Recap sender can differ per queue (7.3). */
  queue?: WebsiteQueue;
}

export interface WebsiteEmailResult {
  sent: boolean;
  error: string | null;
}

const EMAIL_RE = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export function isValidEmail(value: string | null | undefined): value is string {
  return !!value && value.length <= 254 && EMAIL_RE.test(value.trim());
}

/** RFC 2047 encoded-word for non-ASCII headers (the display name has an em dash). */
function encodeHeader(value: string): string {
  return /^[\x00-\x7F]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

function credentials(): { client_email: string; private_key: string } {
  const own = websiteGoogleAccount();
  if (own) return own;
  const json = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (json) {
    const parsed = JSON.parse(json) as { client_email?: string; private_key?: string };
    if (parsed.client_email && parsed.private_key) return { client_email: parsed.client_email, private_key: parsed.private_key };
  }
  const clientEmail = process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
  const privateKey = process.env.GOOGLE_PRIVATE_KEY?.replace(/\\n/g, '\n');
  if (!clientEmail || !privateKey) throw new Error('Google credentials are not configured');
  return { client_email: clientEmail, private_key: privateKey };
}

export function buildRawEmail(from: { address: string; name: string }, email: WebsiteEmail): string {
  const headers = [
    `From: ${encodeHeader(from.name)} <${from.address}>`,
    `To: ${email.to}`,
    `Subject: ${encodeHeader(email.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 8bit',
  ];
  return Buffer.from([...headers, '', email.text.replace(/\r?\n/g, '\r\n')].join('\r\n'), 'utf8').toString('base64url');
}

export async function sendWebsiteEmail(email: WebsiteEmail): Promise<WebsiteEmailResult> {
  if (!isValidEmail(email.to)) return { sent: false, error: 'invalid recipient' };

  if (isWebsiteSimulation()) {
    recordSim('emails', { kind: email.kind, to: email.to.replace(/^[^@]+/, '***'), subject: email.subject });
    return simEmailFails() ? { sent: false, error: 'simulated email failure' } : { sent: true, error: null };
  }

  if (!isGoogleConfigured()) {
    console.warn(`[website-email] Google not configured — ${email.kind} email not sent.`);
    return { sent: false, error: 'email not configured' };
  }

  const from = emailSender(email.queue);
  try {
    const auth = new google.auth.GoogleAuth({
      credentials: credentials(),
      scopes: ['https://www.googleapis.com/auth/gmail.send'],
      clientOptions: { subject: from.address },
    });
    const gmail = google.gmail({ version: 'v1', auth });
    const response = await gmail.users.messages.send({ userId: 'me', requestBody: { raw: buildRawEmail(from, email) } });
    const sent = Boolean(response.data.id);
    console.log(`[website-email] ${email.kind} ${sent ? 'sent' : 'not confirmed'}.`);
    return { sent, error: sent ? null : 'no message id returned' };
  } catch (err) {
    const e = err as { response?: { data?: { error?: { message?: string } } }; message?: string };
    const message = (e?.response?.data?.error?.message || e?.message || String(err)).slice(0, 300);
    console.warn(`[website-email] ${email.kind} failed: ${message}`);
    return { sent: false, error: message };
  }
}
