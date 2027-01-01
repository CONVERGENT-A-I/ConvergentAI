// After a callback is booked (voice or screen): assign an owner, link it to the failed transfer
// that led to it, and notify (LA-605, LA-606). Never throws; callers fire-and-forget.
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { safeErrorMessage } from '../utils/security.js';
import { liveAgentEnabled } from './config.js';
import { getDefaultTenantId } from './tenant.js';
import { resolveCallbackOwner } from './assign.js';
import { notify } from './notifications.js';

const LINK_WINDOW_MS = 2 * 60 * 60 * 1000; // only link transfers from the last 2 hours

export function formatCallbackTime(startIso: string, timeZone: string): string {
  const opts: Intl.DateTimeFormatOptions = {
    weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  };
  try {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone }).format(new Date(startIso));
  } catch {
    return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(new Date(startIso));
  }
}

export async function onAppointmentBooked(b: {
  confirmationNumber: string;
  roomName?: string | null;
  zipCode: string;
  stateCode: string;
  customerName: string;
  start: string;
  customerTimeZone: string;
  loanOfficerEmail?: string | null;
}): Promise<void> {
  if (!liveAgentEnabled() || !isDatabaseEnabled()) return;
  try {
    const tenantId = await getDefaultTenantId();
    if (!tenantId) return;
    const transfer = b.roomName
      ? await prisma.mloTransfer.findFirst({
          where: {
            tenantId,
            roomName: b.roomName,
            outcome: { in: ['no_agents', 'timeout', 'error'] },
            transferredAt: { gt: new Date(Date.now() - LINK_WINDOW_MS) },
          },
          orderBy: { transferredAt: 'desc' },
          select: { id: true, card: true },
        })
      : null;
    const { ownerId, notifyIds } = await resolveCallbackOwner({
      tenantId, zip: b.zipCode, stateCode: b.stateCode, loanOfficerEmail: b.loanOfficerEmail ?? null,
    });
    const appt = await prisma.appointment.update({
      where: { confirmationNumber: b.confirmationNumber },
      data: { tenantId, assignedStaffUserId: ownerId, ...(transfer ? { mloTransferId: transfer.id } : {}) },
      select: { id: true },
    });
    if (transfer) await prisma.mloTransfer.update({ where: { id: transfer.id }, data: { outcome: 'callback_booked' } });

    const first = b.customerName.trim().split(/\s+/)[0] || 'Customer';
    const product = typeof (transfer?.card as any)?.product === 'string' ? (transfer!.card as any).product : null;
    await notify({
      tenantId,
      staffUserIds: notifyIds,
      type: 'CALLBACK_BOOKED',
      title: `Callback booked — ${first}`,
      message:
        `${formatCallbackTime(b.start, b.customerTimeZone)}${product ? ` · ${product}` : ''} · ${b.stateCode}. ` +
        `Confirmation ${b.confirmationNumber}${ownerId ? '' : ' (unassigned — please assign)'}`,
      related: { type: 'appointment', id: String(appt.id) },
    });
  } catch (e) {
    console.warn('[booking-hooks]: failed:', safeErrorMessage(e));
  }
}
