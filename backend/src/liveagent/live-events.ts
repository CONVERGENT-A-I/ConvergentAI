// Live events between the agent process and the API process (they share only PostgreSQL).
// Publishers call pg_notify; the API process LISTENs (sse-hub.ts) and fans out over SSE.
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { safeErrorMessage } from '../utils/security.js';

export const LIVE_CHANNEL = 'liveagent_events';
const MAX_PAYLOAD = 7_500; // Postgres NOTIFY payload limit is 8000 bytes

export type LiveEventType =
  | 'transfer.ringing'
  | 'transfer.appended'
  | 'transfer.cleared'
  | 'notification.created'
  | 'presence.changed'
  | 'call.incoming'
  | 'call.ended';

export interface LiveEnvelope {
  type: LiveEventType;
  tenantId: string;
  audience: string[]; // staffUserIds
  data: unknown; // exactly what the browser receives (contract §4.7)
}

export async function publishLiveEvent(evt: LiveEnvelope): Promise<void> {
  if (!isDatabaseEnabled() || !evt.audience.length) return;
  const payload = JSON.stringify(evt);
  if (Buffer.byteLength(payload) > MAX_PAYLOAD) {
    console.warn(`[live-events]: ${evt.type} payload too large (${Buffer.byteLength(payload)} bytes); dropped`);
    return;
  }
  try {
    // $executeRaw (not $queryRaw): pg_notify returns `void`, which $queryRaw cannot deserialise.
    await prisma.$executeRaw`SELECT pg_notify(${LIVE_CHANNEL}, ${payload})`;
  } catch (e) {
    console.warn('[live-events]: publish failed:', safeErrorMessage(e));
  }
}
