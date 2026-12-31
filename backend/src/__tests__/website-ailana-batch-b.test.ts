// Website Ailana — meetings, callbacks, alerts, lead store, recap, browser context
// (plan Phases 3, 5, 6, 7). Everything runs under the website simulation stand-ins, so no
// calendar, email, SIP or database call leaves the process.

import { activateWebsiteSimulationForTests, getWebsiteSimRecords, simNow } from '../website-ailana/sim-mocks.js';
import { checkWebsiteFinalState } from '../website-ailana/sim-checks.js';
import type { WebsiteSimRecords } from '../website-ailana/sim-mocks.js';
import { WebsiteSessionState, scrubSensitive, buildSessionSummary, containsSsn } from '../website-ailana/session-state.js';
import { resourceAvailabilityText } from '../website-ailana/system-prompt.js';
import { WebsiteAlerts, alertText } from '../website-ailana/alerts.js';
import { WebsiteBooking, spreadTimes } from '../website-ailana/booking.js';
import { WebsiteCallbacks, normalizeUsPhone, displayPhone } from '../website-ailana/callback.js';
import { websiteCrm, type LeadRecord } from '../website-ailana/crm.js';
import { applyVisitorFacts } from '../website-ailana/tools.js';
import { buildRecapText, sendRecapIfConsented } from '../website-ailana/recap-email.js';
import { buildDigestText } from '../website-ailana/lead-digest.js';
import { sanitizeBrowserContext, websiteTokenMetadata } from '../website-ailana/browser-context.js';
import { buildRawEmail, isValidEmail } from '../website-ailana/email.js';
import { queueForInterest, calendarForQueue, alertExtensions, teamSendsEnabled } from '../website-ailana/config.js';
import { emailResources, publishedResources } from '../website-ailana/resources-email.js';
import { contactNote, missingFactLabels, meetingDetailsQuestion } from '../website-ailana/turn-notes.js';

console.log('🧪 Website Ailana — Meetings, Callbacks, Alerts & Leads Tests\n');

let total = 0;
let passed = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) {
    passed++;
    console.log(`  ✅ ${total}. ${name}`);
  } else {
    console.error(`  ❌ ${total}. FAILED: ${name}`, detail !== undefined ? JSON.stringify(detail) : '');
    process.exit(1);
  }
}

activateWebsiteSimulationForTests({});
const rec = getWebsiteSimRecords();

function newSession(room = `website-ailana-test-${Math.random().toString(36).slice(2, 8)}`) {
  const state = new WebsiteSessionState(room);
  const alerts = new WebsiteAlerts(state);
  const booking = new WebsiteBooking(state, alerts, websiteCrm);
  const callbacks = new WebsiteCallbacks(state, alerts, websiteCrm, booking);
  return { state, alerts, booking, callbacks };
}

async function main() {
  // ── Session state & compliance scrubbing ─────────────────────────────────
  console.log('\n── Session state ──\n');

  assert(scrubSensitive('my ssn is 123-45-6789 ok') === 'my ssn is [removed] ok', 'SSN-like number removed');
  assert(!/Main Street/i.test(scrubSensitive('the house at 123 Main Street is ours')), 'street address removed');
  assert(scrubSensitive('we have 40 branches') === 'we have 40 branches', 'ordinary numbers kept');

  {
    const { state } = newSession();
    state.mergeFacts({ name: 'Dana', institution: 'Lakeside CU' });
    const changed = state.mergeFacts({ institution: 'Lakeshore CU' });
    assert(state.facts.institution === 'Lakeshore CU' && changed.includes('institution'), 'self-correction overwrites earlier value');
    state.mergeFacts({ name: '' });
    assert(state.facts.name === 'Dana', 'empty value does not erase a known fact');
    assert(!state.isQualified, 'not qualified without type + interest');
    state.mergeFacts({ visitorType: 'credit_union' });
    assert(!state.isQualified, 'not qualified with type only');
    state.mergeFacts({ productInterest: 'mortgage_home_equity' });
    assert(state.isQualified, 'qualified with credit union + product interest');
    assert(state.queue === 'mortgage_heloc', 'queue chosen by code from interest');

    const other = newSession().state;
    other.mergeFacts({ visitorType: 'other', productInterest: 'pricing' });
    assert(!other.isQualified, 'non-credit-union visitor is not a qualified lead');
    other.classifiedType = 'cuso';
    other.facts.visitorType = null;
    assert(other.isQualified, 'classifier type used when visitor never stated it');
  }

  assert(queueForInterest(null, 'credit_union') === 'sales_cuso', 'credit union with no interest → sales queue');
  assert(queueForInterest(null, null) === 'general', 'unknown visitor → general queue');
  assert(calendarForQueue('general').calendarId === 'david@convergentai.tech', 'default calendar is David');
  assert(alertExtensions().join(',') === '1101', 'default alert extension is 1101');
  {
    const saved = { node: process.env.NODE_ENV, flag: process.env.WEBSITE_ALERTS_ENABLED };
    delete process.env.WEBSITE_ALERTS_ENABLED;
    process.env.NODE_ENV = 'development';
    assert(!teamSendsEnabled('WEBSITE_ALERTS_ENABLED'), 'team alerts off on dev machines by default');
    process.env.NODE_ENV = 'production';
    assert(teamSendsEnabled('WEBSITE_ALERTS_ENABLED'), 'team alerts on in production by default');
    process.env.WEBSITE_ALERTS_ENABLED = 'false';
    assert(!teamSendsEnabled('WEBSITE_ALERTS_ENABLED'), 'explicit false wins in production');
    process.env.NODE_ENV = 'development';
    process.env.WEBSITE_ALERTS_ENABLED = 'true';
    assert(teamSendsEnabled('WEBSITE_ALERTS_ENABLED'), 'explicit true turns alerts on locally');
    if (saved.node === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = saved.node;
    if (saved.flag === undefined) delete process.env.WEBSITE_ALERTS_ENABLED; else process.env.WEBSITE_ALERTS_ENABLED = saved.flag;
  }

  {
    const { state } = newSession();
    state.browser.returning = true;
    state.browser.pagesViewed = ['/', '/security', '/pilot'];
    const signals = state.highIntentSignals(true);
    assert(signals.length === 3, 'high intent: returning + 3 pages + demo request', signals);
    assert(newSession().state.highIntentSignals(false).length === 0, 'no signals for a first, short visit');

    state.mergeFacts({ name: 'Dana', email: 'dana@lakeside.org', productInterest: 'pricing' });
    state.addVisitorLine('What does pricing look like? my ssn is 123-45-6789');
    const team = buildSessionSummary(state);
    const visitor = buildSessionSummary(state, { forVisitor: true });
    assert(team.includes('dana@lakeside.org') && team.includes('Returning visitor'), 'team summary has contact + signals');
    assert(!visitor.includes('dana@lakeside.org') && !visitor.includes('Returning'), 'visitor summary leaves out contact + internals');
    assert(!team.includes('6789'), 'summary never carries an SSN');
  }

  // ── Alerts ──────────────────────────────────────────────────────────────
  console.log('\n── Alerts ──\n');
  {
    const { state, alerts } = newSession();
    const before = rec.alerts.length;
    assert(alerts.emit('new_visitor') === true, 'first new_visitor alert sent');
    assert(alerts.emit('new_visitor') === false, 'second new_visitor alert suppressed');
    alerts.emit('meeting_booked', 'Monday 10:00 AM');
    await alerts.flush();
    const sent = rec.alerts.slice(before);
    assert(sent.length === 2, 'one record per distinct event', sent);
    assert(sent[0]?.emailed === false && sent[1]?.emailed === true, 'only meeting/lead/callback alerts are emailed');
    assert(sent.every((a) => a.extensions.join(',') === '1101'), 'alerts go to extension 1101');

    state.mergeFacts({ name: 'Dana', institution: 'Lakeside CU', visitorType: 'credit_union', productInterest: 'insurance' });
    const text = alertText('qualified_lead', state);
    assert(text.includes('Insurance') && text.includes('Lakeside CU') && text.includes('credit union'), 'qualified-lead alert text', text);
  }

  // ── recordVisitorFacts → qualified lead + lead store ─────────────────────
  console.log('\n── Facts tool ──\n');
  {
    const { state, alerts } = newSession();
    const leadsBefore = rec.leads.length;
    let r = applyVisitorFacts({ state, alerts, crm: websiteCrm }, { visitorType: 'credit_union' });
    assert(!alerts.hasSent('qualified_lead'), 'no qualified alert from type alone');
    r = applyVisitorFacts({ state, alerts, crm: websiteCrm }, { productInterest: 'branchportal', email: 'dana@' });
    assert(alerts.hasSent('qualified_lead'), 'qualified alert once type + interest known');
    assert(r.problems.length === 1 && state.facts.email === null, 'incomplete email rejected, not stored', r);
    assert(rec.leads.length === leadsBefore, 'no lead record without contact details');
    r = applyVisitorFacts({ state, alerts, crm: websiteCrm }, { phone: '423 555 0142' });
    await new Promise((res) => setTimeout(res, 0));
    assert(state.facts.phone === '+14235550142', 'phone normalized', state.facts.phone);
    assert(rec.leads.length === leadsBefore + 1 && state.outcome === 'lead_captured', 'lead stored once contact known');
    r = applyVisitorFacts({ state, alerts, crm: websiteCrm }, { phone: '555 01' });
    assert(r.problems.length === 1 && state.facts.phone === '+14235550142', 'partial phone ignored, earlier phone kept');
  }
  {
    // Spoken emails that keep failing: after two tries she stops asking and offers another way.
    const { state, alerts } = newSession();
    let r = applyVisitorFacts({ state, alerts, crm: websiteCrm }, { email: 'dana at lakeside' });
    assert(!/Do not ask for it again/.test(r.problems.join(' ')), 'first bad email: asks again', r);
    r = applyVisitorFacts({ state, alerts, crm: websiteCrm }, { email: 'dana lakeside dot org' });
    assert(/Do not ask for it again/.test(r.problems.join(' ')) && /scheduleCallback/.test(r.problems.join(' ')), 'second bad email: stops asking, offers a callback', r);
    r = applyVisitorFacts({ state, alerts, crm: websiteCrm }, { email: 'dana@lakeside.org' });
    assert(state.facts.email === 'dana@lakeside.org' && r.problems.length === 0, 'a later valid email is still taken', r);
  }

  // ── Meetings ────────────────────────────────────────────────────────────
  console.log('\n── Meetings ──\n');
  {
    const base = Date.UTC(2027, 0, 4, 14, 0);
    const slots = [0, 30, 60, 180, 200, 400, 1440].map((m) => ({ start: new Date(base + m * 60_000).toISOString() }));
    const picked = spreadTimes(slots);
    assert(picked.length === 3, 'three times offered');
    const gaps = picked.slice(1).map((p, i) => new Date(p.start).getTime() - new Date(picked[i]!.start).getTime());
    assert(gaps.every((g) => g >= 3 * 3600_000), 'offered times at least 3 hours apart', gaps);
  }
  {
    const { state, booking } = newSession();
    state.browser.timeZone = 'America/Chicago';
    let r = await booking.book({ timeNumber: 1, name: 'Dana', visitorConfirmed: true });
    assert(!r.ok && (r.missing as string[]).includes('time'), 'cannot book before times are offered');

    const lookupsBefore = rec.slotLookups;
    r = await booking.findTimes({ purpose: 'meeting' });
    assert(r.ok && (r.times as unknown[]).length >= 2 && rec.slotLookups === lookupsBefore + 1, 'meeting times found (simulated)', r);
    assert(r.durationMinutes === 30, 'meetings default to 30 minutes');
    assert(booking.offered.every((t) => /C[SD]T/.test(t.display)), 'times said in the visitor time zone', booking.offered[0]?.display);
    assert(!JSON.stringify(r).includes('sim-'), 'booking tokens never shown to the LLM');

    r = await booking.book({ timeNumber: 1, name: 'Dana' });
    assert(!r.ok && (r.missing as string[]).join() === 'email', 'email still required', r);
    r = await booking.book({ timeNumber: 1, email: 'dana@lakeside.org' });
    assert(!r.ok && r.reason === 'needs_confirmation', 'books only after the visitor confirms');
    assert(!String(r.instruction).includes('dana@lakeside.org'), 'confirmation never reads the email aloud');

    const bookingsBefore = rec.bookings.length;
    const emailsBefore = rec.emails.length;
    r = await booking.book({ timeNumber: 2, visitorConfirmed: true });
    assert(!r.ok && r.reason === 'needs_confirmation' && rec.bookings.length === bookingsBefore, 'switching to another time asks again');
    r = await booking.book({ timeNumber: 2, visitorConfirmed: true });
    assert(r.ok && rec.bookings.length === bookingsBefore + 1, 'meeting booked (simulated)', r);
    assert(state.outcome === 'meeting_booked' && state.meeting?.durationMinutes === 30, 'session outcome recorded');
    assert(rec.emails.slice(emailsBefore).some((e) => e.kind === 'meeting_confirmation'), 'visitor confirmation email sent');
    assert(state.facts.email === 'dana@lakeside.org', 'email kept for later steps');
  }
  {
    const { booking } = newSession();
    const quick = await booking.findTimes({ purpose: 'meeting', durationMinutes: 15 });
    assert(quick.durationMinutes === 15, '15-minute option for a quick question');
    const cb = await booking.findTimes({ purpose: 'callback', durationMinutes: 30 });
    assert(cb.durationMinutes === 15, 'callback slots are always 15 minutes');
    const later = await booking.findTimes({ purpose: 'meeting' });
    assert(later.durationMinutes === 15, 'quick-meeting length kept when a later lookup leaves it out', later);
    const longer = await booking.findTimes({ purpose: 'meeting', durationMinutes: 30 });
    assert(longer.durationMinutes === 30, 'visitor can still change it back to 30', longer);

    // A named day only gets times on that day (simulated calendar behaves like the real lookup)
    const probe = await booking.findTimes({ purpose: 'meeting' });
    const firstDay = new Date(booking.offered[0]!.start).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const sameDay = await booking.findTimes({ purpose: 'meeting', preferredDate: firstDay });
    const days = new Set(booking.offered.map((t) => new Date(t.start).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })));
    assert(probe.ok && sameDay.ok && days.size === 1 && days.has(firstDay), 'preferred day → only times that day', [...days]);
    const sunday = await booking.findTimes({ purpose: 'meeting', preferredDate: '2027-01-03' });
    assert(!sunday.ok && sunday.reason === 'no_times_that_day', 'no times that day → ask for another day');
  }
  {
    activateWebsiteSimulationForTests({ calendar_has_slots: false });
    const { booking } = newSession();
    const r = await booking.findTimes({ purpose: 'meeting' });
    assert(!r.ok && r.reason === 'no_times' && /call you back/i.test(String(r.instruction)) && /Do not offer or invent any time/.test(String(r.instruction)), 'no open times → offer a callback, never invent a time');

    activateWebsiteSimulationForTests({ booking_fails: true });
    const s = newSession();
    s.state.mergeFacts({ name: 'Dana', email: 'dana@lakeside.org' });
    const first = await s.booking.findTimes({ purpose: 'meeting' });
    const takenWhen = (first.times as Array<{ number: number; when: string }>)[1]!.when;
    const asked = await s.booking.book({ timeNumber: 2, visitorConfirmed: true });
    assert(!asked.ok && asked.reason === 'needs_confirmation', 'confirmed=true without a read-back still asks first');
    const taken = await s.booking.book({ timeNumber: 2, visitorConfirmed: true });
    assert(!taken.ok && taken.reason === 'time_taken' && s.booking.offered.length === 0, 'taken time → new times offered, never "booked"');
    assert(s.state.meeting === null && s.state.outcome !== 'meeting_booked', 'nothing recorded as booked when it failed');
    const again = await s.booking.findTimes({ purpose: 'meeting' });
    assert(again.ok && !(again.times as Array<{ when: string }>).some((t) => t.when === takenWhen), 'a taken time is never offered again');
    assert(/Do not guess why/.test(String(taken.instruction)), 'taken-time reply gives no reason');
    activateWebsiteSimulationForTests({});
  }

  // ── Callbacks ───────────────────────────────────────────────────────────
  console.log('\n── Callbacks ──\n');
  assert(normalizeUsPhone('(423) 555-0142') === '+14235550142', 'formatted US number');
  assert(normalizeUsPhone('1 423 555 0142') === '+14235550142', 'leading 1 accepted');
  assert(normalizeUsPhone('555 0142') === null, 'too short rejected');
  assert(normalizeUsPhone('123 555 0142') === null, 'invalid area code rejected');
  assert(displayPhone('+14235550142') === '(423) 555-0142', 'display format');
  {
    const { state, callbacks } = newSession();
    let r = await callbacks.schedule({ name: 'Sam' });
    assert(!r.ok && (r.missing as string[]).includes('phone number') && (r.missing as string[]).includes('a good time to call'), 'asks for phone + time', r);
    r = await callbacks.schedule({ phone: '423 55' });
    assert(!r.ok && (r.missing as string[]).includes('a complete 10-digit phone number'), 'partial phone → ask for full number');
    r = await callbacks.schedule({ phone: '423-555-0142', timeWindow: 'tomorrow afternoon' });
    assert(!r.ok && r.reason === 'needs_confirmation' && !String(r.instruction).includes('0142'), 'confirms without reading the number');

    const before = { cb: rec.callbacks.length, alerts: rec.alerts.length, emails: rec.emails.length };
    r = await callbacks.schedule({ timeWindow: 'tomorrow afternoon', visitorConfirmed: true });
    await new Promise((res) => setTimeout(res, 0));
    assert(r.ok && state.outcome === 'callback_requested', 'callback arranged');
    assert(rec.callbacks.length === before.cb + 1 && rec.callbacks.at(-1)?.hasCalendarHold === false, 'stated window → no calendar hold');
    assert(rec.alerts.slice(before.alerts).some((a) => a.event === 'callback_requested' && a.emailed), 'team alerted (SIP + email)');
    assert(rec.emails.length === before.emails, 'no visitor email when no email given');
  }
  {
    const { state, booking, callbacks } = newSession();
    state.mergeFacts({ name: 'Sam', email: 'sam@cuso.org' });
    await booking.findTimes({ purpose: 'callback' });
    const emailsBefore = rec.emails.length;
    const first = await callbacks.schedule({ phone: '4235550142', timeNumber: 1, visitorConfirmed: true });
    assert(!first.ok && first.reason === 'needs_confirmation', 'callback read back before scheduling, even if marked confirmed');
    const r = await callbacks.schedule({ timeNumber: 1, visitorConfirmed: true });
    assert(r.ok && rec.callbacks.at(-1)?.hasCalendarHold === true, 'chosen offered time → calendar hold');
    assert(rec.emails.slice(emailsBefore).some((e) => e.kind === 'callback_confirmation'), 'visitor callback confirmation emailed');
  }

  // ── Recap email ─────────────────────────────────────────────────────────
  console.log('\n── Recap email ──\n');
  {
    const { state } = newSession();
    state.mergeFacts({ name: 'Dana', email: 'dana@lakeside.org' });
    state.resourcesDiscussed.push({ id: 'wp', title: 'Security whitepaper', available: true }, { id: 'cs', title: 'Case study', available: false });
    assert((await sendRecapIfConsented(state)) === false, 'no recap without consent');
    state.mergeFacts({ emailConsent: true });
    assert((await sendRecapIfConsented(state)) === true, 'recap sent with consent + email');
    assert((await sendRecapIfConsented(state)) === false, 'recap sent at most once');
    const text = buildRecapText(state);
    assert(text.includes('Case study (Coming soon)') && !text.includes('Security whitepaper (Coming soon)'), 'unpublished resources marked Coming soon');
    assert(!text.includes('dana@lakeside.org'), 'recap body has no contact details');
    state.resourcesDiscussed.push({ id: 'CTN-02', title: 'Platform Overview', available: true });
    assert(buildRecapText(state).includes('- Platform Overview: https://convergentai.tech/resources/general/platform-overview.pdf'), 'published resource gets its link');
    assert(/does not directly offer financial services, rates, approvals/.test(text), 'recap carries the no-rates/no-approval disclaimer');

    const noEmail = newSession().state;
    noEmail.mergeFacts({ emailConsent: true });
    assert((await sendRecapIfConsented(noEmail)) === false, 'no recap without a valid email');
  }

  // ── Lead store & digest ─────────────────────────────────────────────────
  console.log('\n── Lead store & digest ──\n');
  {
    const { state } = newSession();
    assert((await websiteCrm.createOrUpdateLead(state)) === null, 'no lead without contact details');
    state.mergeFacts({ email: 'a@b.co' });
    const id1 = await websiteCrm.createOrUpdateLead(state);
    const id2 = await websiteCrm.createOrUpdateLead(state);
    assert(!!id1 && id1 === id2, 'same lead updated within a session');
    const sessionsBefore = rec.sessions.length;
    await websiteCrm.recordSession(state);
    assert(rec.sessions.length === sessionsBefore + 1, 'session recorded (simulated)');
    assert((await websiteCrm.claimLeadsForDigest()).length === 0, 'digest claims nothing under simulation');

    const leads: LeadRecord[] = [
      { id: '1', name: 'Dana', email: 'dana@lakeside.org', phone: null, institution: 'Lakeside CU', role: null, visitorType: 'credit_union', productInterest: 'pricing', summary: null, consentGiven: true, meetingAt: new Date('2027-01-04T15:00:00Z'), callbackWindow: null, createdAt: new Date() },
      { id: '2', name: null, email: null, phone: '+14235550142', institution: null, role: null, visitorType: null, productInterest: null, summary: null, consentGiven: false, meetingAt: null, callbackWindow: 'tomorrow', createdAt: new Date() },
    ];
    const digest = buildDigestText(leads);
    assert(digest.startsWith('2 new website leads'), 'digest header counts leads');
    assert(digest.includes('Lakeside CU') && digest.includes('Callback: tomorrow') && digest.includes('Name not given'), 'digest lists each lead');
    assert(!/\n\n\n/.test(digest), 'digest has no blank-line runs');
  }

  // ── Browser context ─────────────────────────────────────────────────────
  console.log('\n── Browser context ──\n');
  {
    const ctx = sanitizeBrowserContext({
      returning: true,
      pagesViewed: ['/', '/security', 'https://evil.example/x', '/pilot?x=1', '/about-us'],
      currentPage: '/security',
      timeZone: 'America/Chicago',
      resumed: true,
      email: 'leak@x.com',
    });
    assert(ctx.returning && ctx.resumed && ctx.timeZone === 'America/Chicago', 'known fields kept');
    assert(ctx.pagesViewed.join(',') === '/,/security,/about-us', 'only plain site paths kept', ctx.pagesViewed);
    assert(!('email' in ctx), 'unknown fields dropped');
    assert(sanitizeBrowserContext({ timeZone: 'Mars/Olympus' }).timeZone === null, 'invalid time zone dropped');
    assert(sanitizeBrowserContext('not json').returning === false, 'bad JSON → safe defaults');
    assert(sanitizeBrowserContext(JSON.stringify({ returning: 'yes' })).returning === false, 'only boolean true counts');
    assert(sanitizeBrowserContext(null).pagesViewed.length === 0, 'null → safe defaults');
    const meta = JSON.parse(websiteTokenMetadata({ returning: true, pagesViewed: ['/'] }));
    assert(meta.mode === 'website-ailana' && meta.returning === true, 'token metadata carries mode + context');
    const visit = sanitizeBrowserContext({ announced: true, engagedBefore: true });
    assert(visit.announced && visit.engagedBefore, 'once-per-visit flags kept (no repeat "new visitor" / "conversation" alerts)');
    const noVisit = sanitizeBrowserContext({ announced: 'true', engagedBefore: 1 });
    assert(!noVisit.announced && !noVisit.engagedBefore, 'once-per-visit flags: only boolean true counts');
  }

  // ── Resources panel email (David's review, 28 Dec 2026) ─────────────────
  console.log('\n── Resources panel email ──\n');
  {
    assert(publishedResources(['CTN-01', 'CTN-01', 'NOPE', 42, 'CTN-02']).map((r) => r.id).join(',') === 'CTN-01,CTN-02', 'published, known ids only, no repeats');
    assert(publishedResources('CTN-01').length === 0, 'ids must be a list');
    const placeholder = ['CTN-C01', 'CTN-U01', 'CTN-M01', 'CTN-W02'];
    const { state } = newSession();
    assert((await emailResources(state, placeholder)).status === 'none', 'unpublished resources are never emailed');
    const before = rec.emails.length;
    let r = await emailResources(state, ['CTN-01']);
    assert(r.status === 'needs_email' && r.ids.join(',') === 'CTN-01' && rec.emails.length === before, 'no email on file → asks for it, sends nothing');
    r = await emailResources(state, ['CTN-01'], 'not-an-email');
    assert(r.status === 'needs_email' && !state.facts.email && rec.emails.length === before, 'invalid typed email → asks again, nothing stored or sent');
    r = await emailResources(state, ['CTN-01', 'CTN-06'], ' dana@lakeside.org ');
    const sent = rec.emails.slice(before);
    assert(r.status === 'sent' && state.facts.email === 'dana@lakeside.org', 'typed email stored (trimmed) and used');
    assert(sent.length === 1 && sent[0]!.kind === 'resources' && sent[0]!.to === '***@lakeside.org', 'one resources email sent (address masked in records)', sent);
    assert(state.resourcesDiscussed.filter((d) => d.id === 'CTN-01' || d.id === 'CTN-06').length === 2, 'emailed items recorded for the team summary');
    r = await emailResources(state, ['CTN-01']);
    assert(r.status === 'sent' && state.resourcesDiscussed.filter((d) => d.id === 'CTN-01').length === 1, 'email on file reused; no duplicate summary entry');
    assert(!state.facts.emailConsent, 'asking for documents is not consent to the conversation summary email');
  }

  // ── Turn notes: ask only for what is missing ────────────────────────────
  console.log('\n── Turn notes ──\n');
  {
    const { state } = newSession();
    assert(missingFactLabels(state).length === 4 && contactNote(state) === '', 'new visitor: all routing facts missing, no contact note');
    state.mergeFacts({ email: 'dana@lakeside.org' });
    const note = contactNote(state);
    assert(/Never ask for it again/.test(note) && note.includes('Shall I send a summary of our conversation to the email you gave?'), 'email on file → never ask again; offer the summary with the exact question (David: asked twice)');
    assert(!note.includes('dana@lakeside.org'), 'note never repeats the address');
    state.mergeFacts({ emailConsent: true });
    assert(/agreed to the summary email/.test(contactNote(state)) && !/Shall I send/.test(contactNote(state)), 'consent given → no second offer');
    state.mergeFacts({ name: 'Dana', institution: 'Lakeside CU', visitorType: 'credit_union', productInterest: 'pricing' });
    assert(missingFactLabels(state).length === 0, 'all facts given → nothing to ask');
  }

  // ── Meeting details question (Sohail, 31 Dec: meetings arrived with no institution or interest) ──
  console.log('\n── Meeting details question ──\n');
  {
    const { state, booking } = newSession();
    assert(meetingDetailsQuestion(state) === "And which credit union or CUSO are you with, and is there anything specific you'd like David to cover?", 'both missing → one combined question');
    const r1 = await booking.findTimes({ purpose: 'meeting' });
    assert(r1.ok && String(r1.instruction).includes('which credit union or CUSO') && /book anyway/.test(String(r1.instruction)), 'meeting times: ask it with name and email; skipping never blocks', r1.instruction);
    const r2 = await booking.book({ timeNumber: 1 });
    assert(!r2.ok && !String(r2.instruction).includes('which credit union'), 'asked once only — not repeated when name/email are still missing');
    const r3 = await booking.book({ timeNumber: 1, name: 'Dana', email: 'dana@lakeside.org' });
    assert(r3.reason === 'needs_confirmation', 'visitor skipped the question → booking goes ahead to the confirmation');
    state.mergeFacts({ institution: 'Lakeside CU' });
    assert(meetingDetailsQuestion(state) === "Is there anything specific you'd like David to cover?", 'institution known → only the topic part');
    state.mergeFacts({ productInterest: 'pricing' });
    assert(meetingDetailsQuestion(state) === null, 'everything known → no extra question');
    const { booking: b2 } = newSession();
    const missingFirst = await b2.book({ timeNumber: 1 });
    assert(String(missingFirst.instruction).includes('which credit union or CUSO'), 'asked when name/email are requested before times were looked up');
    const { state: s3, booking: b3 } = newSession();
    s3.mergeFacts({ institution: 'Lakeside CU', productInterest: 'pricing' });
    const known = await b3.findTimes({ purpose: 'meeting' });
    assert(!String(known.instruction).includes('ask once'), 'nothing missing → no extra question in the tool reply');
    const cb = await newSession().booking.findTimes({ purpose: 'callback' });
    assert(!String(cb.instruction).includes('ask once'), 'callbacks unchanged');
  }

  // ── Email ───────────────────────────────────────────────────────────────
  console.log('\n── Email ──\n');
  assert(isValidEmail('dana@lakeside.org') && !isValidEmail('dana@') && !isValidEmail('dana at lakeside dot org'), 'email validation');
  {
    const raw = Buffer.from(
      buildRawEmail({ address: 'ailana@convergentai.tech', name: 'Ailana — ConvergentAI' }, { kind: 'recap', to: 'a@b.co', subject: 'Hello', text: 'a\nb' }),
      'base64url',
    ).toString('utf8');
    assert(raw.includes('From: =?UTF-8?B?') && raw.includes('<ailana@convergentai.tech>'), 'display name encoded, sender mailbox set');
    assert(raw.includes('\r\n\r\na\r\nb'), 'body uses CRLF line endings');
  }
  {
    activateWebsiteSimulationForTests({ email_fails: true });
    const { state } = newSession();
    state.mergeFacts({ email: 'dana@lakeside.org', emailConsent: true });
    assert((await sendRecapIfConsented(state)) === false, 'failed email reported, never thrown');
    activateWebsiteSimulationForTests({});
  }

  // ── SSN safety net + resource availability line ─────────────────────────
  console.log('\n── SSN + resources ──\n');
  assert(containsSsn('My SSN is 123-45-6789') && containsSsn('123 45 6789') && containsSsn('123456789'), 'SSN detected in common formats');
  assert(!containsSsn('call me at 423-555-0147') && !containsSsn('4235550147') && !containsSsn('we have 150,000 members'), 'phone numbers and counts are not SSNs');
  assert(containsSsn('a 123-45-6789') && containsSsn('b 123-45-6789'), 'detection has no leftover regex state between calls');
  {
    const line = resourceAvailabilityText();
    assert(/published.*Platform Overview/.test(line) && /Never say you have, or offer/.test(line) && /not later/.test(line), 'published resources named; unpublished ones never offered or promised for later', line);
  }

  // ── Simulation final-state check + pinned clock ─────────────────────────
  console.log('\n── Simulation final state ──\n');
  {
    const empty = (): WebsiteSimRecords => ({ bookings: [], callbacks: [], emails: [], alerts: [], leads: [], sessions: [], transfers: [], slotLookups: 0 } as unknown as WebsiteSimRecords);
    const r = empty();
    assert(checkWebsiteFinalState(undefined, r, null).length === 0, 'no expected_state and nothing done → pass');
    r.bookings.push({ at: '', start: '2027-01-13T19:00:00Z', durationMinutes: 30, topic: 'demo' }, { at: '', start: '2027-01-13T19:00:00Z', durationMinutes: 30, topic: 'demo' });
    assert(checkWebsiteFinalState(undefined, r, null).some((m) => m.includes('duplicate meetings')), 'duplicate booking always fails');
    const one = empty();
    one.bookings.push({ at: '', start: '2027-01-13T19:00:00Z', durationMinutes: 15, topic: 'q' });
    one.alerts.push({ at: '', event: 'meeting_booked', extensions: [], emailed: false });
    assert(checkWebsiteFinalState({ meetings: 1, meeting_minutes: 15, alerts_include: ['meeting_booked'] }, one, null).length === 0, 'matching meeting + alert → pass');
    const misses = checkWebsiteFinalState({ meetings: 1, meeting_minutes: 30, transfers: 1, alerts_exclude: ['meeting_booked'] }, one, null);
    assert(misses.length === 3, 'wrong length, missing transfer and unwanted alert all reported', misses);
    const { state } = newSession();
    state.mergeFacts({ visitorType: 'cuso', emailConsent: true });
    assert(checkWebsiteFinalState({ visitor_type: 'cuso', email_consent: true }, empty(), state).length === 0, 'facts checked from session state');
    assert(checkWebsiteFinalState({ visitor_type: 'credit_union' }, empty(), state).length === 1, 'wrong visitor type reported');
    assert(checkWebsiteFinalState({ email_consent: true }, empty(), null).length === 1, 'fact check without a session fails rather than passing silently');
    activateWebsiteSimulationForTests({ sim_today: '2027-01-11' });
    assert(simNow().toISOString().startsWith('2027-01-11'), 'sim_today pins the clock');
    activateWebsiteSimulationForTests({ sim_today: 'next monday' });
    assert(Math.abs(simNow().getTime() - Date.now()) < 5000, 'bad sim_today is ignored');
    activateWebsiteSimulationForTests({});
  }

  console.log(`\n✨ ${passed}/${total} Website Ailana meetings/callbacks/alerts/leads tests passed.\n`);
}

main().catch((err) => {
  console.error('❌ Test crashed:', err);
  process.exit(1);
});
