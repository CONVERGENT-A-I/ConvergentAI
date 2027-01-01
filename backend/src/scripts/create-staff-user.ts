// Create (or reset) a staff login. R1 has no self-signup; admins create accounts with this script.
//   npx tsx src/scripts/create-staff-user.ts --email sarah@lender.com --password '<12+ chars>' \
//       --role LOAN_OFFICER [--contact-id <directory contact id>] [--first Sarah --last Mitchell]
// Without --contact-id a directory contact is created (type matches the role; MANAGER/ADMIN → INTERNAL).
// Link officers to their directory contact so their extension / NMLS show on transfer cards.
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { arg, checkPassword, db, run } from './liveagent-cli.js';
import { STAFF_ROLES, type StaffRole } from '../liveagent/auth.js';
import { getDefaultTenantId } from '../liveagent/tenant.js';

await run(async () => {
  const prisma = db();
  const tenantId = await getDefaultTenantId();
  if (!tenantId) throw new Error('No tenant: run seed-tenant.ts and set DEFAULT_TENANT_SLUG');
  const email = arg('email')!.trim().toLowerCase();
  const password = arg('password')!;
  checkPassword(password);
  const role = arg('role')!.toUpperCase() as StaffRole;
  if (!STAFF_ROLES.includes(role)) throw new Error(`--role must be one of ${STAFF_ROLES.join(', ')}`);

  let contactId = arg('contact-id', false) ?? null;
  if (contactId) {
    const c = await prisma.contact.findFirst({ where: { id: contactId, tenantId }, include: { staffUser: true } });
    if (!c) throw new Error(`Contact ${contactId} not found in this tenant`);
    if (c.staffUser && c.staffUser.email !== email) throw new Error(`Contact ${contactId} already has a login (${c.staffUser.email})`);
  } else {
    const existing = await prisma.staffUser.findUnique({ where: { email } });
    contactId = existing?.contactId ?? null;
    if (!contactId) {
      const type = role === 'MANAGER' || role === 'ADMIN' ? 'INTERNAL' : role;
      contactId = (await prisma.contact.create({
        data: { tenantId, type, email, firstName: arg('first', false) ?? null, lastName: arg('last', false) ?? null },
      })).id;
    }
  }

  const existing = await prisma.staffUser.findUnique({ where: { email } });
  if (existing && existing.tenantId !== tenantId) throw new Error(`${email} belongs to another tenant`);
  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.staffUser.upsert({
    where: { email },
    update: { role, active: true, passwordHash, contactId },
    create: { tenantId, email, role, passwordHash, contactId },
  });
  console.log(`✔ ${existing ? 'Updated' : 'Created'} ${role} ${email} (staff id ${user.id}, contact ${contactId}).`);
});
