// LiveAgent R1 — pure building blocks (no database): staff tokens, roles, error format,
// contact DTO mapping, routing blockers, eligibility query, SSE fan-out, callback time format.
process.env.STAFF_JWT_SECRET = 'x'.repeat(64);

import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { signStaffToken, verifyStaffToken, requireRole } from '../liveagent/auth.js';
import { HttpError, liveAgentErrorHandler, zodFields } from '../liveagent/errors.js';
import { fromDto, toData, toContactDTO, routableBlockers, licenseFromDto, toLicenseDTO, isLicenseActive } from '../liveagent/contact-dto.js';
import { normPhone, normStatus, cityKey, parseCityKey } from '../liveagent/normalize.js';
import { eligibleWhere } from '../liveagent/routing.js';
import { addConnection, dispatch, sseFrame } from '../liveagent/sse-hub.js';
import { formatCallbackTime } from '../liveagent/booking-hooks.js';
import { withTimeout } from '../liveagent/transfer-log.js';
import { toNotificationDTO } from '../liveagent/notifications.js';
import { staffJwtTtlSeconds } from '../liveagent/config.js';

console.log('🧪 LiveAgent R1 — unit tests\n');

let total = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, detail ?? ''); process.exit(1); }
}
async function throwsStatus(fn: () => unknown, status: number): Promise<boolean> {
  try { await fn(); return false; } catch (e) { return e instanceof HttpError && e.status === status; }
}
function fakeRes() {
  const r: any = { statusCode: 200, body: undefined, headersSent: false, writes: [] as string[] };
  r.status = (c: number) => { r.statusCode = c; return r; };
  r.json = (b: unknown) => { r.body = b; return r; };
  r.write = (s: string) => { r.writes.push(s); return true; };
  return r;
}

// ── tokens ─────────────────────────────────────────────────────────────────
const token = signStaffToken({ id: 'u1', tenantId: 't1', role: 'LOAN_OFFICER' });
assert(verifyStaffToken(token)?.sub === 'u1' && verifyStaffToken(token)?.tid === 't1', 'signed token verifies');
const [h, , s] = token.split('.');
const forgedPayload = Buffer.from(JSON.stringify({ sub: 'u1', tid: 'tenant-B', role: 'ADMIN', iss: 'convergentai-liveagent' })).toString('base64url');
assert(verifyStaffToken(`${h}.${forgedPayload}.${s}`) === null, 'tampered tid/role → rejected');
assert(verifyStaffToken(jwt.sign({ sub: 'u1', tid: 't1', role: 'ADMIN' }, 'y'.repeat(64), { issuer: 'convergentai-liveagent' })) === null, 'wrong secret → rejected');
assert(verifyStaffToken(jwt.sign({ sub: 'u1', tid: 't1', role: 'ADMIN' }, 'x'.repeat(64))) === null, 'missing issuer → rejected');
assert(verifyStaffToken(jwt.sign({ sub: 'u1', tid: 't1', role: 'ROOT' }, 'x'.repeat(64), { issuer: 'convergentai-liveagent' })) === null, 'unknown role → rejected');
assert(verifyStaffToken(jwt.sign({ sub: 'u1', tid: 't1', role: 'ADMIN' }, 'x'.repeat(64), { issuer: 'convergentai-liveagent', algorithm: 'HS512' })) === null, 'other algorithm → rejected');
assert(verifyStaffToken(jwt.sign({ sub: 'u1', tid: 't1', role: 'ADMIN', exp: Math.floor(Date.now() / 1000) - 10 }, 'x'.repeat(64), { issuer: 'convergentai-liveagent' })) === null, 'expired → rejected');
process.env.STAFF_JWT_TTL_SECONDS = '5';
assert(staffJwtTtlSeconds() === 900, 'TTL clamped to ≥ 15 min');
process.env.STAFF_JWT_TTL_SECONDS = '999999';
assert(staffJwtTtlSeconds() === 86_400, 'TTL clamped to ≤ 24 h');
delete process.env.STAFF_JWT_TTL_SECONDS;

// ── roles ──────────────────────────────────────────────────────────────────
{
  const res = fakeRes(); let nexted = false;
  requireRole('MANAGER', 'ADMIN')({ staff: { role: 'LOAN_OFFICER' } } as any, res, () => { nexted = true; });
  assert(res.statusCode === 403 && !nexted, 'LOAN_OFFICER on a MANAGER route → 403');
  const ok = fakeRes(); let passed = false;
  requireRole('MANAGER', 'ADMIN')({ staff: { role: 'ADMIN' } } as any, ok, () => { passed = true; });
  assert(passed, 'ADMIN passes');
}

// ── error format ───────────────────────────────────────────────────────────
{
  const res = fakeRes();
  liveAgentErrorHandler(new HttpError(422, 'nope', { 'routing.routable': 'x' }), {} as any, res, () => undefined);
  assert(res.statusCode === 422 && res.body.fields['routing.routable'] === 'x', 'HttpError → status + fields');
  const dup = fakeRes();
  liveAgentErrorHandler({ code: 'P2002', meta: { target: ['tenant_id', 'extension'] } }, {} as any, dup, () => undefined);
  assert(dup.statusCode === 409 && dup.body.fields['routing.extension'], 'duplicate extension → 409 with routing.extension');
  const dupN = fakeRes();
  liveAgentErrorHandler({ code: 'P2002', meta: { target: ['tenant_id', 'type', 'nmls_id'] } }, {} as any, dupN, () => undefined);
  assert(dupN.statusCode === 409 && dupN.body.fields['data.nmlsId'], 'duplicate NMLS → 409 with data.nmlsId');
  const boom = fakeRes();
  const origErr = console.error; console.error = () => undefined;
  liveAgentErrorHandler(new Error('db password=hunter2 leaked'), {} as any, boom, () => undefined);
  console.error = origErr;
  assert(boom.statusCode === 500 && boom.body.error === 'Something went wrong', 'unknown error → generic 500');
  const schema = z.object({ data: z.object({ firstName: z.string() }), routing: z.object({ extension: z.string().regex(/^\d+$/) }) });
  const r = schema.safeParse({ data: { firstName: 1 }, routing: { extension: 'ab' } });
  const f = r.success ? {} : zodFields(r.error.issues);
  assert('data.firstName' in f && 'routing.extension' in f, 'zod field paths use data.<field> / routing.<field>', f);
}

// ── contact DTO mapping ────────────────────────────────────────────────────
{
  const input = {
    id: 'ignored', createdAt: 'ignored', contactType: 'ignored',
    firstName: 'Sarah', lastName: 'Mitchell', middleName: 'J', nmlsId: ' 123456 ', jobTitle: 'Senior LO',
    mloStatus: 'Active', businessEmail: 'Sarah@Lender.COM', businessPhone: '(423) 555-0100', mobilePhone: '+1 423 555 0199',
    currentCompanyId: '', primaryState: 'TN', custom: { nested: [1, 2] },
  };
  const { columns, details } = fromDto('LOAN_OFFICER', input);
  assert(columns.email === 'sarah@lender.com' && columns.phone === '4235550100' && columns.mobilePhone === '4235550199', 'email lowercased, phones normalised');
  assert(columns.status === 'active' && details.mloStatus === 'Active', 'status normalised for routing; original spelling kept');
  assert(columns.nmlsId === '123456' && columns.companyId === null, 'NMLS trimmed; empty string → null');
  assert(!('id' in details) && !('createdAt' in details) && !('contactType' in details), 'read-only keys dropped');
  assert((details as any).middleName === 'J' && (details as any).custom.nested[1] === 2, 'unknown fields go to details');
  const row = { id: 'c1', type: 'LOAN_OFFICER', ...columns, details, createdAt: new Date(0), updatedAt: new Date(0) };
  const data = toData(row);
  assert(data.mloStatus === 'Active' && data.firstName === 'Sarah' && data.middleName === 'J' && data.primaryState === 'TN', 'round-trip restores WarpMeUI shape');
  assert(data.id === 'c1' && data.createdAt === new Date(0).toISOString(), 'id + timestamps from the row');
  const branch = fromDto('BRANCH', { branchName: 'Downtown', nmlsBranchId: '999', companyId: 'co1', address: { street: '1 Main St', state: 'TN' }, isHeadquarters: true });
  assert(branch.columns.orgName === 'Downtown' && branch.columns.nmlsId === '999' && branch.columns.companyId === 'co1', 'branch fields mapped');
  assert((branch.details as any).address.street === '1 Main St', 'branch office address kept (not a subject property)');
  const company = fromDto('COMPANY', { legalName: 'Acme Lending', nmlsCompanyId: '42', mainEmail: 'INFO@ACME.COM', contacts: [{ name: 'x' }] });
  assert(company.columns.orgName === 'Acme Lending' && company.columns.email === 'info@acme.com', 'company fields mapped');
  assert(await throwsStatus(() => fromDto('COMPANY', { notes: 'x'.repeat(31_000) }), 413), 'oversized details → 413 (not 500)');
  assert(await throwsStatus(() => fromDto('LOAN_OFFICER', { firstName: 42 }), 400), 'non-text name → 400');
}

// ── routing blockers & licences ────────────────────────────────────────────
{
  const future = new Date(Date.now() + 86_400_000);
  const past = new Date(Date.now() - 86_400_000);
  const good = { type: 'LOAN_OFFICER', status: 'active', extension: '1001', serviceZips: ['37402'], serviceCities: [], nmlsStatus: 'verified' };
  const lic = [{ status: 'approved', expiresOn: future, stateCode: 'TN' }];
  assert(routableBlockers(good, lic).length === 0, 'eligible contact has no blockers');
  assert(routableBlockers({ ...good, extension: null }, lic).includes('No FS PBX extension'), 'no extension → blocker');
  assert(routableBlockers(good, [{ status: 'approved', expiresOn: past }]).some((b) => b.includes('licence')), 'expired licence → blocker');
  assert(routableBlockers(good, [{ status: 'pending', expiresOn: null }]).some((b) => b.includes('licence')), 'pending licence → blocker');
  assert(routableBlockers({ ...good, type: 'BRANCH' }, lic).includes('Only people can receive transfers'), 'branch → blocker');
  assert(routableBlockers({ ...good, status: 'on_leave' }, lic).includes('Contact is not active'), 'inactive status → blocker');
  assert(routableBlockers({ ...good, serviceZips: [] }, lic).includes('No service ZIP codes or cities'), 'no service area → blocker');
  assert(routableBlockers({ ...good, nmlsStatus: 'failed' }, lic).includes('NMLS check failed'), 'failed NMLS → blocker');
  assert(isLicenseActive({ status: 'approved', expiresOn: null }), 'approved without expiry is active');

  const l = licenseFromDto({ state: 'tn', licenseStatus: 'Approved', licenseExpirationDate: '2030-01-01', renewalDate: '2029-12-01', licenseNotes: 'n', mloId: 'x' });
  assert(l.columns.stateCode === 'TN' && l.columns.status === 'approved' && l.columns.expiresOn instanceof Date, 'licence fields mapped');
  assert((l.details as any).renewalDate === '2029-12-01' && (l.details as any).licenseNotes === 'n' && !('mloId' in l.details), 'licence extras round-trip; ids dropped');
  assert(await throwsStatus(() => licenseFromDto({ licenseStatus: 'bogus' }), 400), 'unknown licence status → 400');
  assert(await throwsStatus(() => licenseFromDto({ licenseExpirationDate: 'not a date' }), 400), 'bad date → 400');
  const dto = toLicenseDTO({ id: 'l1', contactId: 'c1', stateCode: 'TN', status: 'approved', expiresOn: new Date('2030-01-01'), details: { renewalDate: 'r' } });
  assert(dto.state === 'TN' && dto.licenseStatus === 'approved' && dto.renewalDate === 'r' && dto.licenseExpirationDate?.startsWith('2030'), 'licence DTO shape');

  const c = toContactDTO({
    id: 'c1', type: 'LOAN_OFFICER', status: 'active', routable: true, extension: '1001', serviceZips: ['37402'],
    serviceCities: ['chattanooga|TN'], specialtyTags: ['VA'], nmlsStatus: 'unchecked', nmlsVerifiedOn: null, details: {},
    createdAt: new Date(), updatedAt: new Date(), company: { orgName: 'Acme' }, branch: null, staffUser: { id: 's1' },
    licenses: [{ id: 'l1', contactId: 'c1', stateCode: 'TN', status: 'approved', expiresOn: null, details: {} }, { id: 'l2', contactId: 'c1', stateCode: 'GA', status: 'expired', expiresOn: null, details: {} }],
  });
  assert(c.routing.serviceCities[0]?.city === 'Chattanooga' && c.routing.serviceCities[0]?.state === 'TN', 'cities returned as {city,state}');
  assert(c.derived.statesLicensed.join() === 'TN' && c.derived.licenseCount === 2 && c.derived.hasActiveLicenses, 'derived licence summary');
  assert(c.derived.companyName === 'Acme' && c.staffUserId === 's1' && c.licenses?.length === 2, 'derived names + staff link');
}

// ── normalisation ──────────────────────────────────────────────────────────
assert(normPhone('1-423-555-0100') === '4235550100' && normPhone('') === null, 'normPhone');
assert(normStatus('On Leave') === 'on_leave' && normStatus(undefined) === 'active', 'normStatus');
assert(cityKey('  Chattanooga ', 'tn') === 'chattanooga|TN' && parseCityKey('east ridge|TN').city === 'East Ridge', 'city keys');

// ── eligibility query ──────────────────────────────────────────────────────
{
  const w: any = eligibleWhere('t1', { zip: '37402', stateCode: 'tn', city: 'Chattanooga', specialty: 'VA' });
  assert(w.tenantId === 't1' && w.routable === true && w.status === 'active' && w.extension.not === null, 'tenant, routable, active, has extension');
  assert(w.licenses.some.stateCode === 'TN' && w.licenses.some.status === 'approved', 'approved licence in the property state');
  assert(w.AND[0].OR.length === 2 && w.AND[0].OR[1].serviceCities.has === 'chattanooga|TN', 'ZIP or city match');
  assert(w.AND[1].nmlsStatus.notIn.includes('failed') && w.specialtyTags.has === 'VA', 'NMLS ok + specialty');
  assert(!('specialtyTags' in (eligibleWhere('t1', { zip: '37402', stateCode: 'TN' }) as any)), 'no specialty filter unless asked');
}

// ── SSE fan-out ────────────────────────────────────────────────────────────
{
  const a = fakeRes(), a2 = fakeRes(), b = fakeRes(), other = fakeRes();
  const offA = addConnection('userA', 't1', a);
  addConnection('userA', 't1', a2);
  addConnection('userB', 't1', b);
  addConnection('userA-other-tenant', 't2', other);
  dispatch(JSON.stringify({ type: 'transfer.ringing', tenantId: 't1', audience: ['userA'], data: { transferId: 'x' } }));
  assert(a.writes.length === 1 && a2.writes.length === 1, 'every tab of the audience gets the event');
  assert(b.writes.length === 0 && other.writes.length === 0, 'non-audience and other tenants get nothing');
  assert(a.writes[0] === sseFrame('transfer.ringing', { transferId: 'x' }) && a.writes[0].startsWith('event: transfer.ringing\ndata: '), 'SSE frame format');
  dispatch(JSON.stringify({ type: 'transfer.ringing', tenantId: 't2', audience: ['userA'], data: {} }));
  assert(a.writes.length === 1, 'tenant mismatch on the envelope is ignored');
  dispatch('not json'); dispatch(JSON.stringify({ nope: true }));
  assert(a.writes.length === 1, 'malformed payloads ignored');
  offA();
  dispatch(JSON.stringify({ type: 'notification.created', tenantId: 't1', audience: ['userA'], data: {} }));
  assert(a.writes.length === 1 && a2.writes.length === 2, 'closed tab stops receiving; others continue');
}

// ── misc ───────────────────────────────────────────────────────────────────
assert(/Mon|Tue|Wed|Thu|Fri|Sat|Sun/.test(formatCallbackTime('2027-01-05T15:00:00Z', 'America/New_York')), 'callback time formatted in customer zone');
assert(formatCallbackTime('2027-01-05T15:00:00Z', 'Not/AZone').includes('UTC'), 'bad time zone falls back to UTC');
assert(await withTimeout(new Promise((r) => setTimeout(() => r('late'), 200)), 20, 'fallback') === 'fallback', 'withTimeout falls back');
assert(await withTimeout(Promise.resolve('fast'), 200, 'fallback') === 'fast', 'withTimeout passes fast results');
assert(await withTimeout(Promise.reject(new Error('x')), 200, 'fallback') === 'fallback', 'withTimeout swallows rejections');
{
  const n = toNotificationDTO({ id: 'n1', type: 'CALLBACK_BOOKED', title: 't', message: 'm', isRead: false, createdAt: new Date(0), relatedEntityType: 'appointment', relatedEntityId: '7' });
  assert(n.category === 'scheduling' && n.related?.type === 'appointment' && n.related.id === '7', 'notification DTO + category');
}

console.log(`\n✨ ALL ${total} LIVEAGENT UNIT TESTS PASSED!`);
process.exit(0);
