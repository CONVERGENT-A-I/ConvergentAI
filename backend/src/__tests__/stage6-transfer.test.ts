// Stage 6 Phase 1 — scripted transfer wait, answer detection, honest call-back booking,
// and the flag-gated compliance wording in the escalation prompt.
import 'dotenv/config';

import {
  Stage6SegmentTracker,
  WaitSegmentPlayer,
  buildRecapPhrase,
  buildWaitSequence,
  cityFromLocation,
  phoneLast4,
  recapProductFor,
  s1Text,
  s3Text,
  splitSentences,
  stateCodeFromLocation,
  stateNameFor,
  S6_TEXT,
} from '../stage6/wait-segments.js';
import { AgentAnswerTracker, isAgentOnCallState } from '../services/freeswitch-esl.js';
import { pbxConnectTimeoutMillis } from '../utils/pbx-db.js';
import { buildHandoffTools, ianaFromSpokenTimeZone, type BookOutcome, type CallbackRequest } from '../section0/handoff-tools.js';
import { buildStage5Instructions } from '../prompts/stage5-escalation.js';

console.log('🧪 Stage 6 — human transfer (Phase 1)\n');

let total = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, typeof detail === 'string' ? detail : JSON.stringify(detail ?? '')); process.exit(1); }
}

// ── Segment scripts ────────────────────────────────────────────────────────────────────────
assert(s1Text('Tennessee') === "Great, I'm connecting you with one of our licensed loan officers here in Tennessee. I'll stay right here with you while they pick up.", '6-S1 matches the draft wording with the state');
assert(!s1Text(null).includes('here in'), '6-S1 without a known state drops "here in {state}"');
assert(stateNameFor('tn') === 'Tennessee' && stateNameFor('ZZ') === null, 'state code → name, unknown → null');
assert(phoneLast4('(423) 555-0142') === '0142', 'last four digits of a full phone number');
assert(phoneLast4('555-0142') === null, 'no last four from an incomplete number');

const purchase = buildRecapPhrase({ product: 'purchase', city: 'Chattanooga', price: 350_000, downPayment: 35_000 });
assert(purchase === 'looking to buy a home in Chattanooga around $350,000 with about 10% down', 'purchase recap matches the draft example', purchase);
assert(buildRecapPhrase({ product: 'purchase' }) === 'looking to buy a home', 'purchase recap with no numbers');
assert(buildRecapPhrase({ product: 'purchase', price: 300_000, downPayment: 400_000 }) === 'looking to buy a home around $300,000', 'implausible down payment (more than price) is left out');
assert(buildRecapPhrase({ product: 'refinance' }) === 'looking to refinance your current home', 'refinance recap');
assert(buildRecapPhrase({ product: 'refinance', cashOut: true }) === 'looking at a cash-out refinance on your current home', 'cash-out refinance recap');
assert(buildRecapPhrase({ product: 'heloc' }) === 'looking at a home equity line of credit', 'HELOC recap');
assert(buildRecapPhrase({ product: null }) === null, 'unknown product → no recap');
assert(recapProductFor('TT-HEQ', null) === 'home_equity_loan' && recapProductFor(null, 'purchase') === 'purchase', 'product from transaction type / goal');
assert(cityFromLocation('Chattanooga, TN') === 'Chattanooga' && stateCodeFromLocation('Chattanooga, TN') === 'TN', 'city and state from "City, ST"');
assert(cityFromLocation('37402') === null, 'a ZIP is not a city');
const recapLines = [purchase!, buildRecapPhrase({ product: 'refinance' })!, buildRecapPhrase({ product: 'heloc' })!].join(' ');
assert(!/\b(rate|payment|credit score|apr)\b/i.test(recapLines), 'recap never mentions a rate, payment or credit score');
assert(s3Text(null) === "Everything we talked about goes straight to your loan officer, so you won't need to repeat yourself.", '6-S3 without a recap');

const seq = buildWaitSequence({ stateName: 'Tennessee', recapPhrase: purchase, phoneLast4: '0142' });
assert(seq.map((x) => x.id).join(',') === '6-S1,6-S3,6-S4', 'default order: 6-S1, 6-S3, 6-S4 (disconnect line off)');
const seqWithLine = buildWaitSequence({ stateName: null, recapPhrase: null, phoneLast4: '0142', includeDisconnectLine: true });
assert(seqWithLine.map((x) => x.id).join(',') === '6-S1,6-S2b,6-S3,6-S4', '6-S2b only when enabled and a number is on file');
assert(seqWithLine[1]!.text.endsWith('ending in 0 1 4 2.'), '6-S2b reads only the last four digits, spaced');
assert(!seq.some((x) => /\{|\}/.test(x.text)), 'no unfilled {placeholders}');
assert(splitSentences(S6_TEXT).length === 2, '6-S6 splits into its two sentences');

// ── No-repeat rule ─────────────────────────────────────────────────────────────────────────
const tracker = new Stage6SegmentTracker();
tracker.markUsed('6-S3');
assert(!tracker.canUse('6-S3'), 'a used segment is not played again');
tracker.markUsed('6-S1');
assert(tracker.canUse('6-S1'), '6-S1 may frame a later transfer (open question for David)');

// ── Player: stop() lets the current sentence finish and drops the rest ──────────────────────
type FakeSpeech = { text: string; resolve: () => void; waitForPlayout: () => Promise<void> };
function fakeSay(spoken: FakeSpeech[]) {
  return (text: string) => {
    let resolve!: () => void;
    const p = new Promise<void>((r) => { resolve = r; });
    const speech: FakeSpeech = { text, resolve, waitForPlayout: () => p };
    spoken.push(speech);
    return speech;
  };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

{
  const spoken: FakeSpeech[] = [];
  const ids: string[] = [];
  const player = new WaitSegmentPlayer(fakeSay(spoken), (id) => ids.push(id));
  player.start(buildWaitSequence({ stateName: 'Tennessee', recapPhrase: null }), new Stage6SegmentTracker());
  await tick();
  assert(spoken.length === 1 && spoken[0]!.text.startsWith('Great,'), 'one sentence at a time — the next waits for playout');
  spoken[0]!.resolve();
  await tick();
  assert(spoken.length === 2 && spoken[1]!.text.startsWith("I'll stay"), 'second sentence of 6-S1 follows');
  let stopped = false;
  const stopping = player.stop().then(() => { stopped = true; });
  await tick();
  assert(!stopped, 'stop() waits for the sentence being spoken');
  spoken[1]!.resolve();
  await stopping;
  await player.finished();
  assert(stopped && spoken.length === 2, 'after stop() no further sentence is queued');
  assert(ids.join(',') === '6-S1', 'only the segments actually started are logged');
}
{
  const spoken: FakeSpeech[] = [];
  const shared = new Stage6SegmentTracker();
  shared.markUsed('6-S3');
  const player = new WaitSegmentPlayer(fakeSay(spoken));
  player.start([{ id: '6-S3', text: 'Recap.' }, { id: '6-S4', text: 'What to expect.' }], shared);
  await tick();
  assert(spoken.length === 1 && spoken[0]!.text === 'What to expect.', 'segments already used this session are skipped');
  spoken[0]!.resolve();
  await player.finished();
}
{
  const player = new WaitSegmentPlayer(() => ({ waitForPlayout: () => new Promise<void>(() => {}) }), () => {}, 20);
  player.start([{ id: '6-S1', text: 'Hello.' }], new Stage6SegmentTracker());
  await tick();
  const t0 = Date.now();
  await player.stop();
  assert(Date.now() - t0 < 500, 'a speech that never reports playout cannot hold the transfer');
}

{
  // 6-S1 starts before the queue lookup; the rest is appended once the queue is known.
  const spoken: FakeSpeech[] = [];
  const ids: string[] = [];
  const tracker = new Stage6SegmentTracker();
  const player = new WaitSegmentPlayer(fakeSay(spoken), (id) => ids.push(id));
  player.start([{ id: '6-S1', text: s1Text(null) }], tracker);
  await tick();
  assert(spoken.length === 1 && spoken[0]!.text.startsWith("Great, I'm connecting you"), '6-S1 plays at once, before the queue is known');
  assert(!s1Text(null).includes('here in'), '…and names no state it does not know');
  player.append(buildWaitSequence({ stateName: 'Tennessee', recapPhrase: null }).filter((seg) => seg.id !== '6-S1'), tracker);
  await tick();
  assert(spoken.length === 1, 'appended segments wait for the current sentence');
  for (let i = 0; i < 6 && spoken.length < 4; i++) { spoken[spoken.length - 1]!.resolve(); await tick(); }
  assert(ids.join() === '6-S1,6-S3,6-S4', 'order: 6-S1, then the appended 6-S3 and 6-S4 — 6-S1 not repeated', ids);
  await player.stop();
  spoken.forEach((sp) => sp.resolve());
}
{
  const saved = { t: process.env.FSPBX_DB_CONNECT_TIMEOUT_MS, s6: process.env.STAGE_6_ENABLED };
  delete process.env.FSPBX_DB_CONNECT_TIMEOUT_MS;
  process.env.STAGE_6_ENABLED = 'true';
  assert(pbxConnectTimeoutMillis() === 5000, 'Stage 6 on → an unreachable PBX database fails after 5 s, not ~20 s');
  delete process.env.STAGE_6_ENABLED;
  assert(pbxConnectTimeoutMillis() === 5000, 'variable unset → Stage 6 is on by default');
  process.env.STAGE_6_ENABLED = 'false';
  assert(pbxConnectTimeoutMillis() === 0, 'flag off → pg default (no limit), demo build unchanged');
  process.env.FSPBX_DB_CONNECT_TIMEOUT_MS = '2500';
  assert(pbxConnectTimeoutMillis() === 2500, 'FSPBX_DB_CONNECT_TIMEOUT_MS overrides');
  if (saved.t === undefined) delete process.env.FSPBX_DB_CONNECT_TIMEOUT_MS; else process.env.FSPBX_DB_CONNECT_TIMEOUT_MS = saved.t;
  if (saved.s6 === undefined) delete process.env.STAGE_6_ENABLED; else process.env.STAGE_6_ENABLED = saved.s6;
}

// ── Answer detection: an officer already on another call is not "the answer" ────────────────
assert(isAgentOnCallState('In a queue call') && !isAgentOnCallState('Waiting'), 'on-call states');
{
  const answer = new AgentAnswerTracker();
  assert(!answer.observe('busy-lo', 'In a queue call'), 'officer on another call at the start is ignored');
  assert(!answer.observe('busy-lo', 'In a queue call'), '…and stays ignored while that call continues');
  assert(!answer.observe('free-lo', 'Waiting'), 'free officer waiting');
  assert(answer.observe('free-lo', 'In a queue call'), 'free officer who then goes on a call has answered');
  assert(!answer.observe('busy-lo', 'Waiting'), 'busy officer finishes the other call');
  assert(answer.observe('busy-lo', 'In a queue call'), '…and can still answer this transfer afterwards');
  const late = new AgentAnswerTracker();
  assert(!late.observe('busy-early', 'In a queue call', true), 'on a call in the first poll round → busy before this transfer (however slow round 1 was)');
  assert(!late.observe('busy-early', 'In a queue call', false), '…still ignored in later rounds while that call continues');
  assert(late.observe('late-seen', 'In a queue call', false), 'first successful check only in a later round, already on a call → answered (no hang-up of a live officer)');
}

// ── Section 0 call back: a booking is reported only when production says it exists ─────────
function callbackTools(book: (req: CallbackRequest) => Promise<void | BookOutcome>) {
  const results: string[] = [];
  const [, schedule] = buildHandoffTools({
    transfer: async () => {},
    book,
    reschedule: async () => {},
    onResult: (r) => results.push(r),
    canTransfer: () => false,
    canBook: () => true,
    now: () => new Date(2026, 11, 26),
  });
  const run = (args: { day: string; time: string; time_zone: string }) =>
    (schedule as any).execute(args, {} as any) as Promise<{ status: string; say: string }>;
  return { results, run };
}
{
  let calls = 0;
  const { results, run } = callbackTools(async () => {
    calls++;
    return { done: false, status: 'checking_calendar', say: 'Nothing is booked yet. Call findMeetingTimes now.' };
  });
  const r = await run({ day: 'tomorrow', time: '3:00 PM', time_zone: 'Central' });
  assert(r.status === 'checking_calendar' && r.say.startsWith('Nothing is booked yet'), 'handed to the calendar flow: not reported as booked', r);
  assert(results.length === 0, 'handoff state is not marked booked before the calendar booking succeeds');
  const again = await run({ day: 'tomorrow', time: '3:00 PM', time_zone: 'Central' });
  assert(again.status === 'checking_calendar' && calls === 2, 'not latched — the tool can run again (e.g. after the ZIP is given)');
}
{
  const { results, run } = callbackTools(async () => ({ done: true, status: 'request_noted', say: 'Do not say it is booked.' }));
  const r = await run({ day: 'Monday', time: '10:00 AM', time_zone: 'Eastern' });
  assert(r.status === 'request_noted' && results.join() === 'noted', 'calendar unavailable: request closed as noted — never as booked');
  const repeat = await run({ day: 'Monday', time: '10:00 AM', time_zone: 'Eastern' });
  assert(repeat.status === 'request_noted' && results.length === 1, 'calling again repeats the honest answer — no "already booked", no second result');
}
{
  const { results, run } = callbackTools(async () => undefined);
  const r = await run({ day: 'tomorrow', time: '3:00 PM', time_zone: 'Central' });
  assert(r.status === 'booked' && results.join() === 'booked', 'simulation path (no outcome) unchanged: booked once');
}
assert(ianaFromSpokenTimeZone('Central') === 'America/Chicago', '"Central" → America/Chicago');
assert(ianaFromSpokenTimeZone('pacific time') === 'America/Los_Angeles', '"pacific time" → America/Los_Angeles');
assert(ianaFromSpokenTimeZone('America/Denver') === 'America/Denver', 'IANA names pass through');
assert(ianaFromSpokenTimeZone('whenever') === null, 'unknown → null (the model asks)');

// ── Escalation prompt: compliant wording only with a flag on; demo build unchanged ──────────
const saved = { s0: process.env.SECTION_0_ENABLED, s6: process.env.STAGE_6_ENABLED };
process.env.SECTION_0_ENABLED = 'false';
process.env.STAGE_6_ENABLED = 'false';
const demo = buildStage5Instructions();
assert(demo.includes('you sound like a strong candidate'), 'flags off: demo build prompt byte-identical (parity test owns the exact check)');
process.env.STAGE_6_ENABLED = 'true';
const flagged = buildStage5Instructions();
assert(!/strong candidate/i.test(flagged), 'Stage 6 on: no wording that implies approval');
assert(!/pay stubs|W-2/i.test(flagged), 'Stage 6 on: Ailana does not list documents');
assert(flagged.includes('A pre-approval letter comes from our licensed team after a formal review. Let me connect you now.'), 'Stage 6 on: pre-approval gate otherwise unchanged');
if (saved.s0 === undefined) delete process.env.SECTION_0_ENABLED; else process.env.SECTION_0_ENABLED = saved.s0;
if (saved.s6 === undefined) delete process.env.STAGE_6_ENABLED; else process.env.STAGE_6_ENABLED = saved.s6;

console.log(`\n✨ ALL ${total} STAGE 6 TESTS PASSED!`);
process.exit(0);
