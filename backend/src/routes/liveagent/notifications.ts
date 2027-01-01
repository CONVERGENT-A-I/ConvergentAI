import { Router } from 'express';
import type { Request, Response } from 'express';
import { prisma } from '../../services/database.js';
import { staffOf } from '../../liveagent/auth.js';
import { toNotificationDTO } from '../../liveagent/notifications.js';

const router = Router();

function parseBefore(v: unknown): Date | null {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

router.get('/', async (req: Request, res: Response): Promise<void> => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const before = parseBefore(req.query.before);
  const rows = await prisma.notification.findMany({
    where: {
      staffUserId: staffOf(req).id,
      ...(req.query.unread === 'true' ? { isRead: false } : {}),
      ...(before ? { createdAt: { lt: before } } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  res.json({
    items: page.map(toNotificationDTO),
    nextBefore: rows.length > limit && last ? last.createdAt.toISOString() : null,
  });
});

router.get('/unread-count', async (req: Request, res: Response): Promise<void> => {
  res.json({ count: await prisma.notification.count({ where: { staffUserId: staffOf(req).id, isRead: false } }) });
});

// Declared before '/:id/read'.
router.patch('/read-all', async (req: Request, res: Response): Promise<void> => {
  const r = await prisma.notification.updateMany({ where: { staffUserId: staffOf(req).id, isRead: false }, data: { isRead: true } });
  res.json({ ok: true, updated: r.count });
});

router.patch('/:id/read', async (req: Request, res: Response): Promise<void> => {
  await prisma.notification.updateMany({ where: { id: String(req.params.id), staffUserId: staffOf(req).id }, data: { isRead: true } });
  res.json({ ok: true });
});

export default router;
