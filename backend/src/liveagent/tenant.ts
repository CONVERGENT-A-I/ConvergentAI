import { prisma, isDatabaseEnabled } from '../services/database.js';

// R1 = one lender per deployment, chosen by DEFAULT_TENANT_SLUG. Every staff user,
// contact and record still carries tenantId, and every query filters by it (LA-411).
let cached: string | null = null;

export async function getDefaultTenantId(): Promise<string | null> {
  if (cached) return cached;
  if (!isDatabaseEnabled()) return null;
  const slug = process.env.DEFAULT_TENANT_SLUG;
  if (!slug) return null;
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  cached = tenant?.id ?? null;
  return cached;
}

/** Test hook. */
export function resetTenantCache(): void {
  cached = null;
}
