/**
 * Browser context the website card sends with its token request (plan 5.4): returning visitor,
 * pages viewed this visit, current page, time zone, and whether this is a resumed session.
 * Used for high-intent alerts and for saying meeting times in the visitor's time zone.
 * No identifiers and no personal data — only these fields survive sanitizing.
 */
import type { BrowserContext } from './session-state.js';

const MAX_PAGES = 20;
const PAGE_RE = /^\/[A-Za-z0-9/_-]{0,80}$/;

function validTimeZone(tz: unknown): string | null {
  if (typeof tz !== 'string' || tz.length > 64) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return null;
  }
}

/** Keep only the known fields, with size limits. Accepts an object or a JSON string. */
export function sanitizeBrowserContext(raw: unknown): BrowserContext {
  let value: Record<string, unknown> = {};
  try {
    value = (typeof raw === 'string' ? JSON.parse(raw) : raw) as Record<string, unknown>;
  } catch {
    value = {};
  }
  if (!value || typeof value !== 'object') value = {};
  const pages = Array.isArray(value.pagesViewed)
    ? value.pagesViewed.filter((p): p is string => typeof p === 'string' && PAGE_RE.test(p)).slice(-MAX_PAGES)
    : [];
  const currentPage = typeof value.currentPage === 'string' && PAGE_RE.test(value.currentPage) ? value.currentPage : null;
  return {
    returning: value.returning === true,
    pagesViewed: pages,
    currentPage,
    timeZone: validTimeZone(value.timeZone),
    resumed: value.resumed === true,
    announced: value.announced === true,
    engagedBefore: value.engagedBefore === true,
  };
}

/** Participant metadata string for a website-ailana token (mode marker + sanitized context). */
export function websiteTokenMetadata(raw: unknown): string {
  return JSON.stringify({ mode: 'website-ailana', ...sanitizeBrowserContext(raw) });
}
