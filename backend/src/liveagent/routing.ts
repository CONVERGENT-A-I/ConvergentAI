// Who may receive a transfer or own a callback for a property location (LA-403).
// Phase 1 uses it for callback owners; Phase 2 also uses it for FS PBX queue membership.
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { cityKey } from './normalize.js';
import { PERSON_TYPES } from './contact-dto.js';

export interface PropertyLocation {
  zip: string;
  stateCode: string;
  city?: string | null;
  specialty?: string | null;
}

/** Prisma `where` for contacts eligible for a location. Exported for tests. */
export function eligibleWhere(tenantId: string, loc: PropertyLocation, now = new Date()) {
  const areaMatch: any[] = [{ serviceZips: { has: loc.zip } }];
  if (loc.city) areaMatch.push({ serviceCities: { has: cityKey(loc.city, loc.stateCode) } });
  return {
    tenantId,
    type: { in: [...PERSON_TYPES] },
    routable: true,
    status: 'active',
    extension: { not: null },
    ...(loc.specialty ? { specialtyTags: { has: loc.specialty } } : {}),
    licenses: {
      some: {
        stateCode: loc.stateCode.toUpperCase(),
        status: 'approved',
        OR: [{ expiresOn: null }, { expiresOn: { gt: now } }],
      },
    },
    AND: [
      { OR: areaMatch },
      { nmlsStatus: { notIn: ['failed', 'expired'] } },
    ],
  };
}

export async function eligibleContacts(tenantId: string, loc: PropertyLocation, now = new Date()) {
  if (!isDatabaseEnabled()) return [];
  return prisma.contact.findMany({
    where: eligibleWhere(tenantId, loc, now),
    include: { staffUser: { select: { id: true, active: true, presence: true } } },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });
}
