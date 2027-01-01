import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../services/database.js';
import { requireRole, MANAGE_DIRECTORY, staffOf } from '../../liveagent/auth.js';
import { HttpError, zodFields } from '../../liveagent/errors.js';
import { CONTACT_TYPES, toContactDTO, toLicenseDTO } from '../../liveagent/contact-dto.js';
import { createContact, updateContact, deactivateContact, upsertLicense, deleteLicense } from '../../liveagent/directory.js';
import { normPhone } from '../../liveagent/normalize.js';

const router = Router();

const Routing = z
  .object({
    routable: z.boolean().optional(),
    extension: z.string().regex(/^\d{2,7}$/, 'Digits only (2–7)').nullable().optional(),
    serviceZips: z.array(z.string().regex(/^\d{5}$/, '5-digit ZIP')).max(1000).optional(),
    serviceCities: z.array(z.object({ city: z.string().trim().min(1).max(80), state: z.string().length(2) })).max(300).optional(),
    specialtyTags: z.array(z.string().min(1).max(40)).max(30).optional(),
  })
  .strict();
const CreateBody = z.object({ type: z.enum(CONTACT_TYPES), data: z.record(z.string(), z.unknown()), routing: Routing.optional() });
const UpdateBody = z.object({ data: z.record(z.string(), z.unknown()).optional(), routing: Routing.optional() });
const LicenseBody = z.record(z.string(), z.unknown());

const INCLUDE = {
  licenses: { orderBy: { stateCode: 'asc' } },
  company: { select: { orgName: true } },
  branch: { select: { orgName: true } },
  staffUser: { select: { id: true } },
};

/** mloCount for branches/companies, branchCount for companies (WarpMeUI `derived`). */
async function countsFor(tenantId: string, rows: any[]) {
  const map = new Map<string, { mloCount: number; branchCount?: number }>();
  const orgs = rows.filter((r) => r.type === 'BRANCH' || r.type === 'COMPANY');
  if (!orgs.length) return map;
  for (const o of orgs) map.set(o.id, o.type === 'COMPANY' ? { mloCount: 0, branchCount: 0 } : { mloCount: 0 });
  const orgIds = orgs.map((o) => o.id);
  const members = await prisma.contact.findMany({
    where: { tenantId, status: { not: 'inactive' }, OR: [{ companyId: { in: orgIds } }, { branchId: { in: orgIds } }] },
    select: { type: true, companyId: true, branchId: true },
  });
  for (const m of members) {
    if (m.type === 'BRANCH') {
      const c = m.companyId ? map.get(m.companyId) : undefined;
      if (c && c.branchCount !== undefined) c.branchCount += 1;
      continue;
    }
    if (m.type === 'COMPANY') continue;
    for (const id of new Set([m.companyId, m.branchId])) {
      const c = id ? map.get(id) : undefined;
      if (c) c.mloCount += 1;
    }
  }
  return map;
}

function id(req: Request, name = 'id'): string {
  const v = String(req.params[name] ?? '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(v)) throw new HttpError(404, 'Not found');
  return v;
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, message, zodFields(parsed.error.issues));
  return parsed.data;
}

router.get('/', async (req: Request, res: Response): Promise<void> => {
  const { tenantId } = staffOf(req);
  const types = String(req.query.type || '')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => (CONTACT_TYPES as readonly string[]).includes(t));
  const q = String(req.query.q || '').trim().slice(0, 100);
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const where: any = { tenantId, status: { not: 'inactive' } };
  if (types.length) where.type = { in: types };
  if (req.query.routable === 'true') where.routable = true;
  if (q) {
    const phone = normPhone(q);
    where.OR = [
      { firstName: { contains: q, mode: 'insensitive' } },
      { lastName: { contains: q, mode: 'insensitive' } },
      { orgName: { contains: q, mode: 'insensitive' } },
      { email: { contains: q.toLowerCase() } },
      { nmlsId: { contains: q } },
      ...(phone && phone.length >= 4 ? [{ phone: { contains: phone } }, { mobilePhone: { contains: phone } }] : []),
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.contact.findMany({
      where,
      include: INCLUDE,
      orderBy: [{ type: 'asc' }, { lastName: 'asc' }, { firstName: 'asc' }, { orgName: 'asc' }, { id: 'asc' }],
      take: limit,
      skip: offset,
    }),
    prisma.contact.count({ where }),
  ]);
  const counts = await countsFor(tenantId, rows);
  res.json({ items: rows.map((r: any) => toContactDTO(r, counts.get(r.id) ?? {})), total });
});

// Declared before '/:id'.
router.get('/lookup', async (req: Request, res: Response): Promise<void> => {
  const phone = normPhone(req.query.phone);
  if (!phone || phone.length !== 10) {
    res.status(400).json({ error: 'A 10-digit phone number is required', fields: { phone: 'A 10-digit phone number is required' } });
    return;
  }
  const { tenantId } = staffOf(req);
  const contact = await prisma.contact.findFirst({
    where: { tenantId, status: { not: 'inactive' }, OR: [{ phone }, { mobilePhone: phone }] },
    select: { id: true, type: true, firstName: true, lastName: true, orgName: true },
  });
  // Prospects: users.phone is free-form, so compare digits in SQL. Tenant-scoped via applications.
  const prospects = await prisma.$queryRaw<{ application_id: string; name: string | null }[]>`
    SELECT a.id AS application_id, COALESCE(u.preferred_name, u.legal_name) AS name
      FROM users u JOIN applications a ON a.user_id = u.id
     WHERE a.tenant_id = ${tenantId}
       AND a.deleted_at IS NULL
       AND right(regexp_replace(COALESCE(u.phone, ''), '[^0-9]', '', 'g'), 10) = ${phone}
     ORDER BY a.created_at DESC LIMIT 1`;
  const p = prospects[0];
  res.json({
    match: contact
      ? { contactId: contact.id, type: contact.type, displayName: [contact.firstName, contact.lastName].filter(Boolean).join(' ') || contact.orgName || 'Contact' }
      : null,
    prospect: p ? { applicationId: p.application_id, displayName: p.name ? p.name.trim().split(/\s+/)[0] || 'Customer' : 'Customer' } : null,
  });
});

router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  const { tenantId } = staffOf(req);
  const row = await prisma.contact.findFirst({ where: { id: id(req), tenantId }, include: INCLUDE });
  if (!row) throw new HttpError(404, 'Not found');
  const counts = await countsFor(tenantId, [row]);
  res.json(toContactDTO(row, counts.get(row.id) ?? {}));
});

router.post('/', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const body = parseBody(CreateBody, req.body, 'Invalid contact');
  const staff = staffOf(req);
  const newId = await createContact(staff.tenantId, staff.id, body as any);
  const row = await prisma.contact.findUnique({ where: { id: newId }, include: INCLUDE });
  const counts = await countsFor(staff.tenantId, [row]);
  res.status(201).json(toContactDTO(row, counts.get(newId) ?? {}));
});

router.patch('/:id', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const body = parseBody(UpdateBody, req.body, 'Invalid contact');
  const staff = staffOf(req);
  const contactId = await updateContact(staff.tenantId, staff.id, id(req), body as any);
  const row = await prisma.contact.findUnique({ where: { id: contactId }, include: INCLUDE });
  const counts = await countsFor(staff.tenantId, [row]);
  res.json(toContactDTO(row, counts.get(contactId) ?? {}));
});

router.delete('/:id', requireRole('ADMIN'), async (req: Request, res: Response): Promise<void> => {
  const staff = staffOf(req);
  await deactivateContact(staff.tenantId, staff.id, id(req));
  res.status(204).end();
});

router.post('/:id/licenses', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const body = parseBody(LicenseBody, req.body, 'Invalid licence');
  const staff = staffOf(req);
  const l = await upsertLicense(staff.tenantId, staff.id, id(req), null, body);
  res.status(201).json(toLicenseDTO(l));
});

router.patch('/:id/licenses/:licenseId', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const body = parseBody(LicenseBody, req.body, 'Invalid licence');
  const staff = staffOf(req);
  const l = await upsertLicense(staff.tenantId, staff.id, id(req), id(req, 'licenseId'), body);
  res.json(toLicenseDTO(l));
});

router.delete('/:id/licenses/:licenseId', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const staff = staffOf(req);
  await deleteLicense(staff.tenantId, staff.id, id(req), id(req, 'licenseId'));
  res.status(204).end();
});

export default router;
