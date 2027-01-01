// Anything shown to staff (transfer card, appended statements, notifications) passes through here.
// Drops every clause that mentions cost terms, credit, approval wording, identity numbers or a
// street address (spec §2.2, CLAUDE.md compliance rules). WarpMeUI renders text exactly as received.

const STREET_SUFFIX =
  'st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|ct|court|way|pl|place|cir|circle|pkwy|parkway|hwy|highway|ter|terrace|trl|trail|pike|row|loop|sq|square';

const COUNT_WORDS =
  'months?|weeks?|days?|years?|yrs?|hours?|minutes?|mins?|kids?|children|people|persons?|beds?|bedrooms?|baths?|bathrooms?|cars?|acres?|units?|stories|floors?|homes?|houses?|properties|times?|am|pm';

const RESTRICTED: RegExp[] = [
  /\b(rate|rates|apr|interest|points?|payment|payments|monthly|emi|credit|fico|score|scores|ssn|social security|dob|date of birth|birthday|approved|approval|approve|denied|denial|qualif(y|ied|ies) for|guarantee(d)?)\b/i,
  /\d+(\.\d+)?\s?(%|percent\b)/i,                       // any percentage (rates). Down-payment % is added by code, not from text.
  /\b\d{3}[-\s]?\d{2}[-\s]?\d{4}\b/,                   // SSN-like
  new RegExp(`\\b\\d{1,6}\\s+[A-Za-z0-9.' ]{1,40}\\b(${STREET_SUFFIX})\\b`, 'i'), // "123 Main St", "4821 Oak Ridge Drive"
  /\b\d{1,6}\s+(n|s|e|w|north|south|east|west)\.?\s+[A-Za-z]/i,                  // "123 N Oak"
  /\b(p\.?\s?o\.?\s?box|apt\.?|apartment|suite|unit)\s*#?\s*\d/i,
  // bare "123 Oak" / "4821 Oak Ridge" at the end of a clause (but not "in 3 months", "2 kids")
  new RegExp(`\\b\\d{1,6}\\s+(?!(${COUNT_WORDS})\\b)[A-Za-z]{2,}(\\s+[A-Za-z]{2,})?\\s*[.!?]?\\s*$`, 'i'),
];

export function isRestricted(text: string): boolean {
  return RESTRICTED.some((r) => r.test(text));
}

export function complianceFilter(text: string, maxLen = 600): string {
  const clauses = String(text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?;])\s+|,\s+(?=and\b|but\b)/i);
  const kept = clauses.filter((c) => c.trim() && !isRestricted(c));
  const out = kept.join(' ').trim();
  return out.length > maxLen ? `${out.slice(0, maxLen - 1).trimEnd()}…` : out;
}
