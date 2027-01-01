// Who owns a callback (LA-606, decision D2):
//   1. the staff user whose email (or linked contact's email) is the booked calendar's loanOfficerEmail;
//   2. else the least-loaded eligible officer with a login (fewest future CONFIRMED appointments; ties alphabetical);
//   3. else nobody — all active MANAGERs of the tenant are notified instead.
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { eligibleContacts } from './routing.js';

export async function resolveCallbackOwner(args: {
  tenantId: string;
  loanOfficerEmail?: string | null;
  zip: string;
  stateCode: string;
  city?: string | null;
}): Promise<{ ownerId: string | null; notifyIds: string[] }> {
  if (!isDatabaseEnabled()) return { ownerId: null, notifyIds: [] };

  const email = args.loanOfficerEmail?.toLowerCase().trim();
  if (email) {
    const u = await prisma.staffUser.findFirst({
      where: { tenantId: args.tenantId, active: true, OR: [{ email }, { contact: { email } }] },
      select: { id: true },
    });
    if (u) return { ownerId: u.id, notifyIds: [u.id] };
  }

  if (args.zip && args.stateCode) {
    const candidates = (await eligibleContacts(args.tenantId, { zip: args.zip, stateCode: args.stateCode, city: args.city ?? null }))
      .filter((c: any) => c.staffUser?.active);
    if (candidates.length) {
      const ids: string[] = candidates.map((c: any) => c.staffUser.id);   // already alphabetical
      const loads = await prisma.appointment.groupBy({
        by: ['assignedStaffUserId'],
        where: { assignedStaffUserId: { in: ids }, status: 'CONFIRMED', startTimeUtc: { gt: new Date() } },
        _count: { _all: true },
      });
      const load = new Map<string, number>(loads.map((l: any) => [l.assignedStaffUserId, Number(l._count._all)]));
      const sorted = [...ids].sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0)); // stable → ties stay alphabetical
      return { ownerId: sorted[0]!, notifyIds: [sorted[0]!] };
    }
  }

  const managers = await prisma.staffUser.findMany({
    where: { tenantId: args.tenantId, active: true, role: 'MANAGER' },
    select: { id: true },
  });
  return { ownerId: null, notifyIds: managers.map((m: { id: string }) => m.id) };
}
