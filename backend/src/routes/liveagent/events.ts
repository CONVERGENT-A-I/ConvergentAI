// GET /api/la/events — one Server-Sent Events stream per browser tab (proxied by WarpMeUI).
import { Router } from 'express';
import type { Request, Response } from 'express';
import { staffOf } from '../../liveagent/auth.js';
import { addConnection, sseFrame } from '../../liveagent/sse-hub.js';

const router = Router();
const PING_MS = 25_000;

router.get('/', (req: Request, res: Response): void => {
  const { id, tenantId } = staffOf(req);
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform', // overrides the global no-store
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // nginx: don't buffer
  });
  res.flushHeaders();
  req.socket.setKeepAlive(true);
  req.socket.setTimeout(0);
  res.write('retry: 3000\n\n');
  res.write(sseFrame('hello', { staffUserId: id, serverTime: new Date().toISOString() }));

  const remove = addConnection(id, tenantId, res);
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      /* closed */
    }
  }, PING_MS);
  // An aborted proxy request (browser tab closed) shows up as 'close'.
  const cleanup = () => {
    clearInterval(ping);
    remove();
  };
  req.on('close', cleanup);
  res.on('error', cleanup);
});

export default router;
