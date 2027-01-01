// Stage 6 transfer log + live card events (LA-206 – LA-213), called from performMloTransfer() in agent.ts.
// Rules: no-op unless LIVEAGENT_INTEGRATION_ENABLED and the DB are on (so simulations never touch it);
// never throw into the call path; never delay dialing (NF-5).
import { randomUUID } from 'node:crypto';
import type { BorrowerProfile } from '../prompts/layer3-context.js';
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { getQueueMembers } from '../services/freeswitch-esl.js';
import { safeErrorMessage } from '../utils/security.js';
import { liveAgentEnabled, ringWindowMs } from './config.js';
import { getDefaultTenantId } from './tenant.js';
import { publishLiveEvent } from './live-events.js';
import { buildTransferCard, type TransferCard } from './recap.js';
import { complianceFilter } from './compliance.js';
import { notify } from './notifications.js';

const on = () => liveAgentEnabled() && isDatabaseEnabled();

export interface TransferHandle {
  id: string;
  ready: Promise<void>; // resolves (never rejects) when the row + audience exist
  tenantId: string | null;
  audience: string[];
  card: TransferCard | null;
}

/** Resolve within `ms` or give `fallback`; the work keeps running in the background. */
export function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(fallback), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, () => { clearTimeout(t); resolve(fallback); });
  });
}

export async function logNoAgents(args: {
  roomName: string;
  applicationId: string | null;
  queueExtension: string;
  queueName: string | null;
  stateCode: string | null;
}): Promise<void> {
  if (!on()) return;
  try {
    const tenantId = await getDefaultTenantId();
    await prisma.mloTransfer.create({
      data: {
        ...(args.applicationId ? { applicationId: args.applicationId } : {}),
        tenantId,
        roomName: args.roomName,
        summary: '',
        queueExtension: args.queueExtension,
        queueName: args.queueName,
        stateCode: args.stateCode,
        outcome: 'no_agents',
        endedAt: new Date(),
      },
    });
  } catch (e) {
    console.warn('[transfer-log]: no_agents write failed:', safeErrorMessage(e));
  }
}

/** Call right after transferRoomToMloQueue() resolves (the queue has answered and is ringing agents). */
export function beginRinging(args: {
  roomName: string;
  applicationId: string | null;
  profile: BorrowerProfile;
  zip: string;
  queueExtension: string;
  queueName: string | null;
  stateCode: string | null;
  specialistTitle?: string;
}): TransferHandle {
  const handle: TransferHandle = { id: randomUUID(), ready: Promise.resolve(), tenantId: null, audience: [], card: null };
  if (!on()) return handle;
  handle.ready = (async () => {
    const tenantId = await getDefaultTenantId();
    if (!tenantId) return;
    const members = await getQueueMembers(args.queueExtension).catch(() => []);
    const extensions = [...new Set(members.map((m) => m.extension).filter(Boolean))];
    // Phase 1: card audience = staff who asked to be AVAILABLE and whose extension is in the queue.
    // Phase 2 switches this to the live FS PBX agent state (plan §6.3).
    const staff = extensions.length
      ? await prisma.staffUser.findMany({
          where: { tenantId, active: true, presence: 'AVAILABLE', contact: { extension: { in: extensions }, status: 'active' } },
          select: { id: true },
        })
      : [];
    const card = buildTransferCard({
      transferId: handle.id,
      profile: args.profile,
      zip: args.zip,
      stateCode: args.stateCode,
      queueName: args.queueName,
      ...(args.specialistTitle ? { specialistTitle: args.specialistTitle } : {}),
    });
    const ringingAt = new Date();
    const audience = staff.map((s: { id: string }) => s.id);
    await prisma.mloTransfer.create({
      data: {
        id: handle.id,
        ...(args.applicationId ? { applicationId: args.applicationId } : {}),
        tenantId,
        roomName: args.roomName,
        summary: card.recap,
        queueExtension: args.queueExtension,
        queueName: args.queueName,
        stateCode: args.stateCode,
        agentsRung: extensions,
        audienceStaffIds: audience,
        ringingAt,
        outcome: 'ringing',
        card: card as any,
      },
    });
    // Only expose tenant/audience once the row exists, so later updates never hit a missing row.
    handle.tenantId = tenantId;
    handle.audience = audience;
    handle.card = card;
    await publishLiveEvent({
      type: 'transfer.ringing',
      tenantId,
      audience,
      data: { transferId: handle.id, card, expiresAt: ringingAt.getTime() + ringWindowMs() },
    });
  })().catch((e) => console.warn('[transfer-log]: beginRinging failed:', safeErrorMessage(e)));
  return handle;
}

/** LA-208: the customer said something new while it rings. */
export function appendStatement(h: TransferHandle | null, text: string): void {
  if (!h || !on()) return;
  const clean = complianceFilter(text, 300);
  if (!clean) return;
  void h.ready
    .then(async () => {
      if (!h.tenantId) return;
      const r = await prisma.mloTransfer.updateMany({ where: { id: h.id, outcome: 'ringing' }, data: { appended: { push: clean } } });
      if (!r.count) return;
      await publishLiveEvent({ type: 'transfer.appended', tenantId: h.tenantId, audience: h.audience, data: { transferId: h.id, text: clean } });
    })
    .catch((e) => console.warn('[transfer-log]: append failed:', safeErrorMessage(e)));
}

/** A human answered. Returns name + NMLS for the customer screen / introduction (LA-207). */
export async function markAnswered(
  h: TransferHandle | null,
  extension: string,
): Promise<{ agentName: string | null; agentNmls: string | null }> {
  const none = { agentName: null, agentNmls: null };
  if (!h || !on()) return none;
  try {
    await h.ready;
    if (!h.tenantId) return none;
    const contact = await prisma.contact.findFirst({
      where: { tenantId: h.tenantId, extension },
      select: { firstName: true, lastName: true, nmlsId: true, staffUser: { select: { id: true } } },
    });
    const agentName = contact ? [contact.firstName, contact.lastName].filter(Boolean).join(' ') || null : null;
    const agentNmls: string | null = contact?.nmlsId ?? null;
    const answeredStaffUserId: string | null = contact?.staffUser?.id ?? null;
    await prisma.mloTransfer.update({
      where: { id: h.id },
      data: { outcome: 'connected', answeredAt: new Date(), agentExtension: extension, agentName, agentNmls, answeredStaffUserId },
    });
    await publishLiveEvent({
      type: 'transfer.cleared',
      tenantId: h.tenantId,
      audience: [...new Set([...h.audience, ...(answeredStaffUserId ? [answeredStaffUserId] : [])])],
      data: { transferId: h.id, reason: 'answered', answeredByStaffUserId: answeredStaffUserId },
    });
    if (answeredStaffUserId && h.card) {
      await notify({
        tenantId: h.tenantId,
        staffUserIds: [answeredStaffUserId],
        type: 'TRANSFER_CONNECTED',
        title: `Connected with ${h.card.firstName}`,
        message: `${h.card.product} · ${h.card.cityState} — Ailana transfer`,
        related: { type: 'transfer', id: h.id },
      });
    }
    return { agentName, agentNmls };
  } catch (e) {
    console.warn('[transfer-log]: markAnswered failed:', safeErrorMessage(e));
    return none;
  }
}

/** Timeout, error, or the customer left while it was ringing. No-op once answered/ended. */
export function markEnded(h: TransferHandle | null, reason: 'timeout' | 'error' | 'abandoned', detail?: string): void {
  if (!h || !on()) return;
  void h.ready
    .then(async () => {
      if (!h.tenantId) return;
      const r = await prisma.mloTransfer.updateMany({
        where: { id: h.id, outcome: 'ringing' },
        data: { outcome: reason, endedAt: new Date(), ...(detail ? { failureReason: detail.slice(0, 300) } : {}) },
      });
      if (!r.count) return; // already answered or ended
      await publishLiveEvent({
        type: 'transfer.cleared',
        tenantId: h.tenantId,
        audience: h.audience,
        data: { transferId: h.id, reason, answeredByStaffUserId: null },
      });
      if (reason !== 'abandoned' && h.card) {
        await notify({
          tenantId: h.tenantId,
          staffUserIds: h.audience,
          type: 'TRANSFER_MISSED',
          title: 'Missed Ailana transfer',
          message: `${h.card.firstName} · ${h.card.product} · ${h.card.cityState}. Ailana is booking a callback.`,
          related: { type: 'transfer', id: h.id },
        });
      }
    })
    .catch((e) => console.warn('[transfer-log]: markEnded failed:', safeErrorMessage(e)));
}

/** A connected call finished (gives the log a duration). */
export function markCallFinished(h: TransferHandle | null): void {
  if (!h || !on()) return;
  void h.ready
    .then(() => prisma.mloTransfer.updateMany({ where: { id: h.id, outcome: 'connected', endedAt: null }, data: { endedAt: new Date() } }))
    .catch(() => undefined);
}

/**
 * API process: transfers still "ringing" long after the ring window (agent process crashed or
 * restarted mid-ring) are closed as errors so the log and `/transfers/active` stay truthful.
 */
export async function sweepStaleRinging(now = new Date()): Promise<number> {
  if (!isDatabaseEnabled()) return 0;
  const cutoff = new Date(now.getTime() - ringWindowMs() - 60_000);
  try {
    const stale = await prisma.mloTransfer.findMany({
      where: { outcome: 'ringing', ringingAt: { lt: cutoff } },
      select: { id: true, tenantId: true, audienceStaffIds: true },
      take: 100,
    });
    for (const t of stale) {
      const r = await prisma.mloTransfer.updateMany({
        where: { id: t.id, outcome: 'ringing' },
        data: { outcome: 'error', endedAt: now, failureReason: 'Ringing never finished (agent process stopped?)' },
      });
      if (r.count && t.tenantId) {
        await publishLiveEvent({
          type: 'transfer.cleared',
          tenantId: t.tenantId,
          audience: t.audienceStaffIds,
          data: { transferId: t.id, reason: 'error', answeredByStaffUserId: null },
        });
      }
    }
    return stale.length;
  } catch (e) {
    console.warn('[transfer-log]: sweep failed:', safeErrorMessage(e));
    return 0;
  }
}
