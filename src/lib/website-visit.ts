// Browser context for Website Ailana's team alerts (plan 5.4): returning visitor and pages viewed
// this visit. Stores no identifier: one "seen before" flag in localStorage and this visit's page
// list in sessionStorage. Sent with the token request; the backend keeps only these fields.

const SEEN_KEY = "ailana_seen_before";
const RETURNING_KEY = "ailana_visit_returning";
const PAGES_KEY = "ailana_visit_pages";
const MAX_PAGES = 20;

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** Called on every route change (VisitTracker). */
export function recordPageView(path: string): void {
  safe(() => {
    // Decide "returning" once per visit, before marking this browser as seen
    if (sessionStorage.getItem(RETURNING_KEY) === null) {
      sessionStorage.setItem(RETURNING_KEY, localStorage.getItem(SEEN_KEY) ? "1" : "0");
      localStorage.setItem(SEEN_KEY, "1");
    }
    const pages: string[] = JSON.parse(sessionStorage.getItem(PAGES_KEY) || "[]");
    if (pages[pages.length - 1] !== path) pages.push(path);
    sessionStorage.setItem(PAGES_KEY, JSON.stringify(pages.slice(-MAX_PAGES)));
  }, undefined);
}

export interface VisitContext {
  returning: boolean;
  pagesViewed: string[];
  currentPage: string | null;
  timeZone: string | null;
}

export function getVisitContext(): VisitContext {
  return {
    returning: safe(() => sessionStorage.getItem(RETURNING_KEY) === "1", false),
    pagesViewed: safe(() => JSON.parse(sessionStorage.getItem(PAGES_KEY) || "[]") as string[], []),
    currentPage: safe(() => window.location.pathname, null),
    timeZone: safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone || null, null),
  };
}
