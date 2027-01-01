// Directory writes. Validation, the FS PBX sync outbox (LA-405) and the audit trail (NF-4)
// always happen in the same transaction as the change.
import { prisma } from '../services/database.js';
import { HttpError } from './errors.js';
import { fieldForColumn, fromDto, licenseFromDto, routableBlockers } from './contact-dto.js';
import { cityKey, US_STATES } from './normalize.js';

const ROUTING_COLUMNS = ['routable', 'extension', 'status', 'serviceZips', 'serviceCities', 'specialtyTags', 'type'];

export interface RoutingInput {
  routable?: boolean;
  extension?: string | null;
  serviceZips?: string[];
  serviceCities?: { city: string; state: string }[];
  specialtyTags?: string[];
}

function routingColumns(r: RoutingInput | undefined) {
  if (!r) return {};
  const out: Record<string, unknown> = {};
  if (r.routable !== undefined) out.routable = r.routable;
  if (r.extension !== undefined) out.extension = r.extension || null;
  if (r.serviceZips) out.serviceZips = [...new Set(r.serviceZips)].sort();
  if (r.serviceCities) {
    for (const c of r.serviceCities) {
      if (!US_STATES.has(c.state.toUpperCase())) throw new HttpError(400, `Unknown state ${c.state}`, { 'routing.serviceCities': `Unknown state ${c.state}` });
    }
    out.serviceCities = [...new Set(r.serviceCities.map((c) => cityKey(c.city, c.state)))].sort();
  }
  if (r.specialtyTags) out.specialtyTags = [...new Set(r.specialtyTags.map((t) => t.trim()).filter(Boolean))];
  return out;
}

function diff(before: any, after: any, keys: string[]) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of new Set(keys)) {
    if (JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])) changes[k] = { from: before?.[k] ?? null, to: after?.[k] ?? null };
  }
  return changes;
}

/**
 * After a write: if the user explicitly asked for routable=true and the contact can't be routable,
 * reject (422, rolls back). If an ordinary edit made a routable contact ineligible, switch routing off.
 * Returns the contact as stored.
 */
async function settleRoutable(tx: any, contactId: string, explicitlyRequested: boolean) {
  const c = await tx.contact.findUnique({ where: { id: contactId }, include: { licenses: true } });
  if (!c?.routable) return c;
  const blockers = routableBlockers(c, c.licenses);
  if (!blockers.length) return c;
  if (explicitlyRequested) {
    throw new HttpError(422, `Cannot make this contact routable: ${blockers.join('; ')}`, { 'routing.routable': blockers.join('; ') });
  }
  return tx.contact.update({ where: { id: contactId }, data: { routable: false }, include: { licenses: true } });
}

async function assertParents(tx: any, tenantId: string, type: string, columns: Record<string, unknown>) {
  for (const [col, parentType] of [['companyId', 'COMPANY'], ['branchId', 'BRANCH']] as const) {
    const id = columns[col];
    if (!id) continue;
    const parent = await tx.contact.findFirst({ where: { id: String(id), tenantId, type: parentType }, select: { id: true } });
    if (!parent) {
      const field = fieldForColumn(type, col) ?? col;
      throw new HttpError(400, `${field} does not refer to a ${parentType.toLowerCase()} in this directory`, { [`data.${field}`]: 'Not found' });
    }
  }
}

export async function createContact(
  tenantId: string,
  actorUserId: string,
  input: { type: string; data: Record<string, unknown>; routing?: RoutingInput },
): Promise<string> {
  const { columns, details } = fromDto(input.type, input.data);
  return prisma.$transaction(async (tx: any) => {
    await assertParents(tx, tenantId, input.type, columns);
    const created = await tx.contact.create({
      data: { tenantId, type: input.type, ...columns, ...routingColumns(input.routing), details },
    });
    const settled = await settleRoutable(tx, created.id, input.routing?.routable === true);
    await tx.directoryAudit.create({ data: { tenantId, contactId: created.id, actorUserId, action: 'create', changes: { created: true } } });
    if (settled?.routable || settled?.extension) {
      await tx.directorySyncJob.create({ data: { tenantId, contactId: created.id, reason: 'created' } });
    }
    return created.id as string;
  });
}

export async function updateContact(
  tenantId: string,
  actorUserId: string,
  id: string,
  input: { data?: Record<string, unknown>; routing?: RoutingInput },
): Promise<string> {
  return prisma.$transaction(async (tx: any) => {
    const before = await tx.contact.findFirst({ where: { id, tenantId } });
    if (!before) throw new HttpError(404, 'Not found');
    const { columns, details }: { columns: Record<string, unknown>; details: unknown } = input.data
      ? fromDto(before.type, input.data, before.details ?? {})
      : { columns: {}, details: before.details };
    await assertParents(tx, tenantId, before.type, columns);
    if (columns.companyId === id || columns.branchId === id) throw new HttpError(400, 'A contact cannot be its own parent');
    await tx.contact.update({ where: { id }, data: { ...columns, ...routingColumns(input.routing), details } });
    const after = await settleRoutable(tx, id, input.routing?.routable === true);
    const changes = diff(before, after, [...Object.keys(columns), ...ROUTING_COLUMNS, 'nmlsId']);
    if (Object.keys(changes).length) {
      await tx.directoryAudit.create({ data: { tenantId, contactId: id, actorUserId, action: 'update', changes } });
    }
    if (ROUTING_COLUMNS.some((k) => k in changes) || 'nmlsId' in changes) {
      await tx.directorySyncJob.create({ data: { tenantId, contactId: id, reason: after.routable ? 'updated' : 'deactivated' } });
    }
    return id;
  });
}

/** Soft delete. Frees the extension so it can be given to someone else (unique per tenant). */
export async function deactivateContact(tenantId: string, actorUserId: string, id: string): Promise<void> {
  await prisma.$transaction(async (tx: any) => {
    const before = await tx.contact.findFirst({ where: { id, tenantId } });
    if (!before) throw new HttpError(404, 'Not found');
    await tx.contact.update({
      where: { id },
      data: {
        status: 'inactive',
        routable: false,
        extension: null,
        details: { ...(before.details ?? {}), ...(before.extension ? { formerExtension: before.extension } : {}) },
      },
    });
    await tx.staffUser.updateMany({ where: { contactId: id }, data: { active: false } });
    await tx.directoryAudit.create({
      data: {
        tenantId, contactId: id, actorUserId, action: 'delete',
        changes: { status: { from: before.status, to: 'inactive' }, extension: { from: before.extension, to: null }, routable: { from: before.routable, to: false } },
      },
    });
    await tx.directorySyncJob.create({ data: { tenantId, contactId: id, reason: 'deactivated' } });
  });
}

export async function upsertLicense(
  tenantId: string,
  actorUserId: string,
  contactId: string,
  licenseId: string | null,
  input: Record<string, unknown>,
) {
  return prisma.$transaction(async (tx: any) => {
    const contact = await tx.contact.findFirst({ where: { id: contactId, tenantId }, select: { id: true } });
    if (!contact) throw new HttpError(404, 'Not found');
    let license;
    if (licenseId) {
      const existing = await tx.contactLicense.findFirst({ where: { id: licenseId, contactId } });
      if (!existing) throw new HttpError(404, 'Not found');
      const { columns, details } = licenseFromDto(input, existing.details ?? {});
      if ('stateCode' in columns && (typeof columns.stateCode !== 'string' || !US_STATES.has(columns.stateCode))) {
        throw new HttpError(400, 'A valid state is required', { state: 'Required' });
      }
      license = await tx.contactLicense.update({ where: { id: licenseId }, data: { ...columns, details } });
    } else {
      const { columns, details } = licenseFromDto(input);
      if (typeof columns.stateCode !== 'string' || !US_STATES.has(columns.stateCode)) {
        throw new HttpError(400, 'A valid state is required', { state: 'Required' });
      }
      license = await tx.contactLicense.create({ data: { contactId, ...columns, details } });
    }
    // A licence change can make a routable contact ineligible -> drop routable instead of failing (LA-409).
    await settleRoutable(tx, contactId, false);
    await tx.directoryAudit.create({
      data: { tenantId, contactId, actorUserId, action: licenseId ? 'license_update' : 'license_add', changes: { licenseId: license.id, state: license.stateCode, status: license.status } },
    });
    await tx.directorySyncJob.create({ data: { tenantId, contactId, reason: 'license_changed' } });
    return license;
  });
}

export async function deleteLicense(tenantId: string, actorUserId: string, contactId: string, licenseId: string): Promise<void> {
  await prisma.$transaction(async (tx: any) => {
    const l = await tx.contactLicense.findFirst({ where: { id: licenseId, contact: { id: contactId, tenantId } } });
    if (!l) throw new HttpError(404, 'Not found');
    await tx.contactLicense.delete({ where: { id: licenseId } });
    await settleRoutable(tx, contactId, false);
    await tx.directoryAudit.create({ data: { tenantId, contactId, actorUserId, action: 'license_delete', changes: { state: l.stateCode } } });
    await tx.directorySyncJob.create({ data: { tenantId, contactId, reason: 'license_changed' } });
  });
}
