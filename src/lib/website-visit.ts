// Browser context for Website Ailana's team alerts (plan 5.4): returning visitor and pages viewed
// this visit. Stores no identifier: one "seen before" flag in localStorage and this visit's page
// list in sessionStorage. Sent with the token request; the backend keeps only these fields.
//
// David's review (28 Dec 2026), also per visit in sessionStorage (this tab only, gone when it closes):
// - whether the team was already told about this visit / this conversation, so moving between pages
//   doesn't send the same alert again;
// - the conversation so far, so a new session in the same tab (after Terms, Privacy, a goodbye or
//   sleep) can pick it up. Social Security-like numbers are removed before it is stored.

const SEEN_KEY = "ailana_seen_before";
const RETURNING_KEY = "ailana_visit_returning";
const PAGES_KEY = "ailana_visit_pages";
const ANNOUNCED_KEY = "ailana_visit_announced";
const ENGAGED_KEY = "ailana_visit_engaged";
const CONVERSATION_KEY = "ailana_visit_conversation";
const MAX_PAGES = 20;
const MAX_STORED_LINES = 20;
const MAX_STORED_CHARS = 6500;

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
  /** An earlier session in this visit already told the team about the visitor. */
  announced: boolean;
  /** The visitor already talked or typed to Ailana earlier in this visit. */
  engagedBefore: boolean;
}

export function getVisitContext(): VisitContext {
  return {
    returning: safe(() => sessionStorage.getItem(RETURNING_KEY) === "1", false),
    pagesViewed: safe(() => JSON.parse(sessionStorage.getItem(PAGES_KEY) || "[]") as string[], []),
    currentPage: safe(() => window.location.pathname, null),
    timeZone: safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone || null, null),
    announced: safe(() => sessionStorage.getItem(ANNOUNCED_KEY) === "1", false),
    engagedBefore: safe(() => sessionStorage.getItem(ENGAGED_KEY) === "1", false),
  };
}

export function markVisitAnnounced(): void {
  safe(() => sessionStorage.setItem(ANNOUNCED_KEY, "1"), undefined);
}

export function markVisitEngaged(): void {
  safe(() => sessionStorage.setItem(ENGAGED_KEY, "1"), undefined);
}

export interface StoredLine {
  role: "user" | "assistant";
  text: string;
}

const SSN_LIKE = /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/g;

/** Keep the last lines of the conversation for this tab (newest last, size-limited). */
export function saveConversation(lines: StoredLine[]): void {
  const kept: StoredLine[] = [];
  let size = 0;
  for (const line of lines.slice(-MAX_STORED_LINES).reverse()) {
    const text = line.text.replace(SSN_LIKE, "[removed]").trim();
    if (!text) continue;
    size += text.length + 30;
    if (size > MAX_STORED_CHARS) break;
    kept.unshift({ role: line.role, text });
  }
  safe(() => sessionStorage.setItem(CONVERSATION_KEY, JSON.stringify(kept)), undefined);
}

export function loadConversation(): StoredLine[] {
  return safe(() => {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(CONVERSATION_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (l): l is StoredLine =>
          !!l && (l.role === "user" || l.role === "assistant") && typeof l.text === "string" && l.text.trim() !== ""
      )
      .slice(-MAX_STORED_LINES);
  }, []);
}
