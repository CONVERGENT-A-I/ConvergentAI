/**
 * Website Ailana lead store — the first piece of the ConvergentAI CRM (plan 7.4, 7.5, 7.8; David Q5).
 *
 * Everything goes through this interface so the future CRM product can replace the storage
 * without touching the agent. Today it writes the website_leads / website_sessions tables via
 * Prisma. Without a database (or under simulation) it records/logs instead and never throws.
 * Never stores an SSN or a property address (free text is scrubbed in session-state.ts).
 */
import { randomUUID } from 'node:crypto';
import { isDatabaseEnabled, prisma } from '../services/database.js';
import { isWebsiteSimulation, recordSim } from './sim-mocks.js';
import { buildSessionSummary, type WebsiteSessionState } from './session-state.js';

export interface LeadRecord {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  institution: string | null;
  role: string | null;
  visitorType: string | null;
  productInterest: string | null;
  summary: string | null;
  consentGiven: boolean;
  meetingAt: Date | null;
  callbackWindow: string | null;
  createdAt: Date;
}

export interface WebsiteCrm {
  createOrUpdateLead(state: WebsiteSessionState): Promise<string | null>;
  getLead(id: string): Promise<LeadRecord | null>;
  recordSession(state: WebsiteSessionState, endedAt?: Date): Promise<void>;
  /** Leads not yet in a daily digest; marks them as included (safe with several servers). */
  claimLeadsForDigest(): Promise<LeadRecord[]>;
}

function leadData(state: WebsiteSessionState) {
  const f = state.facts;
  return {
    name: f.name,
    email: f.email?.toLowerCase() ?? null,
    phone: f.phone,
    institution: f.institution,
    role: f.role,
    visitorType: state.visitorType,
    productInterest: f.productInterest,
    summary: buildSessionSummary(state).slice(0, 4000),
    consentGiven: f.emailConsent,
    meetingAt: state.meeting ? new Date(state.meeting.start) : null,
    callbackWindow: state.callback?.timeWindow ?? null,
    lastRoomName: state.roomName,
  };
}

class PrismaWebsiteCrm implements WebsiteCrm {
  async createOrUpdateLead(state: WebsiteSessionState): Promise<string | null> {
    if (!state.hasContact) return null;
    const data = leadData(state);

    if (isWebsiteSimulation()) {
      recordSim('leads', {
        hasEmail: !!data.email,
        hasPhone: !!data.phone,
        visitorType: data.visitorType,
        productInterest: data.productInterest,
      });
      state.leadId ??= `sim-${randomUUID()}`;
      return state.leadId;
    }
    if (!isDatabaseEnabled() || !prisma) {
      console.log(`[website-crm] No database — lead for session ${state.roomName} not stored.`);
      return null;
    }
    try {
      // Same lead if we already created one this session, or the same email / phone comes back
      const existing = state.leadId
        ? { id: state.leadId }
        : await prisma.websiteLead.findFirst({
            where: { OR: [data.email ? { email: data.email } : undefined, data.phone ? { phone: data.phone } : undefined].filter(Boolean) },
            orderBy: { createdAt: 'desc' },
            select: { id: true },
          });
      const keep = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== null && v !== undefined));
      const lead = existing
        ? await prisma.websiteLead.update({ where: { id: existing.id }, data: keep, select: { id: true } })
        : await prisma.websiteLead.create({ data: { ...data, source: 'website-ailana' }, select: { id: true } });
      state.leadId = lead.id;
      return lead.id;
    } catch (err) {
      console.warn('[website-crm] Lead save failed:', (err as Error)?.message ?? err);
      return null;
    }
  }

  async getLead(id: string): Promise<LeadRecord | null> {
    if (isWebsiteSimulation() || !isDatabaseEnabled() || !prisma) return null;
    try {
      return await prisma.websiteLead.findUnique({ where: { id } });
    } catch {
      return null;
    }
  }

  async recordSession(state: WebsiteSessionState, endedAt = new Date()): Promise<void> {
    const durationSeconds = Math.max(0, Math.round((endedAt.getTime() - state.startedAt.getTime()) / 1000));
    if (isWebsiteSimulation()) {
      recordSim('sessions', { outcome: state.outcome });
      return;
    }
    if (!isDatabaseEnabled() || !prisma) return;
    try {
      // Anonymous: no name, email or phone — only the link to a lead if one exists
      await prisma.websiteSession.upsert({
        where: { roomName: state.roomName },
        create: {
          roomName: state.roomName,
          leadId: state.leadId,
          visitorType: state.visitorType,
          productInterest: state.facts.productInterest,
          pagesViewed: state.browser.pagesViewed,
          topics: state.resourcesDiscussed.map((r) => r.id),
          engagedBy: state.engagedBy,
          returningVisitor: state.browser.returning,
          resumed: state.browser.resumed,
          outcome: state.outcome,
          durationSeconds,
          startedAt: state.startedAt,
          endedAt,
        },
        update: { leadId: state.leadId, outcome: state.outcome, durationSeconds, endedAt },
      });
    } catch (err) {
      console.warn('[website-crm] Session save failed:', (err as Error)?.message ?? err);
    }
  }

  async claimLeadsForDigest(): Promise<LeadRecord[]> {
    if (isWebsiteSimulation() || !isDatabaseEnabled() || !prisma) return [];
    const batch = randomUUID();
    await prisma.websiteLead.updateMany({
      where: { digestedAt: null },
      data: { digestedAt: new Date(), digestBatch: batch },
    });
    return prisma.websiteLead.findMany({ where: { digestBatch: batch }, orderBy: { createdAt: 'asc' } });
  }
}

export const websiteCrm: WebsiteCrm = new PrismaWebsiteCrm();
