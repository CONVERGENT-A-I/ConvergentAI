// WarpMeUI sends and receives its own object shapes (MLO / Branch / Company / StateLicense).
// We keep a few core fields as columns (search, uniqueness, routing) and everything else in
// `details`, so unknown fields round-trip unchanged.
import { HttpError } from './errors.js';
import { normPhone, normStatus, parseCityKey } from './normalize.js';

export const PERSON_TYPES = ['LOAN_OFFICER', 'PROCESSOR', 'UNDERWRITER', 'SME', 'INTERNAL'] as const;
export const CONTACT_TYPES = [...PERSON_TYPES, 'BRANCH', 'COMPANY'] as const;
export type ContactType = (typeof CONTACT_TYPES)[number];

const READ_ONLY_KEYS = new Set(['id', 'tenantId', 'createdAt', 'updatedAt', 'contactType']);
const MAX_DETAILS_BYTES = 30_000;

type Columns = Record<string, unknown>;

// WarpMeUI field -> Contact column, per type
const PERSON_MAP: Record<string, string> = {
  firstName: 'firstName', lastName: 'lastName', jobTitle: 'title', mloStatus: 'status',
  businessEmail: 'email', businessPhone: 'phone', mobilePhone: 'mobilePhone', nmlsId: 'nmlsId',
  currentCompanyId: 'companyId', currentBranchId: 'branchId',
};
const BRANCH_MAP: Record<string, string> = {
  branchName: 'orgName', nmlsBranchId: 'nmlsId', companyId: 'companyId', phone: 'phone',
};
const COMPANY_MAP: Record<string, string> = {
  legalName: 'orgName', nmlsCompanyId: 'nmlsId', mainPhone: 'phone', mainEmail: 'email',
};

function mapFor(type: string): Record<string, string> {
  if (type === 'BRANCH') return BRANCH_MAP;
  if (type === 'COMPANY') return COMPANY_MAP;
  return PERSON_MAP;
}

/** Column name → WarpMeUI field name for the given type (for `fields` error paths). */
export function fieldForColumn(type: string, column: string): string | null {
  for (const [field, col] of Object.entries(mapFor(type))) if (col === column) return field;
  return null;
}

/** Split an incoming WarpMeUI object into columns + details. */
export function fromDto(type: string, data: Record<string, unknown>, existingDetails: Record<string, unknown> = {}) {
  const map = mapFor(type);
  const columns: Columns = {};
  const details: Record<string, unknown> = { ...existingDetails };
  for (const [key, value] of Object.entries(data)) {
    if (READ_ONLY_KEYS.has(key)) continue;
    const column = map[key];
    if (column) columns[column] = value === '' || value === undefined ? null : value;
    else details[key] = value;
  }
  for (const k of ['firstName', 'lastName', 'orgName', 'title', 'nmlsId', 'companyId', 'branchId']) {
    if (k in columns && columns[k] !== null && typeof columns[k] !== 'string') {
      throw new HttpError(400, 'Invalid contact', { [`data.${fieldForColumn(type, k) ?? k}`]: 'Must be text' });
    }
  }
  if (typeof columns.nmlsId === 'string') columns.nmlsId = columns.nmlsId.trim() || null;
  if ('email' in columns) columns.email = typeof columns.email === 'string' ? columns.email.trim().toLowerCase() || null : null;
  if ('phone' in columns) columns.phone = normPhone(columns.phone);
  if ('mobilePhone' in columns) columns.mobilePhone = normPhone(columns.mobilePhone);
  if ('status' in columns) {
    // Keep WarpMeUI's own spelling for display; routing uses the normalised column.
    if (columns.status !== null) details.mloStatus = columns.status;
    else delete details.mloStatus;
    columns.status = normStatus(columns.status);
  }
  if (Buffer.byteLength(JSON.stringify(details)) > MAX_DETAILS_BYTES) {
    throw new HttpError(413, 'Contact details too large');
  }
  return { columns, details };
}

/** Rebuild the WarpMeUI object from a Contact row. */
export function toData(c: any): Record<string, unknown> {
  const map = mapFor(c.type);
  const data: Record<string, unknown> = { ...(c.details ?? {}) };
  for (const [field, column] of Object.entries(map)) {
    if (field === 'mloStatus' && data.mloStatus !== undefined) continue;   // original spelling from details
    const v = c[column];
    if (v !== null && v !== undefined) data[field] = v;
  }
  data.id = c.id;
  data.createdAt = c.createdAt instanceof Date ? c.createdAt.toISOString() : c.createdAt;
  data.updatedAt = c.updatedAt instanceof Date ? c.updatedAt.toISOString() : c.updatedAt;
  return data;
}

export function isLicenseActive(l: { status: string; expiresOn: Date | null }, now = new Date()): boolean {
  return l.status === 'approved' && (!l.expiresOn || l.expiresOn > now);
}

/** Human-readable reasons a contact cannot receive transfers right now (WarpMeUI shows "To turn this on: …"). */
export function routableBlockers(c: any, licenses: any[], now = new Date()): string[] {
  const out: string[] = [];
  if (!(PERSON_TYPES as readonly string[]).includes(c.type)) out.push('Only people can receive transfers');
  if (c.status !== 'active') out.push('Contact is not active');
  if (!c.extension) out.push('No FS PBX extension');
  if (!licenses.some((l) => isLicenseActive(l, now))) out.push('No active (approved, unexpired) state licence');
  if (!(c.serviceZips?.length) && !(c.serviceCities?.length)) out.push('No service ZIP codes or cities');
  if (c.nmlsStatus === 'failed' || c.nmlsStatus === 'expired') out.push(`NMLS check ${c.nmlsStatus}`);
  return out;
}

export function toContactDTO(c: any, extra: { mloCount?: number; branchCount?: number } = {}) {
  const licenses: any[] = c.licenses ?? [];
  const active = licenses.filter((l) => isLicenseActive(l));
  return {
    id: c.id,
    type: c.type,
    data: toData(c),
    routing: {
      routable: c.routable,
      extension: c.extension ?? null,
      serviceZips: c.serviceZips ?? [],
      serviceCities: (c.serviceCities ?? []).map(parseCityKey),
      specialtyTags: c.specialtyTags ?? [],
      nmlsStatus: c.nmlsStatus,
      nmlsVerifiedOn: c.nmlsVerifiedOn ? c.nmlsVerifiedOn.toISOString() : null,
      routableBlockers: routableBlockers(c, licenses),
    },
    ...(c.licenses ? { licenses: licenses.map(toLicenseDTO) } : {}),
    derived: {
      statesLicensed: [...new Set<string>(active.map((l) => l.stateCode))].sort(),
      licenseCount: licenses.length,
      hasActiveLicenses: active.length > 0,
      companyName: c.company?.orgName ?? null,
      branchName: c.branch?.orgName ?? null,
      ...(extra.mloCount !== undefined ? { mloCount: extra.mloCount } : {}),
      ...(extra.branchCount !== undefined ? { branchCount: extra.branchCount } : {}),
    },
    staffUserId: c.staffUser?.id ?? null,
  };
}

const LICENSE_MAP: Record<string, string> = {
  state: 'stateCode', nmlsLicenseNumber: 'licenseNumber', licenseType: 'licenseType',
  licenseStatus: 'status', licenseEffectiveDate: 'effectiveOn', licenseExpirationDate: 'expiresOn',
  lastVerifiedDate: 'lastVerifiedOn', verificationSource: 'verificationSource',
};
const DATE_COLUMNS = new Set(['effectiveOn', 'expiresOn', 'lastVerifiedOn']);
const LICENSE_READ_ONLY = new Set([...READ_ONLY_KEYS, 'contactId', 'mloId', 'companyId']);

export const LICENSE_STATUSES = ['approved', 'approved_inactive', 'pending', 'denied', 'revoked', 'suspended', 'expired', 'surrendered'] as const;

export function licenseFromDto(input: Record<string, unknown>, existingDetails: Record<string, unknown> = {}) {
  const columns: Columns = {};
  const details: Record<string, unknown> = { ...existingDetails };
  for (const [key, value] of Object.entries(input)) {
    if (LICENSE_READ_ONLY.has(key)) continue;
    const column = LICENSE_MAP[key];
    if (!column) {
      details[key] = value;
      continue;
    }
    if (DATE_COLUMNS.has(column)) {
      if (!value) columns[column] = null;
      else {
        const d = new Date(String(value));
        if (Number.isNaN(d.getTime())) throw new HttpError(400, 'Invalid licence', { [key]: 'Not a valid date' });
        columns[column] = d;
      }
    } else {
      columns[column] = value === '' || value === undefined ? null : value;
    }
  }
  if (typeof columns.stateCode === 'string') columns.stateCode = columns.stateCode.trim().toUpperCase();
  if ('status' in columns) {
    const s = String(columns.status ?? 'pending').trim().toLowerCase();
    if (!(LICENSE_STATUSES as readonly string[]).includes(s)) throw new HttpError(400, 'Invalid licence', { licenseStatus: 'Unknown licence status' });
    columns.status = s;
  }
  if (Buffer.byteLength(JSON.stringify(details)) > MAX_DETAILS_BYTES) throw new HttpError(413, 'Licence details too large');
  return { columns, details };
}

export function toLicenseDTO(l: any) {
  return {
    ...(l.details ?? {}),
    id: l.id,
    contactId: l.contactId,
    state: l.stateCode,
    nmlsLicenseNumber: l.licenseNumber ?? null,
    licenseType: l.licenseType ?? null,
    licenseStatus: l.status,
    licenseEffectiveDate: l.effectiveOn?.toISOString() ?? null,
    licenseExpirationDate: l.expiresOn?.toISOString() ?? null,
    lastVerifiedDate: l.lastVerifiedOn?.toISOString() ?? null,
    verificationSource: l.verificationSource ?? null,
  };
}
