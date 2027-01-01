export const digitsOnly = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

/** US phone → 10 digits. Other non-empty inputs keep their digits; empty → null. */
export function normPhone(v: unknown): string | null {
  const d = digitsOnly(v);
  if (d.length === 10) return d;
  if (d.length === 11 && d.startsWith('1')) return d.slice(1);
  return d.length ? d : null;
}

export const cityKey = (city: string, state: string): string =>
  `${city.trim().toLowerCase().replace(/\s+/g, ' ')}|${state.trim().toUpperCase()}`;

export function parseCityKey(key: string): { city: string; state: string } {
  const [city = '', state = ''] = key.split('|');
  return { city: city.replace(/\b\w/g, (c) => c.toUpperCase()), state };
}

export const US_STATES = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD',
  'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC',
  'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC', 'PR', 'VI', 'GU',
]);

/**
 * Contact status vocabulary. WarpMeUI's `mloStatus` may arrive in any case or with
 * spaces ("Active", "On Leave"); routing only cares whether it is "active".
 */
export function normStatus(v: unknown): string {
  const s = String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  return s || 'active';
}
