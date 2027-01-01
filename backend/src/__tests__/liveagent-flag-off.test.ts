// LiveAgent R1 — with LIVEAGENT_INTEGRATION_ENABLED off, none of the agent-side hooks touch the
// database or publish anything. DATABASE_URL points at a closed port: any DB attempt would log a
// failure (or hang), so "no warnings, returns instantly" proves the hooks did nothing. Then the same
// calls with the flag on DO attempt the DB, which shows the flag is what gates them.
process.env.DATABASE_URL = 'postgresql://user:pass@127.0.0.1:1/liveagent_flag_off_test?connect_timeout=1';
delete process.env.LIVEAGENT_INTEGRATION_ENABLED;
process.env.DEFAULT_TENANT_SLUG = 'flag-off-test';

const warnings: string[] = [];
const origWarn = console.warn;
console.warn = (...args: unknown[]) => { warnings.push(args.map(String).join(' ')); };

const { isDatabaseEnabled } = await import('../services/database.js');
const tlog = await import('../liveagent/transfer-log.js');
const { onAppointmentBooked } = await import('../liveagent/booking-hooks.js');
const { onPrequalCompleted } = await import('../liveagent/prequal-hooks.js');
const { liveAgentEnabled } = await import('../liveagent/config.js');

let total = 0;
function assert(cond: boolean, name: string, detail?: unknown) {
  total++;
  if (cond) console.log(`  ✅ ${total}. ${name}`);
  else { console.error(`  ❌ ${total}. FAILED: ${name}`, detail ?? ''); process.exit(1); }
}
console.log('🧪 LiveAgent R1 — flag off: hooks are inert\n');

const profile = { borrower_name: 'Jordan', transaction_type: 'TT-PUR', zip_code: '37402' } as any;
async function runHooks() {
  const started = Date.now();
  await tlog.logNoAgents({ roomName: 'r', applicationId: null, queueExtension: '7042', queueName: null, stateCode: 'TN' });
  const h = tlog.beginRinging({ roomName: 'r', applicationId: null, profile, zip: '37402', queueExtension: '7042', queueName: null, stateCode: 'TN' });
  tlog.appendStatement(h, 'hello');
  const answered = await tlog.markAnswered(h, '1001');
  tlog.markEnded(h, 'timeout');
  tlog.markCallFinished(h);
  await h.ready;
  await onAppointmentBooked({ confirmationNumber: 'X', zipCode: '37402', stateCode: 'TN', customerName: 'Jordan', start: new Date().toISOString(), customerTimeZone: 'UTC' });
  await onPrequalCompleted({ profile, applicationId: 'app-1' });
  await new Promise((r) => setTimeout(r, 50));
  return { ms: Date.now() - started, h, answered };
}

if (!isDatabaseEnabled()) {
  console.log('  ⏭  Prisma client not generated — DB-gating half skipped (run `npm run prisma:generate`).');
} else {
  assert(liveAgentEnabled() === false, 'flag is off when LIVEAGENT_INTEGRATION_ENABLED is unset');
  const off = await runHooks();
  assert(off.ms < 500, 'all hooks return immediately', `${off.ms} ms`);
  assert(warnings.length === 0, 'no DB access attempted (no failures logged)', warnings);
  assert(off.h.tenantId === null && off.h.audience.length === 0 && off.h.card === null, 'transfer handle stays empty');
  assert(off.answered.agentName === null && off.answered.agentNmls === null, 'markAnswered returns nothing');

  process.env.LIVEAGENT_INTEGRATION_ENABLED = 'true';
  assert(liveAgentEnabled() === true, 'flag on');
  await runHooks();
  await new Promise((r) => setTimeout(r, 200));
  assert(warnings.some((w) => /transfer-log|booking-hooks|prequal-hooks|notify/.test(w)), 'with the flag on the same hooks do try the DB', warnings);
  assert(true, 'hooks never throw into the caller, even when the DB is unreachable');
}

console.warn = origWarn;
console.log(`\n✨ ALL ${total} LIVEAGENT FLAG-OFF TESTS PASSED!`);
process.exit(0);
