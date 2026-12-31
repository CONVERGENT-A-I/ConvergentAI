// Website Ailana — live transfer to the team (plan Phase 4). The phone side is a fake dialer and
// the session side fake hooks, so nothing is dialled, alerted or stored.

process.env.WEBSITE_ALERTS_ENABLED = 'false';
process.env.WEBSITE_TRANSFER_QUEUES_JSON = '{"default":"7050"}';
process.env.WEBSITE_TRANSFER_ANSWER_TIMEOUT_S = '30';

const { WebsiteSessionState, buildSessionSummary } = await import('../website-ailana/session-state.js');
const { WebsiteAlerts } = await import('../website-ailana/alerts.js');
const { WebsiteTransfer, TRANSFER_LINES, websiteSipIdentity, isWebsiteSipIdentity } = await import('../website-ailana/transfer.js');
const { transferQueueFor, transferAnswerTimeoutSeconds } = await import('../website-ailana/config.js');
const { activateWebsiteSimulationForTests, getWebsiteSimRecords } = await import('../website-ailana/sim-mocks.js');
type Crm = import('../website-ailana/crm.js').WebsiteCrm;
type Dialer = import('../website-ailana/transfer.js').TransferDialer;

console.log('🧪 Website Ailana — Live Transfer Tests\n');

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

const fakeCrm: Crm = {
  createOrUpdateLead: async () => null,
  getLead: async () => null,
  recordSession: async () => {},
  claimLeadsForDigest: async () => [],
};

function setup(opts: { available?: boolean; mic?: boolean; person?: boolean; dialFails?: boolean } = {}) {
  const log: string[] = [];
  const said: string[] = [];
  const card: string[] = [];
  const calls = { dials: 0, hangUps: 0, waitedFor: 0 };
  const state = new WebsiteSessionState('website-ailana-transfer-test');
  state.mergeFacts({ name: 'Dana', institution: 'Lakeside CU', visitorType: 'credit_union', productInterest: 'pricing' });
  const alerts = new WebsiteAlerts(state);
  const dialer: Dialer = {
    isAvailable: async () => opts.available ?? true,
    dial: async (room) => {
      calls.dials++;
      if (opts.dialFails) throw new Error('SIP 486 busy');
      return websiteSipIdentity(room);
    },
    waitForPerson: async (_q, timeout) => {
      calls.waitedFor = timeout;
      return opts.person ?? true;
    },
    hangUp: async () => {
      calls.hangUps++;
    },
  };
  const transfer = new WebsiteTransfer(
    state,
    alerts,
    fakeCrm,
    {
      visitorMicOn: () => opts.mic ?? true,
      waitForAilanaQuiet: async () => {
        await new Promise((r) => setTimeout(r, 0)); // like the real hook: resolves after her line has played
        log.push('quiet');
      },
      setAilanaListening: (on) => log.push(on ? 'listen-on' : 'listen-off'),
      say: (text) => said.push(text),
      notifyCard: (s) => card.push(s),
    },
    dialer,
  );
  return { state, alerts, transfer, log, said, card, calls };
}

// ── Config ────────────────────────────────────────────────────────────────
console.log('\n── Config ──\n');
assert(transferQueueFor('mortgage_heloc') === '7050', 'every queue goes to the default (Sales Queue) number');
process.env.WEBSITE_TRANSFER_QUEUES_JSON = '{"default":"not-a-number"}';
assert(transferQueueFor('general') === null, 'invalid queue number → no transfer');
process.env.WEBSITE_TRANSFER_QUEUES_JSON = '';
assert(transferQueueFor('general') === '9400', 'not configured → MLO SALE QUEUE 9400 (David, 27 Dec)');
process.env.WEBSITE_TRANSFER_QUEUES_JSON = '{"default":"off"}';
assert(transferQueueFor('general') === null, 'can be switched off');
process.env.WEBSITE_TRANSFER_QUEUES_JSON = '{"default":"7050"}';
assert(transferAnswerTimeoutSeconds() === 30, 'answer timeout is 30 s');
assert(isWebsiteSipIdentity(websiteSipIdentity('website-ailana-abc')) && !isWebsiteSipIdentity('lemonslice-1'), 'phone leg identity recognised');

// ── Real path with a fake dialer ──────────────────────────────────────────
console.log('\n── Transfer flow ──\n');
{
  process.env.WEBSITE_TRANSFER_QUEUES_JSON = '{"default":"off"}';
  const { transfer, calls } = setup();
  const r = await transfer.request({ visitorConfirmed: true });
  assert(!r.ok && r.reason === 'no_transfer_queue' && calls.dials === 0, 'no queue number → offer meeting/callback, nothing dialled');
  assert(String(r.instruction).includes(TRANSFER_LINES.notAvailable), 'uses the exact "schedule a call" line');
  process.env.WEBSITE_TRANSFER_QUEUES_JSON = '{"default":"7050"}';
}
{
  const { transfer, calls } = setup({ available: false });
  const r = await transfer.request({ visitorConfirmed: true });
  assert(!r.ok && r.reason === 'team_not_available' && calls.dials === 0, 'nobody free → no dial');
  assert(/never mention hours/i.test(String(r.instruction)) && /Do not say whether anyone is available/.test(String(r.instruction)) && !/unavailable\b/i.test(TRANSFER_LINES.notAvailable), 'never mentions hours or "unavailable"');
}
{
  const { transfer } = setup({ mic: false });
  const r = await transfer.request({ visitorConfirmed: true });
  assert(!r.ok && r.reason === 'needs_microphone', 'microphone off → ask them to turn it on');
}
{
  const { state, alerts, transfer, log, said, card, calls } = setup();
  let r = await transfer.request({ visitorConfirmed: true, topic: 'pricing' });
  assert(!r.ok && r.reason === 'needs_confirmation' && String(r.instruction).includes(TRANSFER_LINES.confirm), 'asks "Ready for me to connect you?" first');
  assert(calls.dials === 0 && !alerts.hasSent('transfer_requested'), 'nothing dialled or alerted before the yes');
  assert(transfer.takeConnectingLine() === null, 'no connecting line before the yes');
  r = await transfer.request({ visitorConfirmed: true, topic: 'pricing' });
  assert(r.ok && String(r.instruction).includes(TRANSFER_LINES.connecting), 'after yes: "Connecting you now"');
  assert(alerts.hasSent('transfer_requested'), 'urgent alert sent before dialling');
  assert(transfer.inCall && !transfer.silent, 'call in progress; not silent yet, so the connecting line can be spoken');
  assert(transfer.takeConnectingLine() === TRANSFER_LINES.connecting && transfer.takeConnectingLine() === null, 'her reply is the exact connecting line, given by code once, before the dial (David: it came late and reworded)');
  const again = await transfer.request({ visitorConfirmed: true });
  assert(!again.ok && again.reason === 'already_connecting', 'second request ignored while connecting');
  await transfer.callDone;
  assert(log.join(',') === 'quiet,listen-off', 'waits for her to finish, then stops listening', log);
  assert(calls.dials === 1 && calls.waitedFor === 30, 'dialled once, waited 30 s for a person');
  assert(transfer.phase === 'connected' && card.join(',') === 'dialing,connected', 'connected; card told', card);
  assert(state.outcome === 'transferred' && said.length === 0 && transfer.silent, 'silent while connected (replies blocked)');
  assert(buildSessionSummary(state).includes('Live call with the team: connected'), 'summary records the call');

  transfer.onSipParticipantLeft('someone-else');
  assert(transfer.phase === 'connected', 'other participants leaving do not end the call');
  transfer.onSipParticipantLeft(websiteSipIdentity(state.roomName));
  await new Promise((res) => setTimeout(res, 0));
  assert(transfer.phase === 'idle' && log.at(-1) === 'listen-on' && !transfer.silent, 'team hung up → Ailana listens and replies again');
  assert(said.join('|') === TRANSFER_LINES.afterCall && card.at(-1) === 'ended', 'says "Is there anything else I can help with?"', said);
}
{
  // Messages during the call: the latest is answered with the after-call line when the call ends
  const { state, transfer, said } = setup();
  await transfer.request({ visitorConfirmed: true });
  await transfer.request({ visitorConfirmed: true });
  await transfer.callDone;
  const earlier = transfer.replyAfterCall();
  const latest = transfer.replyAfterCall();
  transfer.onSipParticipantLeft(websiteSipIdentity(state.roomName));
  assert((await earlier) === null && (await latest) === TRANSFER_LINES.afterCall, 'message during the call answered once, after it ends');
  assert(said.length === 0, 'after-call line not said twice');
}
{
  const { state, transfer, said, calls, log } = setup({ person: false });
  await transfer.request({ visitorConfirmed: false });
  await transfer.request({ visitorConfirmed: true });
  await transfer.callDone;
  assert(calls.hangUps === 1, 'nobody picked up in 30 s → phone leg hung up');
  assert(said.join('|') === TRANSFER_LINES.noAnswer && transfer.phase === 'idle' && log.at(-1) === 'listen-on', 'Ailana returns with the fallback line');
  assert(state.outcome !== 'transferred' && buildSessionSummary(state).includes('nobody picked up'), 'summary says nobody picked up');
}
{
  const { transfer, said, calls } = setup({ dialFails: true });
  await transfer.request({ visitorConfirmed: true });
  await transfer.request({ visitorConfirmed: true });
  await transfer.callDone;
  assert(said.join('|') === TRANSFER_LINES.noAnswer && calls.hangUps === 0 && transfer.phase === 'idle', 'dial failure → same fallback, never stuck silent');
}
{
  const { transfer, calls } = setup();
  await transfer.request({ visitorConfirmed: true });
  await transfer.request({ visitorConfirmed: true });
  await transfer.callDone;
  await transfer.shutdown();
  assert(calls.hangUps === 1, 'visitor leaves mid-call → phone leg dropped');
}

// ── Simulation path ───────────────────────────────────────────────────────
console.log('\n── Simulation ──\n');
{
  activateWebsiteSimulationForTests({ david_available: true, transfer_answers: true, sim_call_seconds: 1 });
  const recs = getWebsiteSimRecords();
  const { transfer, said, calls } = setup();
  await transfer.request({ visitorConfirmed: true });
  await transfer.request({ visitorConfirmed: true });
  const started = Date.now();
  await transfer.callDone;
  assert(Date.now() - started >= 900, 'simulated call lasts sim_call_seconds');
  assert(calls.dials === 0 && recs.transfers.at(-1)?.result === 'answered', 'simulated answer recorded, nothing dialled');
  assert(said.at(-1) === TRANSFER_LINES.afterCall, 'after the simulated call Ailana comes back');

  activateWebsiteSimulationForTests({ david_available: true, transfer_answers: false });
  const b = setup();
  await b.transfer.request({ visitorConfirmed: true });
  await b.transfer.request({ visitorConfirmed: true });
  await b.transfer.callDone;
  assert(recs.transfers.at(-1)?.result === 'no_answer' && b.said.at(-1) === TRANSFER_LINES.noAnswer, 'simulated no-answer → fallback line');

  activateWebsiteSimulationForTests({});
  const c = setup();
  const r = await c.transfer.request({ visitorConfirmed: true });
  assert(!r.ok && r.reason === 'team_not_available', 'simulation default: nobody free');
}

console.log(`\n✨ ${passed}/${total} Website Ailana live transfer tests passed.\n`);
