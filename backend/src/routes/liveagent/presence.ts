import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { staffOf } from '../../liveagent/auth.js';
import { getPresenceDTO, setPresence } from '../../liveagent/presence.js';
import { HttpError } from '../../liveagent/errors.js';

const router = Router();
const Body = z.object({ status: z.enum(['AVAILABLE', 'AWAY', 'OFFLINE']) });

router.get('/', async (req: Request, res: Response): Promise<void> => {
  res.json(await getPresenceDTO(staffOf(req).id));
});

router.patch('/', async (req: Request, res: Response): Promise<void> => {
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'status must be AVAILABLE, AWAY or OFFLINE', { status: 'Invalid' });
  const staff = staffOf(req);
  res.json(await setPresence(staff.id, staff.tenantId, parsed.data.status));
});

export default router;
