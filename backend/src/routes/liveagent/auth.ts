import { Router } from 'express';
import type { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { AccessToken } from 'livekit-server-sdk';
import { prisma, isDatabaseEnabled } from '../../services/database.js';
import { allowRequest, requestKey } from '../../utils/security.js';
import { signStaffToken, requireStaff, staffOf } from '../../liveagent/auth.js';
import { toStaffUserDTO } from '../../liveagent/dto.js';

const router = Router();

// Compared against when the email is unknown, so both failures take the same time.
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-password', 12);
const LoginBody = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });
const ROOM_PATTERN = /^[A-Za-z0-9_-]{3,80}$/;

router.post('/login', async (req: Request, res: Response): Promise<void> => {
  // Keyed on the browser IP (WarpMeUI sends X-Forwarded-For; index.ts sets `trust proxy`).
  if (!allowRequest(requestKey(req, 'la-login'), 10)) {
    res.status(429).json({ error: 'Too many sign-in attempts. Try again in a minute.' });
    return;
  }
  if (!isDatabaseEnabled()) {
    res.status(503).json({ error: 'Service unavailable' });
    return;
  }
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }
  const email = parsed.data.email.toLowerCase();
  // Per-account limit as well, so one account can't be guessed from many IPs.
  if (!allowRequest(`la-login-account:${email}`, 20, 15 * 60_000)) {
    res.status(429).json({ error: 'Too many sign-in attempts. Try again later.' });
    return;
  }

  const user = await prisma.staffUser.findUnique({ where: { email }, include: { contact: true, tenant: true } });
  const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.active || !ok) {
    res.status(401).json({ error: 'Incorrect email or password.' });
    return;
  }
  await prisma.staffUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  res.json({ token: signStaffToken(user), user: toStaffUserDTO(user) });
});

router.get('/me', requireStaff, async (req: Request, res: Response): Promise<void> => {
  const user = await prisma.staffUser.findUnique({
    where: { id: staffOf(req).id },
    include: { contact: true, tenant: true },
  });
  res.json({ user: toStaffUserDTO(user) });
});

/**
 * 10-minute LiveKit token (not used by R1 screens). A room can only be joined if this staff
 * member answered a transfer from it in the last 2 hours — staff can't join arbitrary customer rooms.
 */
router.post('/livekit-token', requireStaff, async (req: Request, res: Response): Promise<void> => {
  const staff = staffOf(req);
  const apiKey = process.env.LIVEKIT_API_KEY;
  const apiSecret = process.env.LIVEKIT_API_SECRET;
  if (!apiKey || !apiSecret || !process.env.LIVEKIT_URL) {
    res.status(503).json({ error: 'LiveKit is not configured' });
    return;
  }
  const requested = req.body?.room;
  let room: string | undefined;
  if (requested !== undefined) {
    if (typeof requested !== 'string' || !ROOM_PATTERN.test(requested)) {
      res.status(400).json({ error: 'Invalid room', fields: { room: 'Invalid room name' } });
      return;
    }
    const allowed = await prisma.mloTransfer.findFirst({
      where: {
        tenantId: staff.tenantId,
        roomName: requested,
        answeredStaffUserId: staff.id,
        answeredAt: { gt: new Date(Date.now() - 2 * 60 * 60 * 1000) },
      },
      select: { id: true },
    });
    if (!allowed) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    room = requested;
  }
  const at = new AccessToken(apiKey, apiSecret, { identity: `staff_${staff.id}`, ttl: 600 });
  at.addGrant({ roomJoin: Boolean(room), ...(room ? { room } : {}), canPublish: true, canSubscribe: true });
  res.json({ token: await at.toJwt(), url: process.env.LIVEKIT_URL, expiresAt: new Date(Date.now() + 600_000).toISOString() });
});

export default router;
