// LiveAgent R1 — integration tests against a real, migrated PostgreSQL (HTTP API + agent-side modules).
//
// Skipped unless LIVEAGENT_TEST_DATABASE_URL points at a DISPOSABLE database with all migrations applied:
//   docker run -d --name la-r1-test-db -e POSTGRES_USER=la_test -e POSTGRES_PASSWORD=la_test_pw \
//     -e POSTGRES_DB=la_test -p 127.0.0.1:55432:5432 pgvector/pgvector:pg16
//   DATABASE_URL=postgresql://la_test:la_test_pw@127.0.0.1:55432/la_test npx prisma migrate deploy   (repo root)
//   LIVEAGENT_TEST_DATABASE_URL=postgresql://la_test:la_test_pw@127.0.0.1:55432/la_test npm test   (backend/)
// Every run uses fresh tenants with random slugs and deletes them afterwards.
const TEST_URL = process.env.LIVEAGENT_TEST_DATABASE_URL;
if (!TEST_URL) {
  console.log('🧪 LiveAgent R1 — DB integration\n  ⏭  skipped: set LIVEAGENT_TEST_DATABASE_URL to a disposable, migrated database.\n');
  process.exit(0);
}

import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';

const suffix = randomUUID().slice(0, 8);
const SLUG_A = `la-test-a-${suffix}`;
const SLUG_B = `la-test-b-${suffix}`;
process.env.DATABASE_URL = TEST_URL;
process.env.LIVE_EVENTS_DATABASE_URL = TEST_URL;
process.env.LIVEAGENT_INTEGRATION_ENABLED = 'true';
process.env.DEFAULT_TENANT_SLUG = SLUG_A;
process.env.STAFF_JWT_SECRET = 's'.repeat(64);
process.env.MLO_AGENT_ANSWER_TIMEOUT_SECONDS = '15';
delete process.env.FSPBX_DB_HOST; // getQueueMembers must fail fast → empty audience is fine

const { prisma } = await import('../services/database.js');
if (!prisma) { console.error('❌ Prisma client not available (run npm run prisma:generate)'); process.exit(1); }
const db: any = prisma;
const express = (await import('express')).default;
const bcrypt = (await import('bcryptjs')).default;
const { default: laAuthRouter } = await import('../routes/liveagent/auth.js');
const { default: laRouter } = await import('../routes/liveagent/index.js');
const { requireStaff, signStaffToken } = await import('../liveagent/auth.js');
const { liveAgentErrorHandler } = await import('../liveagent/errors.js');
const { startLiveEventListener, isListening } = await import('../liveagent/sse-hub.js');
const { publishLiveEvent } = await import('../liveagent/live-events.js');
const { eligibleContacts } = await import('../liveagent/routing.js');
const { resolveCallbackOwner } = await import('../liveagent/assign.js');
const tlog = await import('../liveagent/transfer-log.js');
const { onAppointmentBooked } = await import('../liveagent/booking-hooks.js');
const { resetTenantCache } = await import('../liveagent/tenant.js');

let total = 0;
let failed = false;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, detail === undefined ? '' : JSON.stringify(detail)); failed = true; throw new Error(name); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => Promise<boolean> | boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return true; await sleep(50); }
  return false;
}

console.log('🧪 LiveAgent R1 — DB integration\n');

// ── fixtures ─────────────────────────────────────────────────────────────────
const tenantA = await db.tenant.create({ data: { name: 'Test Lender A', slug: SLUG_A } });
const tenantB = await db.tenant.create({ data: { name: 'Test Lender B', slug: SLUG_B } });
resetTenantCache();
const PW = 'correct horse battery staple';
const hash = await bcrypt.hash(PW, 4);
async function staff(tenantId: string, role: string, email: string, contact: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  const c = await db.contact.create({ data: { tenantId, type: ['MANAGER', 'ADMIN'].includes(role) ? 'INTERNAL' : role, email, ...contact } });
  return db.staffUser.create({ data: { tenantId, role, email, passwordHash: hash, contactId: c.id, ...extra } });
}
const admin = await staff(tenantA.id, 'ADMIN', `admin-${suffix}@a.test`, { firstName: 'Ada', lastName: 'Admin' });
const manager = await staff(tenantA.id, 'MANAGER', `mgr-${suffix}@a.test`, { firstName: 'Max', lastName: 'Manager' });
const officer = await staff(tenantA.id, 'LOAN_OFFICER', `lo-${suffix}@a.test`, { firstName: 'Sarah', lastName: 'Mitchell', nmlsId: `N${suffix}`, extension: '1001' });
const inactive = await staff(tenantA.id, 'LOAN_OFFICER', `gone-${suffix}@a.test`, {}, { active: false });
const adminB = await staff(tenantB.id, 'ADMIN', `admin-${suffix}@b.test`);
const tok = (u: any) => signStaffToken(u);

// ── app (same mounting as index.ts) ──────────────────────────────────────────
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '32kb' }));
app.use('/api/la/auth', laAuthRouter);
app.use('/api/la', requireStaff, laRouter);
app.use('/api/la', liveAgentErrorHandler);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/la`;
async function call(method: string, path: string, opts: { token?: string; body?: unknown; ip?: string } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      'X-Forwarded-For': opts.ip ?? '10.0.0.1',
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
  const text = await res.text();
  let body: any = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  return { status: res.status, body };
}

try {
  // ── auth ───────────────────────────────────────────────────────────────────
  const good = await call('POST', '/auth/login', { body: { email: officer.email.toUpperCase(), password: PW }, ip: '10.1.0.1' });
  assert(good.status === 200 && typeof good.body.token === 'string', 'login works (email case-insensitive)');
  assert(good.body.user.firstName === 'Sarah' && good.body.user.extension === '1001' && good.body.user.tenantName === 'Test Lender A', 'StaffUserDTO carries contact + tenant');
  assert(!JSON.stringify(good.body.user).includes('passwordHash'), 'password hash never returned');
  const wrong = await call('POST', '/auth/login', { body: { email: officer.email, password: 'nope-nope-nope' }, ip: '10.1.0.2' });
  const unknown = await call('POST', '/auth/login', { body: { email: `nobody-${suffix}@a.test`, password: 'nope-nope-nope' }, ip: '10.1.0.3' });
  assert(wrong.status === 401 && unknown.status === 401 && wrong.body.error === unknown.body.error, 'wrong password and unknown email → identical 401');
  assert((await call('POST', '/auth/login', { body: { email: inactive.email, password: PW }, ip: '10.1.0.4' })).status === 401, 'inactive user → 401');
  assert((await call('POST', '/auth/login', { body: { email: 'bad' }, ip: '10.1.0.5' })).status === 400, 'malformed login → 400');
  let last = 0;
  for (let i = 0; i < 11; i++) last = (await call('POST', '/auth/login', { body: { email: `x${i}-${suffix}@a.test`, password: 'p' }, ip: '10.9.9.9' })).status;
  assert(last === 429, '11th login in a minute from one IP → 429');
  assert((await call('POST', '/auth/login', { body: { email: officer.email, password: PW }, ip: '10.9.9.10' })).status === 200, 'rate limit is per client IP (X-Forwarded-For), not global');

  const me = await call('GET', '/auth/me', { token: good.body.token });
  assert(me.status === 200 && me.body.user.id === officer.id, '/auth/me');
  assert((await call('GET', '/auth/me')).status === 401, 'no token → 401');
  assert((await call('GET', '/auth/me', { token: signStaffToken({ id: officer.id, tenantId: tenantB.id, role: 'LOAN_OFFICER' }) })).status === 401, 'token whose tenant does not match the user → 401');
  assert((await call('GET', '/auth/me', { token: tok(inactive) })).status === 401, 'deactivated user’s existing token → 401');
  const lkNoRoom = await call('POST', '/auth/livekit-token', { token: tok(officer), body: {} });
  assert(lkNoRoom.status === 200 || lkNoRoom.status === 503, 'livekit-token without a room → token (or 503 when LiveKit unset)');
  assert([403, 503].includes((await call('POST', '/auth/livekit-token', { token: tok(officer), body: { room: 'customer_room_1' } })).status), 'livekit-token for a room the officer did not answer → 403');

  // ── presence ───────────────────────────────────────────────────────────────
  const p0 = await call('GET', '/presence', { token: tok(officer) });
  assert(p0.body.requested === 'OFFLINE' && p0.body.live === null && p0.body.mismatch === false, 'presence defaults to OFFLINE, live null');
  const p1 = await call('PATCH', '/presence', { token: tok(officer), body: { status: 'AVAILABLE' } });
  assert(p1.status === 200 && p1.body.requested === 'AVAILABLE', 'presence set to AVAILABLE');
  assert((await call('PATCH', '/presence', { token: tok(officer), body: { status: 'BUSY' } })).status === 400, 'invalid presence → 400');

  // ── directory ──────────────────────────────────────────────────────────────
  const company = await call('POST', '/contacts', { token: tok(manager), body: { type: 'COMPANY', data: { legalName: 'Acme Lending', nmlsCompanyId: `C${suffix}`, contacts: [{ name: 'x' }] } } });
  assert(company.status === 201 && company.body.data.legalName === 'Acme Lending' && company.body.data.contacts.length === 1, 'manager creates a company; unknown fields round-trip');
  const branch = await call('POST', '/contacts', { token: tok(manager), body: { type: 'BRANCH', data: { branchName: 'Downtown', companyId: company.body.id } } });
  assert(branch.status === 201, 'branch under the company');
  assert((await call('POST', '/contacts', { token: tok(officer), body: { type: 'LOAN_OFFICER', data: { firstName: 'X' } } })).status === 403, 'LOAN_OFFICER cannot create contacts → 403');
  const loIn = { firstName: 'Lee', lastName: 'Lender', mloStatus: 'Active', nmlsId: `L${suffix}`, currentCompanyId: company.body.id, currentBranchId: branch.body.id, preferredName: 'Lee' };
  const noExt = await call('POST', '/contacts', { token: tok(manager), body: { type: 'LOAN_OFFICER', data: loIn, routing: { routable: true, serviceZips: ['37402'] } } });
  assert(noExt.status === 422 && noExt.body.error.includes('No FS PBX extension') && noExt.body.fields['routing.routable'], 'routable without extension → 422 listing the blocker');
  const lee = await call('POST', '/contacts', { token: tok(manager), body: { type: 'LOAN_OFFICER', data: loIn, routing: { extension: '2002', serviceZips: ['37402'], serviceCities: [{ city: 'Chattanooga', state: 'TN' }], specialtyTags: ['VA'] } } });
  assert(lee.status === 201 && lee.body.routing.routable === false && lee.body.routing.routableBlockers.some((b: string) => b.includes('licence')), 'created non-routable; blockers explain why');
  assert(lee.body.derived.companyName === 'Acme Lending' && lee.body.derived.branchName === 'Downtown', 'derived company / branch names');
  const leeId = lee.body.id;
  assert((await call('PATCH', `/contacts/${leeId}`, { token: tok(manager), body: { routing: { routable: true } } })).status === 422, 'routable without an approved licence → 422');
  assert((await call('POST', `/contacts/${leeId}/licenses`, { token: tok(manager), body: { state: 'ZZ', licenseStatus: 'approved' } })).status === 400, 'licence with an invalid state → 400');
  const lic = await call('POST', `/contacts/${leeId}/licenses`, { token: tok(manager), body: { state: 'TN', licenseStatus: 'approved', nmlsLicenseNumber: 'TN-1', verificationSource: 'nmls', renewalDate: '2027-06-01' } });
  assert(lic.status === 201 && lic.body.state === 'TN' && lic.body.renewalDate === '2027-06-01', 'licence added; extras round-trip');
  const onR = await call('PATCH', `/contacts/${leeId}`, { token: tok(manager), body: { routing: { routable: true } } });
  assert(onR.status === 200 && onR.body.routing.routable === true && onR.body.routing.routableBlockers.length === 0, 'now routable');
  const jobsBefore = await db.directorySyncJob.count({ where: { contactId: leeId } });
  const exp = await call('PATCH', `/contacts/${leeId}/licenses/${lic.body.id}`, { token: tok(manager), body: { state: 'TN', licenseStatus: 'expired' } });
  assert(exp.status === 200 && exp.body.licenseStatus === 'expired', 'licence set to expired');
  const afterExp = await call('GET', `/contacts/${leeId}`, { token: tok(officer) });
  assert(afterExp.body.routing.routable === false, 'expired licence → contact automatically non-routable');
  assert(await db.directorySyncJob.count({ where: { contactId: leeId } }) > jobsBefore, 'licence change queued a sync job');
  assert(afterExp.body.licenses.length === 1 && afterExp.body.data.preferredName === 'Lee' && afterExp.body.data.mloStatus === 'Active', 'GET /:id includes licences and the original fields');
  await call('PATCH', `/contacts/${leeId}/licenses/${lic.body.id}`, { token: tok(manager), body: { state: 'TN', licenseStatus: 'approved' } });
  await call('PATCH', `/contacts/${leeId}`, { token: tok(manager), body: { routing: { routable: true } } });
  const onLeave = await call('PATCH', `/contacts/${leeId}`, { token: tok(manager), body: { data: { ...loIn, mloStatus: 'On Leave' } } });
  assert(onLeave.status === 200 && onLeave.body.routing.routable === false && onLeave.body.data.mloStatus === 'On Leave', 'status edit that blocks routing switches routing off (no 422)');
  await call('PATCH', `/contacts/${leeId}`, { token: tok(manager), body: { data: loIn, routing: { routable: true } } });

  const dupExt = await call('POST', '/contacts', { token: tok(manager), body: { type: 'PROCESSOR', data: { firstName: 'Dup' }, routing: { extension: '2002' } } });
  assert(dupExt.status === 409 && dupExt.body.fields['routing.extension'], 'duplicate extension in the same tenant → 409 (routing.extension)');
  const dupNmls = await call('POST', '/contacts', { token: tok(manager), body: { type: 'LOAN_OFFICER', data: { firstName: 'Dup', nmlsId: `L${suffix}` } } });
  assert(dupNmls.status === 409 && dupNmls.body.fields['data.nmlsId'], 'duplicate NMLS ID → 409 (data.nmlsId)');
  assert((await call('POST', '/contacts', { token: tok(adminB), body: { type: 'PROCESSOR', data: { firstName: 'Other' }, routing: { extension: '2002' } } })).status === 201, 'same extension in another tenant is allowed');
  assert((await call('GET', `/contacts/${leeId}`, { token: tok(adminB) })).status === 404, 'tenant B cannot read tenant A’s contact');
  assert((await call('PATCH', `/contacts/${leeId}`, { token: tok(adminB), body: { data: { firstName: 'Hacked' } } })).status === 404, 'tenant B cannot update tenant A’s contact');
  const badParent = await call('POST', '/contacts', { token: tok(manager), body: { type: 'LOAN_OFFICER', data: { firstName: 'Orphan', currentBranchId: company.body.id } } });
  assert(badParent.status === 400 && badParent.body.fields['data.currentBranchId'], 'branch id pointing at a company → 400 on data.currentBranchId');
  const badZip = await call('PATCH', `/contacts/${leeId}`, { token: tok(manager), body: { routing: { serviceZips: ['123'] } } });
  assert(badZip.status === 400 && Object.keys(badZip.body.fields).some((k) => k.startsWith('routing.serviceZips')), 'bad ZIP → 400 with routing.serviceZips path');

  const list = await call('GET', '/contacts?type=LOAN_OFFICER,PROCESSOR,UNDERWRITER,SME,INTERNAL&limit=500', { token: tok(officer) });
  assert(list.status === 200 && list.body.items.every((c: any) => c.type !== 'COMPANY') && list.body.total === list.body.items.length, 'list filtered by type list');
  const orgs = await call('GET', '/contacts?type=COMPANY', { token: tok(officer) });
  const acme = orgs.body.items.find((c: any) => c.id === company.body.id);
  assert(acme?.derived.mloCount === 1 && acme?.derived.branchCount === 1, 'company mloCount / branchCount', acme?.derived);
  const routableOnly = await call('GET', '/contacts?routable=true', { token: tok(officer) });
  assert(routableOnly.body.items.length === 1 && routableOnly.body.items[0].id === leeId, '?routable=true');

  const audits = await db.directoryAudit.findMany({ where: { contactId: leeId } });
  assert(audits.some((a: any) => a.action === 'create') && audits.some((a: any) => a.action === 'update') && audits.some((a: any) => a.action === 'license_add') && audits.every((a: any) => a.actorUserId === manager.id), 'every write is audited with the actor');

  // ── eligibility ────────────────────────────────────────────────────────────
  const ids = (rows: any[]) => rows.map((r) => r.id);
  assert(ids(await eligibleContacts(tenantA.id, { zip: '37402', stateCode: 'TN' })).includes(leeId), 'eligible by ZIP');
  assert(ids(await eligibleContacts(tenantA.id, { zip: '99999', stateCode: 'TN', city: 'chattanooga' })).includes(leeId), 'eligible by city');
  assert(!ids(await eligibleContacts(tenantA.id, { zip: '37402', stateCode: 'GA' })).includes(leeId), 'excluded: no licence in that state');
  assert(ids(await eligibleContacts(tenantA.id, { zip: '37402', stateCode: 'TN', specialty: 'VA' })).includes(leeId), 'matches specialty');
  assert(!ids(await eligibleContacts(tenantA.id, { zip: '37402', stateCode: 'TN', specialty: 'Jumbo' })).includes(leeId), 'excluded: wrong specialty');
  await db.contact.update({ where: { id: leeId }, data: { nmlsStatus: 'failed' } });
  assert(!ids(await eligibleContacts(tenantA.id, { zip: '37402', stateCode: 'TN' })).includes(leeId), 'excluded: failed NMLS');
  await db.contact.update({ where: { id: leeId }, data: { nmlsStatus: 'verified' } });
  await db.contactLicense.update({ where: { id: lic.body.id }, data: { expiresOn: new Date(Date.now() - 1000) } });
  assert(!ids(await eligibleContacts(tenantA.id, { zip: '37402', stateCode: 'TN' })).includes(leeId), 'excluded: licence past its expiry date');
  await db.contactLicense.update({ where: { id: lic.body.id }, data: { expiresOn: null } });
  assert(ids(await eligibleContacts(tenantB.id, { zip: '37402', stateCode: 'TN' })).length === 0, 'other tenant sees nobody');

  // ── callback owner ─────────────────────────────────────────────────────────
  const leeUser = await db.staffUser.create({ data: { tenantId: tenantA.id, role: 'LOAN_OFFICER', email: `lee-${suffix}@a.test`, passwordHash: hash, contactId: leeId } });
  assert((await resolveCallbackOwner({ tenantId: tenantA.id, loanOfficerEmail: officer.email.toUpperCase(), zip: '37402', stateCode: 'TN' })).ownerId === officer.id, 'owner = calendar loanOfficerEmail match');
  assert((await resolveCallbackOwner({ tenantId: tenantA.id, loanOfficerEmail: 'nobody@x.test', zip: '37402', stateCode: 'TN' })).ownerId === leeUser.id, 'no email match → eligible officer');
  const none = await resolveCallbackOwner({ tenantId: tenantA.id, zip: '00000', stateCode: 'AK' });
  assert(none.ownerId === null && none.notifyIds.join() === manager.id, 'nobody eligible → managers notified, no owner');

  // ── transfer log state machine ─────────────────────────────────────────────
  startLiveEventListener();
  assert(await until(() => isListening(), 5000), 'API-side LISTEN connection is up');
  const profile = { borrower_name: 'Jordan', transaction_type: 'TT-PUR', target_price: 350_000, down_payment: 35_000, stated_credit_score: 700, contact_mobile: '4235554821' } as any;
  const ringArgs = { roomName: `room-${suffix}`, applicationId: null, profile, zip: '37402', queueExtension: '7042', queueName: 'TN', stateCode: 'TN' };

  const h1 = tlog.beginRinging(ringArgs);
  await h1.ready;
  const row1 = await db.mloTransfer.findUnique({ where: { id: h1.id } });
  assert(row1?.outcome === 'ringing' && row1.tenantId === tenantA.id && row1.ringingAt && row1.card.firstName === 'Jordan', 'beginRinging writes a ringing row with the card');
  assert(!JSON.stringify(row1.card).includes('700'), 'stored card has no credit score');
  tlog.appendStatement(h1, 'Also my rate is 7%.');
  tlog.appendStatement(h1, 'We would like to close in 3 months.');
  assert(await until(async () => (await db.mloTransfer.findUnique({ where: { id: h1.id } })).appended.length === 1), 'appended statements filtered (rate dropped, timeline kept)');
  const ans = await tlog.markAnswered(h1, '1001');
  assert(ans.agentName === 'Sarah Mitchell' && ans.agentNmls === `N${suffix}`, 'markAnswered returns officer name + NMLS from the directory');
  const row1b = await db.mloTransfer.findUnique({ where: { id: h1.id } });
  assert(row1b.outcome === 'connected' && row1b.answeredStaffUserId === officer.id && row1b.answeredAt, 'row marked connected by the answering staff user');
  tlog.markEnded(h1, 'abandoned');
  await sleep(200);
  assert((await db.mloTransfer.findUnique({ where: { id: h1.id } })).outcome === 'connected', 'markEnded after answer is a no-op');
  tlog.markCallFinished(h1);
  assert(await until(async () => Boolean((await db.mloTransfer.findUnique({ where: { id: h1.id } })).endedAt)), 'connected call gets endedAt when it finishes');
  assert(await until(async () => (await db.notification.count({ where: { staffUserId: officer.id, type: 'TRANSFER_CONNECTED' } })) === 1), 'TRANSFER_CONNECTED notification for the officer');

  const h2 = tlog.beginRinging(ringArgs);
  tlog.markEnded(h2, 'timeout', 'no human answer');
  assert(await until(async () => (await db.mloTransfer.findUnique({ where: { id: h2.id } }))?.outcome === 'timeout'), 'timeout recorded');
  await tlog.logNoAgents({ roomName: `room2-${suffix}`, applicationId: null, queueExtension: '7042', queueName: 'TN', stateCode: 'TN' });
  assert((await db.mloTransfer.count({ where: { roomName: `room2-${suffix}`, outcome: 'no_agents' } })) === 1, 'no_agents recorded');

  const stale = await db.mloTransfer.create({ data: { tenantId: tenantA.id, summary: '', outcome: 'ringing', ringingAt: new Date(Date.now() - 10 * 60_000), roomName: `stale-${suffix}` } });
  await tlog.sweepStaleRinging();
  const staleAfter = await db.mloTransfer.findUnique({ where: { id: stale.id } });
  assert(staleAfter.outcome === 'error' && staleAfter.endedAt, 'sweeper closes transfers stuck in "ringing"');

  // ── booking hook ───────────────────────────────────────────────────────────
  const conf = `CNF-${suffix}`;
  await db.$executeRaw`INSERT INTO appointments (confirmation_number, booking_key, google_event_id, calendar_id, customer_name, customer_email, zip_code, state_code, queue_number, start_time_utc, end_time_utc, customer_timezone)
    VALUES (${conf}, ${'bk-' + suffix}, ${'ge-' + suffix}, 'cal', 'Jordan Smith', 'j@x.test', '37402', 'TN', '7042', now() + interval '1 day', now() + interval '1 day 30 minutes', 'America/New_York')`;
  await onAppointmentBooked({ confirmationNumber: conf, roomName: `room-${suffix}`, zipCode: '37402', stateCode: 'TN', customerName: 'Jordan Smith', start: new Date(Date.now() + 86_400_000).toISOString(), customerTimeZone: 'America/New_York', loanOfficerEmail: officer.email });
  const appt = await db.appointment.findUnique({ where: { confirmationNumber: conf } });
  assert(appt.assignedStaffUserId === officer.id && appt.tenantId === tenantA.id && appt.mloTransferId === h2.id, 'booking: owner assigned, linked to the timed-out transfer');
  assert((await db.mloTransfer.findUnique({ where: { id: h2.id } })).outcome === 'callback_booked', 'that transfer is now callback_booked');
  const cb = await db.notification.findFirst({ where: { staffUserId: officer.id, type: 'CALLBACK_BOOKED' } });
  assert(cb?.title === 'Callback booked — Jordan' && cb.message.includes(conf) && cb.message.includes('Purchase'), 'CALLBACK_BOOKED notification (with product from the transfer card)', cb);

  // ── notifications API ──────────────────────────────────────────────────────
  const nl = await call('GET', '/notifications?limit=1', { token: tok(officer) });
  assert(nl.status === 200 && nl.body.items.length === 1 && typeof nl.body.nextBefore === 'string', 'notifications page + nextBefore');
  const nl2 = await call('GET', `/notifications?limit=50&before=${encodeURIComponent(nl.body.nextBefore)}`, { token: tok(officer) });
  assert(nl2.body.items.every((n: any) => n.id !== nl.body.items[0].id), 'before cursor pages backwards');
  const uc = await call('GET', '/notifications/unread-count', { token: tok(officer) });
  assert(uc.body.count >= 2, 'unread count');
  assert((await call('PATCH', `/notifications/${nl.body.items[0].id}/read`, { token: tok(adminB) })).body.ok === true, 'marking someone else’s notification is a silent no-op');
  assert((await call('GET', '/notifications/unread-count', { token: tok(officer) })).body.count === uc.body.count, '…and does not change their count');
  await call('PATCH', `/notifications/${nl.body.items[0].id}/read`, { token: tok(officer) });
  assert((await call('GET', '/notifications/unread-count', { token: tok(officer) })).body.count === uc.body.count - 1, 'mark one read');
  const ra = await call('PATCH', '/notifications/read-all', { token: tok(officer) });
  assert(ra.body.ok && (await call('GET', '/notifications/unread-count', { token: tok(officer) })).body.count === 0, 'read-all');

  // ── transfers API ──────────────────────────────────────────────────────────
  assert((await call('GET', '/transfers', { token: tok(officer) })).status === 403, 'transfer log is MANAGER/ADMIN only');
  const tl = await call('GET', '/transfers?limit=2', { token: tok(manager) });
  assert(tl.status === 200 && tl.body.items.length === 2 && tl.body.items[0].transferredAt >= tl.body.items[1].transferredAt, 'transfer log newest first');
  const connected = (await call('GET', '/transfers?limit=50', { token: tok(manager) })).body.items.find((t: any) => t.id === h1.id);
  assert(connected?.agentName === 'Sarah Mitchell' && connected.answeredExtension === '1001' && typeof connected.secondsToAnswer === 'number', 'TransferDTO fields');
  assert((await call('GET', '/transfers', { token: tok(adminB) })).body.items.length === 0, 'tenant B sees none of A’s transfers');
  const h3 = tlog.beginRinging(ringArgs);
  await h3.ready;
  await db.mloTransfer.update({ where: { id: h3.id }, data: { audienceStaffIds: [officer.id] } });
  const active = await call('GET', '/transfers/active', { token: tok(officer) });
  assert(active.body.items.some((t: any) => t.transferId === h3.id && t.card.firstName === 'Jordan' && t.expiresAt > Date.now()), '/transfers/active restores a ringing card for its audience');
  assert(!(await call('GET', '/transfers/active', { token: tok(manager) })).body.items.some((t: any) => t.transferId === h3.id), '…but not for staff outside the audience');

  // ── SSE ────────────────────────────────────────────────────────────────────
  const ctrl = new AbortController();
  const sse = await fetch(`${base}/events`, { headers: { Authorization: `Bearer ${tok(officer)}` }, signal: ctrl.signal });
  assert(sse.status === 200 && (sse.headers.get('content-type') || '').startsWith('text/event-stream'), 'SSE stream opens');
  const reader = sse.body!.getReader();
  let buf = '';
  const readUntil = async (needle: string, ms = 4000) => {
    const end = Date.now() + ms;
    while (!buf.includes(needle) && Date.now() < end) {
      const r = await Promise.race([reader.read(), sleep(Math.max(1, end - Date.now())).then(() => null)]);
      if (!r || r.done) break;
      buf += new TextDecoder().decode(r.value);
    }
    return buf.includes(needle);
  };
  assert(await readUntil('event: hello'), 'hello event first');
  assert(buf.includes('retry: 3000'), 'retry hint sent');
  await publishLiveEvent({ type: 'transfer.appended', tenantId: tenantB.id, audience: [officer.id], data: { transferId: 'wrong-tenant', text: 'x' } });
  await publishLiveEvent({ type: 'transfer.appended', tenantId: tenantA.id, audience: [officer.id], data: { transferId: 'sse-1', text: 'hello' } });
  assert(await readUntil('"transferId":"sse-1"'), 'published event reaches the stream via LISTEN/NOTIFY');
  assert(!buf.includes('wrong-tenant'), 'event for another tenant is not delivered');
  await call('PATCH', '/presence', { token: tok(officer), body: { status: 'AWAY' } });
  assert(await readUntil('event: presence.changed'), 'presence change pushed to the user’s stream');
  ctrl.abort();

  // ── deactivate ─────────────────────────────────────────────────────────────
  assert((await call('DELETE', `/contacts/${leeId}`, { token: tok(manager) })).status === 403, 'only ADMIN can deactivate');
  assert((await call('DELETE', `/contacts/${leeId}`, { token: tok(admin) })).status === 204, 'ADMIN deactivates → 204');
  const gone = await db.contact.findUnique({ where: { id: leeId } });
  assert(gone.status === 'inactive' && gone.routable === false && gone.extension === null && gone.details.formerExtension === '2002', 'deactivated: inactive, unroutable, extension freed');
  assert((await db.staffUser.findUnique({ where: { id: leeUser.id } })).active === false, 'their login is deactivated too');
  assert((await call('POST', '/contacts', { token: tok(manager), body: { type: 'LOAN_OFFICER', data: { firstName: 'New', lastName: 'Hire' }, routing: { extension: '2002' } } })).status === 201, 'freed extension can be reused');
  assert(!(await call('GET', '/contacts?type=LOAN_OFFICER', { token: tok(officer) })).body.items.some((c: any) => c.id === leeId), 'deactivated contacts drop out of the list');
} catch (e) {
  if (!failed) { console.error('  ❌ unexpected error:', e); failed = true; }
} finally {
  server.close();
  // Clean up everything this run created.
  const tenantIds = [tenantA.id, tenantB.id];
  const contactIds = (await db.contact.findMany({ where: { tenantId: { in: tenantIds } }, select: { id: true } })).map((c: any) => c.id);
  await db.notification.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await db.appointment.deleteMany({ where: { confirmationNumber: `CNF-${suffix}` } });
  await db.mloTransfer.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await db.directorySyncJob.deleteMany({ where: { contactId: { in: contactIds } } });
  await db.directoryAudit.deleteMany({ where: { contactId: { in: contactIds } } });
  await db.staffUser.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await db.contact.updateMany({ where: { tenantId: { in: tenantIds } }, data: { companyId: null, branchId: null } });
  await db.contact.deleteMany({ where: { tenantId: { in: tenantIds } } });
  await db.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  await db.$disconnect();
}

if (failed) process.exit(1);
console.log(`\n✨ ALL ${total} LIVEAGENT DB INTEGRATION TESTS PASSED!`);
process.exit(0);
