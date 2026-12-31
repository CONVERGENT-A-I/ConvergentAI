/**
 * "Email to me" / "Send all to my email" from the resources panel (David's review, 28 Dec 2026).
 * Only published resources are sent, as links. The visitor types the address in the panel (typed,
 * so it is exact); asking for the documents is their consent to that one email. The summary email
 * keeps its own consent question.
 */
import { isValidEmail, sendWebsiteEmail } from './email.js';
import { findResource, resourceLink, type ResourceItem } from './content-catalog.js';
import type { WebsiteSessionState } from './session-state.js';

const MAX_RESOURCES_PER_EMAIL = 10;

export type ResourcesEmailStatus = 'sent' | 'needs_email' | 'failed' | 'none';

export interface ResourcesEmailResult {
  status: ResourcesEmailStatus;
  /** The published resources this request was about. */
  ids: string[];
}

export function buildResourcesEmailText(state: WebsiteSessionState, resources: ResourceItem[]): string {
  return [
    `Hi ${state.facts.name ?? 'there'},`,
    '',
    'Here are the ConvergentAI resources you asked for on convergentai.tech:',
    '',
    ...resources.map((r) => `- ${r.title}: ${resourceLink(r)}`),
    '',
    'If you would like to see a live demo, reply to this email and we will set up a time that works for you.',
    '',
    'Ailana',
    "ConvergentAI's AI assistant",
    '',
    'ConvergentAI is a technology provider and does not directly offer financial services, rates, approvals, or financial advice.',
  ].join('\n');
}

/** Published resources only, known ids only, no repeats. */
export function publishedResources(ids: unknown): ResourceItem[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const out: ResourceItem[] = [];
  for (const id of ids) {
    if (typeof id !== 'string' || seen.has(id)) continue;
    seen.add(id);
    const r = findResource(id);
    if (r && r.status === 'available') out.push(r);
    if (out.length >= MAX_RESOURCES_PER_EMAIL) break;
  }
  return out;
}

export async function emailResources(
  state: WebsiteSessionState,
  ids: unknown,
  typedEmail?: unknown,
): Promise<ResourcesEmailResult> {
  const resources = publishedResources(ids);
  const resultIds = resources.map((r) => r.id);
  if (!resources.length) return { status: 'none', ids: [] };

  if (typeof typedEmail === 'string' && typedEmail.trim()) {
    if (!isValidEmail(typedEmail.trim())) return { status: 'needs_email', ids: resultIds };
    state.mergeFacts({ email: typedEmail.trim() });
  }
  const to = state.facts.email;
  if (!isValidEmail(to)) return { status: 'needs_email', ids: resultIds };

  const result = await sendWebsiteEmail({
    kind: 'resources',
    to,
    subject: resources.length === 1 ? `${resources[0]!.title} — ConvergentAI` : 'Your ConvergentAI resources',
    text: buildResourcesEmailText(state, resources),
    queue: state.queue,
  });
  if (!result.sent) return { status: 'failed', ids: resultIds };

  for (const r of resources) {
    if (!state.resourcesDiscussed.some((d) => d.id === r.id)) {
      state.resourcesDiscussed.push({ id: r.id, title: r.title, available: true });
    }
  }
  console.log(`[website-resources] Emailed ${resources.length} resource(s) from the panel.`);
  return { status: 'sent', ids: resultIds };
}
