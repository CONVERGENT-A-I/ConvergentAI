// Staff notifications (LA-605). Stored, then pushed live as `notification.created`.
// Never throws: a notification failure must not break the call or booking that triggered it.
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { publishLiveEvent } from './live-events.js';
import { complianceFilter } from './compliance.js';
import { safeErrorMessage } from '../utils/security.js';

export type NotificationType =
  | 'TRANSFER_CONNECTED'
  | 'TRANSFER_MISSED'
  | 'CALLBACK_BOOKED'
  | 'PREQUAL_COMPLETED'
  | 'MISSED_CALL'
  | 'SYSTEM_ALERT';

const CATEGORY: Record<NotificationType, 'transfer' | 'scheduling' | 'calls' | 'other'> = {
  TRANSFER_CONNECTED: 'transfer',
  TRANSFER_MISSED: 'transfer',
  CALLBACK_BOOKED: 'scheduling',
  PREQUAL_COMPLETED: 'other',
  MISSED_CALL: 'calls',
  SYSTEM_ALERT: 'other',
};

const RELATED_TYPES = new Set(['transfer', 'appointment', 'application', 'call', 'contact']);

export function toNotificationDTO(n: any) {
  return {
    id: n.id,
    type: n.type,
    category: CATEGORY[n.type as NotificationType] ?? 'other',
    title: n.title,
    message: n.message,
    isRead: n.isRead,
    createdAt: n.createdAt instanceof Date ? n.createdAt.toISOString() : n.createdAt,
    related:
      n.relatedEntityType && n.relatedEntityId && RELATED_TYPES.has(n.relatedEntityType)
        ? { type: n.relatedEntityType, id: n.relatedEntityId }
        : null,
  };
}

export async function notify(input: {
  tenantId: string;
  staffUserIds: string[];
  type: NotificationType;
  title: string;
  message: string;
  related?: { type: 'transfer' | 'appointment' | 'application' | 'call' | 'contact'; id: string };
}): Promise<void> {
  if (!isDatabaseEnabled() || !input.staffUserIds.length) return;
  try {
    const ids = [...new Set(input.staffUserIds)];
    const title = complianceFilter(input.title, 120) || 'Notification';
    const message = complianceFilter(input.message, 500);
    const rows = await prisma.notification.createManyAndReturn({
      data: ids.map((staffUserId) => ({
        tenantId: input.tenantId,
        staffUserId,
        type: input.type,
        title,
        message,
        ...(input.related ? { relatedEntityType: input.related.type, relatedEntityId: input.related.id } : {}),
      })),
    });
    for (const row of rows) {
      await publishLiveEvent({
        type: 'notification.created',
        tenantId: input.tenantId,
        audience: [row.staffUserId],
        data: { notification: toNotificationDTO(row) },
      });
    }
  } catch (e) {
    console.warn('[notify]: failed:', safeErrorMessage(e));
  }
}
