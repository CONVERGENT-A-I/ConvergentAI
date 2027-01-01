import { Router } from 'express';
import type { Request, Response } from 'express';
import { prisma } from '../../services/database.js';
import { requireRole, staffOf } from '../../liveagent/auth.js';
import { ringWindowMs } from '../../liveagent/config.js';

const router = Router();

export function toTransferDTO(t: any) {
  return {
    id: t.id,
    roomName: t.roomName ?? null,
    queueExtension: t.queueExtension ?? null,
    queueName: t.queueName ?? null,
    stateCode: t.stateCode ?? null,
    outcome: t.outcome ?? 'error',
    agentsRung: t.agentsRung ?? [],
    answeredExtension: t.agentExtension ?? null,
    agentName: t.agentName ?? null,
    agentNmls: t.agentNmls ?? null,
    transferredAt: t.transferredAt.toISOString(),
    ringingAt: t.ringingAt?.toISOString() ?? null,
    answeredAt: t.answeredAt?.toISOString() ?? null,
    endedAt: t.endedAt?.toISOString() ?? null,
    secondsToAnswer:
      t.ringingAt && t.answeredAt ? Math.round((t.answeredAt.getTime() - t.ringingAt.getTime()) / 100) / 10 : null,
    failureReason: t.failureReason ?? null,
    card: t.card ?? null,
  };
}

// Rings currently offered to *me*, so a page reload mid-ring re-shows the card.
router.get('/active', async (req: Request, res: Response): Promise<void> => {
  const staff = staffOf(req);
  const windowMs = ringWindowMs();
  const rows = await prisma.mloTransfer.findMany({
    where: {
      tenantId: staff.tenantId,
      outcome: 'ringing',
      ringingAt: { gte: new Date(Date.now() - windowMs) },
      audienceStaffIds: { has: staff.id },
    },
    orderBy: { ringingAt: 'desc' },
  });
  res.json({
    items: rows.map((t: any) => ({ transferId: t.id, card: t.card, appended: t.appended ?? [], expiresAt: t.ringingAt.getTime() + windowMs })),
  });
});

// Manager log. Newest first; WarpMeUI pages with `before` = transferredAt of the last row.
router.get('/', requireRole('MANAGER', 'ADMIN'), async (req: Request, res: Response): Promise<void> => {
  const staff = staffOf(req);
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const before = typeof req.query.before === 'string' && req.query.before ? new Date(req.query.before) : null;
  const rows = await prisma.mloTransfer.findMany({
    where: {
      tenantId: staff.tenantId,
      ...(before && !Number.isNaN(before.getTime()) ? { transferredAt: { lt: before } } : {}),
    },
    orderBy: [{ transferredAt: 'desc' }, { id: 'desc' }],
    take: limit,
  });
  res.json({ items: rows.map(toTransferDTO) });
});

export default router;
