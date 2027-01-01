// Presence = what the user ASKED for (LA-103, LA-404). Phase 2 writes it through to FS PBX and fills
// `live` / `mismatch`; the response shape is already final so WarpMeUI doesn't change later.
import { prisma } from '../services/database.js';
import { publishLiveEvent } from './live-events.js';

export type Presence = 'AVAILABLE' | 'AWAY' | 'OFFLINE';

export interface PresenceDTO {
  requested: Presence;
  live: null | { fsStatus: string; fsState: string; available: boolean; checkedAt: string };
  mismatch: boolean;
  mismatchReason: string | null;
}

export async function getPresenceDTO(staffUserId: string): Promise<PresenceDTO> {
  const u = await prisma.staffUser.findUnique({ where: { id: staffUserId }, select: { presence: true } });
  // Phase 2: const live = await readLiveAgentState(staffUserId)  (plan §6.3)
  return { requested: (u?.presence ?? 'OFFLINE') as Presence, live: null, mismatch: false, mismatchReason: null };
}

export async function setPresence(staffUserId: string, tenantId: string, status: Presence): Promise<PresenceDTO> {
  await prisma.staffUser.update({ where: { id: staffUserId }, data: { presence: status, presenceUpdatedAt: new Date() } });
  // Phase 2: await writeFsPbxAgentStatus(staffUserId, status)  (plan §6.3)
  const dto = await getPresenceDTO(staffUserId);
  await publishLiveEvent({ type: 'presence.changed', tenantId, audience: [staffUserId], data: dto });
  return dto;
}
