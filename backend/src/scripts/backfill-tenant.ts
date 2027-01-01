// One-off: stamp the default tenant on rows created before R1.
//   npx tsx src/scripts/backfill-tenant.ts
import 'dotenv/config';
import { db, run } from './liveagent-cli.js';
import { getDefaultTenantId } from '../liveagent/tenant.js';

await run(async () => {
  const prisma = db();
  const tenantId = await getDefaultTenantId();
  if (!tenantId) throw new Error('No tenant: run seed-tenant.ts and set DEFAULT_TENANT_SLUG');
  const a = await prisma.$executeRaw`UPDATE applications  SET tenant_id = ${tenantId} WHERE tenant_id IS NULL`;
  const t = await prisma.$executeRaw`UPDATE mlo_transfers SET tenant_id = ${tenantId} WHERE tenant_id IS NULL`;
  const p = await prisma.$executeRaw`UPDATE appointments  SET tenant_id = ${tenantId} WHERE tenant_id IS NULL`;
  console.log(`✔ Backfilled tenant ${tenantId}: ${a} applications, ${t} transfers, ${p} appointments.`);
});
