// Send fake live events to a staff user's open WarpMeUI tabs — test the transfer card,
// notifications and presence without FS PBX. The API process must be running with
// LIVEAGENT_INTEGRATION_ENABLED=true (it LISTENs and forwards over SSE).
//
//   npx tsx src/scripts/publish-test-event.ts --email sarah@lender.com transfer   ringing → appended → cleared
//   npx tsx src/scripts/publish-test-event.ts --email sarah@lender.com transfer --outcome timeout
//   npx tsx src/scripts/publish-test-event.ts --email sarah@lender.com notification
//   npx tsx src/scripts/publish-test-event.ts --email sarah@lender.com presence
//
// "transfer" only sends events (nothing is written to mlo_transfers); "notification" stores a real row.
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { arg, db, run } from './liveagent-cli.js';
import { publishLiveEvent } from '../liveagent/live-events.js';
import { notify } from '../liveagent/notifications.js';
import { getPresenceDTO } from '../liveagent/presence.js';
import { buildTransferCard } from '../liveagent/recap.js';
import { ringWindowMs } from '../liveagent/config.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

await run(async () => {
  const prisma = db();
  const email = arg('email')!.toLowerCase();
  const kind = process.argv.find((a) => ['transfer', 'notification', 'presence'].includes(a)) ?? 'transfer';
  const user = await prisma.staffUser.findUnique({ where: { email } });
  if (!user) throw new Error(`No staff user ${email}`);
  const tenantId: string = user.tenantId;
  const audience = [user.id];

  if (kind === 'notification') {
    await notify({ tenantId, staffUserIds: audience, type: 'SYSTEM_ALERT', title: 'Test notification', message: `Sent by publish-test-event at ${new Date().toISOString()}` });
    console.log('✔ notification.created sent');
    return;
  }
  if (kind === 'presence') {
    await publishLiveEvent({ type: 'presence.changed', tenantId, audience, data: await getPresenceDTO(user.id) });
    console.log('✔ presence.changed sent');
    return;
  }

  const outcome = (arg('outcome', false) ?? 'answered') as 'answered' | 'timeout' | 'error' | 'abandoned';
  const transferId = randomUUID();
  const card = buildTransferCard({
    transferId,
    profile: { borrower_name: 'Jordan', transaction_type: 'TT-PUR', target_price: 350_000, down_payment: 35_000, timeline: 'within 3 months', pre_stated_location: 'Chattanooga, TN', contact_mobile: '(423) 555-4821' } as any,
    zip: '37402', stateCode: 'TN', queueName: 'TN Loan Officers',
  });
  await publishLiveEvent({ type: 'transfer.ringing', tenantId, audience, data: { transferId, card, expiresAt: Date.now() + ringWindowMs() } });
  console.log(`✔ transfer.ringing ${transferId}`);
  await sleep(3_000);
  await publishLiveEvent({ type: 'transfer.appended', tenantId, audience, data: { transferId, text: 'Customer added: they would also like to ask about a co-borrower.' } });
  console.log('✔ transfer.appended');
  await sleep(4_000);
  await publishLiveEvent({
    type: 'transfer.cleared', tenantId, audience,
    data: { transferId, reason: outcome, answeredByStaffUserId: outcome === 'answered' ? user.id : null },
  });
  console.log(`✔ transfer.cleared (${outcome})`);
});
