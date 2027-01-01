// Pre-qualification completed → notify the officer who would own the follow-up (LA-605).
// Triggered from SessionContextManager.applyAusResult('approve_eligible'). The letter e-mail itself
// is not sent anywhere in the codebase yet (sendPrequalLetterEmail is a mock with no caller), so the
// notification says the review completed, not that a letter went out. Never throws.
import type { BorrowerProfile } from '../prompts/layer3-context.js';
import { isDatabaseEnabled } from '../services/database.js';
import { safeErrorMessage } from '../utils/security.js';
import { liveAgentEnabled } from './config.js';
import { getDefaultTenantId } from './tenant.js';
import { resolveCallbackOwner } from './assign.js';
import { notify } from './notifications.js';
import { firstNameOf, productLabel } from './recap.js';

const sent = new Set<string>(); // one notification per application / room per process

export async function onPrequalCompleted(args: {
  profile: BorrowerProfile;
  applicationId: string | null;
  roomName?: string | null;
}): Promise<void> {
  if (!liveAgentEnabled() || !isDatabaseEnabled()) return;
  const key = args.applicationId || args.roomName || '';
  if (key && sent.has(key)) return;
  if (key) sent.add(key);
  try {
    const tenantId = await getDefaultTenantId();
    const zip = String(args.profile.zip_code || '').replace(/\D/g, '').slice(0, 5);
    if (!tenantId) return;
    let stateCode: string | null = null;
    if (/^\d{5}$/.test(zip)) {
      const { resolveQueueForZip } = await import('../lib/zipResolver.js');
      stateCode = (await resolveQueueForZip(zip).catch(() => null))?.stateCode ?? null;
    }
    const { ownerId, notifyIds } = await resolveCallbackOwner({ tenantId, zip, stateCode: stateCode ?? '' });
    await notify({
      tenantId,
      staffUserIds: ownerId ? [ownerId] : notifyIds,
      type: 'PREQUAL_COMPLETED',
      title: 'Pre-qualification completed',
      message: `${firstNameOf(args.profile)} · ${productLabel(args.profile.transaction_type)}${stateCode ? ` · ${stateCode}` : ''}. Review completed with Ailana.`,
      ...(args.applicationId ? { related: { type: 'application' as const, id: args.applicationId } } : {}),
    });
  } catch (e) {
    if (key) sent.delete(key);
    console.warn('[prequal-hooks]: failed:', safeErrorMessage(e));
  }
}
