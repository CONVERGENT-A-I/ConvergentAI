/**
 * Website Ailana routing and contact settings (plan Phases 3, 5, 6, 7).
 *
 * Everything goes to David for launch (Dev-Team-Responses B5, C10, C11, D; Q1–Q3). Each setting is
 * list/queue based so more people can be added by environment variable, without code changes.
 * These are separate from the CTA's GOOGLE_CALENDAR_ROUTING_JSON / GOOGLE_BOOKING_* settings.
 *
 *   WEBSITE_CALENDAR_ROUTING_JSON  {"default": {"calendarId": "...", "hostName": "...", "hostEmail": "...", "timeZone": "..."}, "<queue>": …}
 *   WEBSITE_ALERT_EXTENSIONS       comma list of FSPBX extensions for SIP alerts       (default 1101)
 *   WEBSITE_ALERT_EMAILS           comma list of team emails for alert/notice emails  (default david@convergentai.tech)
 *   WEBSITE_EMAIL_FROM             Workspace mailbox all website emails are sent as   (default ailana@convergentai.tech)
 *   WEBSITE_EMAIL_FROM_NAME        display name                                       (default "Ailana — ConvergentAI")
 *   WEBSITE_EMAIL_FROM_BY_QUEUE_JSON optional {"<queue>": "person@convergentai.tech"} recap sender per queue
 *   WEBSITE_FS_DOMAIN              SIP domain for alerts (falls back to FS_DOMAIN, then fspbx.convergentai.tech)
 */

/** §7.1 routing queues. All map to David's calendar/extension for launch. */
export const WEBSITE_QUEUES = [
  'mortgage_heloc',
  'business_sba',
  'insurance',
  'wealth',
  'member_services',
  'sales_cuso',
  'general',
] as const;
export type WebsiteQueue = (typeof WEBSITE_QUEUES)[number];

/** Product interests Ailana can record (structured field, never free text). */
export const PRODUCT_INTERESTS = [
  'platform_overview',
  'mortgage_home_equity',
  'auto_consumer_loans',
  'business_lending_sba',
  'new_account_opening',
  'insurance',
  'wealth_management',
  'business_member_deployment',
  'cuso_multi_tenant',
  'branchportal',
  'pricing',
  'security_compliance',
  'integration',
] as const;
export type ProductInterest = (typeof PRODUCT_INTERESTS)[number];

/** Code decides the queue from the structured product interest (§7.1). */
export function queueForInterest(interest: ProductInterest | null, visitorType: string | null): WebsiteQueue {
  switch (interest) {
    case 'mortgage_home_equity':
      return 'mortgage_heloc';
    case 'business_lending_sba':
      return 'business_sba';
    case 'insurance':
      return 'insurance';
    case 'wealth_management':
      return 'wealth';
    case 'auto_consumer_loans':
    case 'new_account_opening':
      return 'member_services';
    case null:
      return visitorType === 'cuso' || visitorType === 'credit_union' ? 'sales_cuso' : 'general';
    default:
      return 'sales_cuso';
  }
}

export interface WebsiteCalendarRoute {
  calendarId: string;
  hostName: string;
  hostEmail: string;
  timeZone: string;
}

const DEFAULT_CALENDAR: WebsiteCalendarRoute = {
  calendarId: 'david@convergentai.tech',
  hostName: 'David Patten',
  hostEmail: 'david@convergentai.tech',
  // ConvergentAI is in Chattanooga, Tennessee
  timeZone: 'America/New_York',
};

function parseJson<T>(name: string): T | null {
  const raw = (process.env[name] || '').trim();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    console.warn(`[website-config] ${name} is not valid JSON — using defaults.`);
    return null;
  }
}

function list(name: string, fallback: string): string[] {
  return (process.env[name] || fallback)
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

export function calendarForQueue(queue: WebsiteQueue): WebsiteCalendarRoute {
  const mapping = parseJson<Record<string, Partial<WebsiteCalendarRoute>>>('WEBSITE_CALENDAR_ROUTING_JSON') ?? {};
  const chosen = mapping[queue] ?? mapping.default ?? {};
  const route = { ...DEFAULT_CALENDAR, ...chosen };
  if (!chosen.hostEmail && chosen.calendarId) route.hostEmail = chosen.calendarId;
  return route;
}

/**
 * On/off switch for team-facing sends (SIP alerts, alert emails, daily digest). Local machines carry
 * real Ringotel/FreeSWITCH/Google credentials, so these are on only in production unless the env
 * var says otherwise ("true"/"false"). Simulations record alerts either way.
 */
export function teamSendsEnabled(envName: 'WEBSITE_ALERTS_ENABLED' | 'WEBSITE_LEAD_DIGEST_ENABLED'): boolean {
  const v = (process.env[envName] || '').trim().toLowerCase();
  if (v === 'true') return true;
  if (v === 'false') return false;
  return process.env.NODE_ENV === 'production';
}

/**
 * Live-transfer destination per §7.1 queue (Phase 4). All queues go to the existing MLO SALE QUEUE
 * (9400) for launch (David, 27 Dec). Override per queue with WEBSITE_TRANSFER_QUEUES_JSON, e.g.
 * {"mortgage_heloc":"7051","default":"9400"}; {"default":"off"} turns live transfer off.
 */
const DEFAULT_TRANSFER_QUEUE = '9400';

export function transferQueueFor(queue: WebsiteQueue): string | null {
  const mapping = parseJson<Record<string, string>>('WEBSITE_TRANSFER_QUEUES_JSON') ?? {};
  const value = String(mapping[queue] ?? mapping.default ?? DEFAULT_TRANSFER_QUEUE).trim();
  return /^\d{2,7}$/.test(value) ? value : null;
}

/** Seconds to wait for a person to pick up before Ailana comes back (David: 30 s). */
export function transferAnswerTimeoutSeconds(): number {
  const n = Number(process.env.WEBSITE_TRANSFER_ANSWER_TIMEOUT_S || 30);
  return Number.isFinite(n) ? Math.max(10, Math.min(n, 90)) : 30;
}

export function alertExtensions(): string[] {
  return list('WEBSITE_ALERT_EXTENSIONS', '1101');
}

export function alertEmails(): string[] {
  return list('WEBSITE_ALERT_EMAILS', 'david@convergentai.tech');
}

export function emailSender(queue?: WebsiteQueue): { address: string; name: string } {
  const byQueue = queue ? parseJson<Record<string, string>>('WEBSITE_EMAIL_FROM_BY_QUEUE_JSON')?.[queue] : undefined;
  return {
    address: (byQueue || process.env.WEBSITE_EMAIL_FROM || 'ailana@convergentai.tech').trim(),
    name: (process.env.WEBSITE_EMAIL_FROM_NAME || 'Ailana — ConvergentAI').trim(),
  };
}

export function sipDomain(): string {
  return (process.env.WEBSITE_FS_DOMAIN || process.env.FS_DOMAIN || 'fspbx.convergentai.tech').trim();
}

export interface GoogleServiceAccount {
  client_email: string;
  private_key: string;
}

/**
 * Website Ailana's own Google service account (WEBSITE_GOOGLE_SERVICE_ACCOUNT_JSON, the key file's JSON on
 * one line), or null to use the shared GOOGLE_SERVICE_ACCOUNT_* one. Calendar and Gmail act through it with
 * domain-wide delegation (G1).
 */
export function websiteGoogleAccount(): GoogleServiceAccount | null {
  const json = process.env.WEBSITE_GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!json) return null;
  try {
    const parsed = JSON.parse(json) as { client_email?: string; private_key?: string };
    if (parsed.client_email && parsed.private_key) return { client_email: parsed.client_email, private_key: parsed.private_key };
  } catch {
    // fall through
  }
  console.warn('[website-config] WEBSITE_GOOGLE_SERVICE_ACCOUNT_JSON is not a valid key file — using the shared account.');
  return null;
}

/** Google credentials exist (calendar + Gmail act through the service account with delegation, G1). */
export function isGoogleConfigured(): boolean {
  return Boolean(
    websiteGoogleAccount() ||
      process.env.GOOGLE_SERVICE_ACCOUNT_JSON ||
      (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && process.env.GOOGLE_PRIVATE_KEY),
  );
}
