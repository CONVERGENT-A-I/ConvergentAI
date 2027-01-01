// Create the lender (tenant) and its first ADMIN login. Safe to re-run.
//   npx tsx src/scripts/seed-tenant.ts --tenant "ConvergentAI" --slug convergentai \
//       --admin-email you@company.com --admin-password '<at least 12 chars>' [--first Admin --last User]
// Then set DEFAULT_TENANT_SLUG=<slug> in backend/.env.
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { arg, checkPassword, db, run } from './liveagent-cli.js';

await run(async () => {
  const prisma = db();
  const slug = arg('slug')!.toLowerCase();
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) throw new Error('--slug must be 2–40 lowercase letters, digits or dashes');
  const password = arg('admin-password')!;
  checkPassword(password);
  const email = arg('admin-email')!.trim().toLowerCase();

  const tenant = await prisma.tenant.upsert({ where: { slug }, update: {}, create: { name: arg('tenant')!, slug } });
  const existing = await prisma.staffUser.findUnique({ where: { email } });
  if (existing && existing.tenantId !== tenant.id) throw new Error(`${email} already belongs to another tenant`);

  const contactId = existing?.contactId
    ?? (await prisma.contact.create({
      data: { tenantId: tenant.id, type: 'INTERNAL', firstName: arg('first', false) ?? 'Admin', lastName: arg('last', false) ?? 'User', email },
    })).id;
  const passwordHash = await bcrypt.hash(password, 12);
  await prisma.staffUser.upsert({
    where: { email },
    update: { role: 'ADMIN', active: true, passwordHash, contactId },
    create: { tenantId: tenant.id, email, role: 'ADMIN', contactId, passwordHash },
  });
  console.log(`✔ Tenant "${tenant.name}" (${tenant.slug}, id ${tenant.id}) and ADMIN ${email} are ready.`);
  if (process.env.DEFAULT_TENANT_SLUG !== slug) console.log(`  Set DEFAULT_TENANT_SLUG=${slug} in backend/.env`);
});
