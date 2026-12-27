/**
 * Content Catalog — resource inventory for Website Ailana content delivery.
 * Schema from ConvergentAI-Content-Delivery-Revision-Guide.md §7.
 *
 * File paths follow AilanaNewUI/TrainingDocs/NewData/architecture/resource-catalog-schema.md.
 * All resources are placeholders until David provides the files. To publish one: put the file at its
 * `url` under the website's /public folder (e.g. public/resources/general/platform-overview.pdf)
 * and change its status to 'available'. Placeholders are never offered as something to send —
 * Ailana says they are coming soon and walks the visitor through the topic herself.
 */

import type { VisitorType } from './knowledge-router.js';

// ── Types ───────────────────────────────────────────────────────────────────

export type ResourceAudience = 'general' | 'cuso' | 'credit_union';
export type ResourceFormat = 'pdf' | 'pdf-one-pager' | 'pdf-whitepaper' | 'interactive' | 'video';
export type ResourceStatus = 'available' | 'placeholder';

export interface ResourceItem {
  id: string;
  title: string;
  description: string;
  format: ResourceFormat;
  audience: ResourceAudience;
  status: ResourceStatus;
  /** Path on the website (under /public). */
  url: string;
  triggerSignals: RegExp | null;
}

// ── General Content (All Visitors) ──────────────────────────────────────────

const GENERAL_RESOURCES: ResourceItem[] = [
  {
    id: 'CTN-01',
    title: 'The Phygital Imperative',
    description: 'How credit unions bridge digital and in-person member service',
    format: 'pdf',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/general/phygital-imperative.pdf',
    triggerSignals: /\b(24\/7|after[- ]?hours|digital\s+strategy|phygital|always[- ]?on|engagement)\b/i,
  },
  {
    id: 'CTN-02',
    title: 'Platform Overview',
    description: 'Complete platform capabilities — AI avatar, Document Portal, LiveAgent, eClosing, integrations',
    format: 'pdf-one-pager',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/general/platform-overview.pdf',
    triggerSignals: /\b(platform|capabilit|overview|what\s+can|features?\s+(?:overview|summary))\b/i,
  },
  {
    id: 'CTN-03',
    title: 'Compliance & Security Summary',
    description: 'SAFE Act, TRID, Reg B; AES-256 encryption; audit trails; SOC 2; AI governance',
    format: 'pdf',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/general/compliance-security-summary.pdf',
    triggerSignals: /\b(compliance|safe\s+act|regulation|security|soc\s*2|encryption|audit)\b/i,
  },
  {
    id: 'CTN-04',
    title: 'ROI & Impact Summary',
    description: 'Projected outcomes (bounce rate, app starts, closed loans) with disclaimers',
    format: 'pdf-one-pager',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/general/roi-impact-summary.pdf',
    triggerSignals: /\b(roi|return\s+on|impact|metrics|business\s+case|results)\b/i,
  },
  {
    id: 'CTN-05',
    title: 'eClosing Overview',
    description: 'Digital closing room — eSign, RON, hybrid close, disclosure delivery',
    format: 'pdf',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/general/eclosing-overview.pdf',
    triggerSignals: /\b(eclosing|e[- ]?closing|digital\s+closing|esign|ron|hybrid\s+close|disclosure)\b/i,
  },
  {
    id: 'CTN-06',
    title: 'Integration Capabilities',
    description: 'LOS adapter architecture, CRM integration, core-agnostic design',
    format: 'pdf-one-pager',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/general/integration-capabilities.pdf',
    triggerSignals: /\b(integrat|los|existing\s+system|core\s+(?:system|platform)|adapter|connect)\b/i,
  },
];

// ── CUSO-Specific Content ───────────────────────────────────────────────────

const CUSO_RESOURCES: ResourceItem[] = [
  {
    id: 'CTN-C01',
    title: 'CUSO Deployment & Multi-Tenant Model',
    description: 'One deployment serves multiple CU brands — architecture, isolation, branding, config',
    format: 'pdf',
    audience: 'cuso',
    status: 'placeholder',
    url: '/resources/cuso/cuso-deployment-model.pdf',
    triggerSignals: /\b(deploy(?:ing|ment)?(?:\s+across)?|multi[- ]?tenant|multiple\s+(?:credit\s+)?unions?|member\s+CUs?)\b/i,
  },
  {
    id: 'CTN-C02',
    title: 'CUSO Pipeline & Reporting Guide',
    description: 'Aggregate pipeline visibility across member CUs, per-CU data isolation, portfolio analytics',
    format: 'pdf',
    audience: 'cuso',
    status: 'placeholder',
    url: '/resources/cuso/cuso-pipeline-reporting.pdf',
    triggerSignals: /\b(pipeline\s+visibilit|aggregate|reporting|portfolio\s+(?:analytics|visibility)|across\s+(?:our\s+)?CUs?)\b/i,
  },
  {
    id: 'CTN-C03',
    title: 'CUSO Go-to-Market Playbook',
    description: 'Introduce platform to member CUs — phased rollout, training, adoption strategies',
    format: 'pdf',
    audience: 'cuso',
    status: 'placeholder',
    url: '/resources/cuso/cuso-go-to-market.pdf',
    triggerSignals: /\b(roll(?:ing)?\s+out|go[- ]?to[- ]?market|adoption|training|introduce\s+(?:to|this)|member\s+credit\s+unions?)\b/i,
  },
  {
    id: 'CTN-C04',
    title: 'CUSO Pricing & ROI Model',
    description: 'Multi-CU economics — shared infra, per-CU licensing, volume benefits',
    format: 'pdf-one-pager',
    audience: 'cuso',
    status: 'placeholder',
    url: '/resources/cuso/cuso-pricing-roi.pdf',
    triggerSignals: /\b(pric(?:ing|e)|cost|economics|volume\s+(?:benefit|discount)|per[- ]?CU\s+licens)\b/i,
  },
  {
    id: 'CTN-C05',
    title: 'CUSO Administration Overview',
    description: 'Governance model — CUSO central control vs. per-CU independent configuration',
    format: 'pdf',
    audience: 'cuso',
    status: 'placeholder',
    url: '/resources/cuso/cuso-administration.pdf',
    triggerSignals: /\b(governance|who\s+controls|admin(?:istration)?|central(?:ized)?\s+(?:control|manage)|per[- ]?CU\s+(?:config|control))\b/i,
  },
];

// ── Credit Union–Specific Content ───────────────────────────────────────────

const CU_RESOURCES: ResourceItem[] = [
  {
    id: 'CTN-U01',
    title: 'Member Journey Walkthrough',
    description: 'Visual walkthrough from first question to funded loan',
    format: 'interactive',
    audience: 'credit_union',
    status: 'placeholder',
    url: '/resources/credit-union/member-journey-walkthrough.pdf',
    triggerSignals: /\b(member\s+(?:journey|experience)|mortgage\s+process|first\s+question|funded\s+loan|walkthrough)\b/i,
  },
  {
    id: 'CTN-U02',
    title: 'BranchPortal Deployment Guide',
    description: 'In-branch AI concierge — hardware, setup, member experience, SEG extension',
    format: 'pdf',
    audience: 'credit_union',
    status: 'placeholder',
    url: '/resources/credit-union/branchportal-deployment.pdf',
    triggerSignals: /\b(branchportal|branch(?:es)?|in[- ]?branch|kiosk|lobby|seg\s+(?:employer|extension)?)\b/i,
  },
  {
    id: 'CTN-U03',
    title: 'Member Onboarding Guide',
    description: 'AI-guided membership opening — eligibility, identity, product selection, funding',
    format: 'pdf',
    audience: 'credit_union',
    status: 'placeholder',
    url: '/resources/credit-union/member-onboarding.pdf',
    triggerSignals: /\b(onboarding|account\s+opening|new\s+member|membership|eligibilit|product\s+selection)\b/i,
  },
  {
    id: 'CTN-U04',
    title: 'MLO & Staff Integration Guide',
    description: 'Ailana + loan officers — warm transfers, session context, attribution, staffing impact',
    format: 'pdf',
    audience: 'credit_union',
    status: 'placeholder',
    url: '/resources/credit-union/mlo-staff-integration.pdf',
    triggerSignals: /\b(mlo|loan\s+officer|staff(?:ing)?|warm\s+transfer|attribution|team\s+(?:fit|integration))\b/i,
  },
  {
    id: 'CTN-U05',
    title: 'Core Integration Summary',
    description: 'CU core system integration — account verification, real-time data',
    format: 'pdf-one-pager',
    audience: 'credit_union',
    status: 'placeholder',
    url: '/resources/credit-union/core-integration-summary.pdf',
    triggerSignals: /\b(core\s+(?:system|integration|platform)|symitar|dna|silverlake|account\s+verif)\b/i,
  },
  {
    id: 'CTN-U06',
    title: 'Security & Data Privacy Overview',
    description: 'Member data protection, encryption, logical tenant isolation, CU board regulatory compliance',
    format: 'pdf',
    audience: 'credit_union',
    status: 'placeholder',
    url: '/resources/credit-union/security-data-privacy.pdf',
    triggerSignals: /\b(data\s+privacy|member\s+data|data\s+protection|row[- ]?level|isolation|board\s+(?:regulatory|compliance))\b/i,
  },
];

// ── Media and whitepapers (schema: beyond the 17 launch resources, never in the panel) ──

export const SUPPLEMENTARY_RESOURCES: ResourceItem[] = [
  {
    id: 'CTN-M01',
    title: 'Platform Overview Video',
    description: 'Two-minute narrated overview of the full ConvergentAI platform and member experience',
    format: 'video',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/media/platform-overview-video.mp4',
    triggerSignals: /\b(see the platform|show me how it works|overview video)\b/i,
  },
  {
    id: 'CTN-M02',
    title: 'Ailana Demo Reel',
    description: 'Ailana working with members across mortgage discovery, branch and phone channels',
    format: 'video',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/media/ailana-demo-reel.mp4',
    triggerSignals: null,
  },
  {
    id: 'CTN-M03',
    title: 'BranchPortal Walkthrough',
    description: 'Video tour of the in-branch BranchPortal experience from member greeting to staff routing',
    format: 'video',
    audience: 'credit_union',
    status: 'placeholder',
    url: '/resources/media/branchportal-walkthrough.mp4',
    triggerSignals: null,
  },
  {
    id: 'CTN-W01',
    title: 'The Phygital Imperative — Full Whitepaper',
    description: 'Complete research paper on bridging digital and in-person financial services for credit unions',
    format: 'pdf-whitepaper',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/whitepapers/phygital-imperative-full.pdf',
    triggerSignals: null,
  },
  {
    id: 'CTN-W02',
    title: 'Credit Union Mortgage Market Share',
    description: 'How credit unions can grow mortgage production through AI-powered member engagement',
    format: 'pdf-whitepaper',
    audience: 'general',
    status: 'placeholder',
    url: '/resources/whitepapers/cu-mortgage-market-share.pdf',
    triggerSignals: /\b(market share|mortgage production|growth strategy)\b/i,
  },
];

// ── Combined catalog ────────────────────────────────────────────────────────

export const CONTENT_CATALOG: ResourceItem[] = [
  ...GENERAL_RESOURCES,
  ...CUSO_RESOURCES,
  ...CU_RESOURCES,
];

/** Everything Ailana can offer: the 17 launch resources first, then media and whitepapers. */
export const ALL_RESOURCES: ResourceItem[] = [...CONTENT_CATALOG, ...SUPPLEMENTARY_RESOURCES];

/** Full link for emails. WEBSITE_PUBLIC_BASE_URL defaults to the live site. */
export function resourceLink(resource: ResourceItem): string {
  const base = (process.env.WEBSITE_PUBLIC_BASE_URL || 'https://convergentai.tech').replace(/\/+$/, '');
  return `${base}${resource.url}`;
}

export function findResource(id: string): ResourceItem | undefined {
  return ALL_RESOURCES.find((r) => r.id === id);
}

// ── Panel ordering by visitor type (§6.3–6.5) ──────────────────────────────

const CUSO_PANEL_ORDER = ['CTN-C01', 'CTN-C02', 'CTN-C03', 'CTN-02', 'CTN-03', 'CTN-04', 'CTN-05'];
const CUSO_HIDDEN = new Set(['CTN-U02', 'CTN-U03', 'CTN-U04']);

const CU_PANEL_ORDER = ['CTN-U01', 'CTN-U02', 'CTN-02', 'CTN-03', 'CTN-U04', 'CTN-U03', 'CTN-04', 'CTN-U05'];
const CU_HIDDEN = new Set(['CTN-C01', 'CTN-C02', 'CTN-C03']);

const UNKNOWN_PANEL_ORDER = ['CTN-01', 'CTN-02', 'CTN-03', 'CTN-04'];
const UNKNOWN_HIDDEN = new Set([
  'CTN-C01', 'CTN-C02', 'CTN-C03', 'CTN-C04', 'CTN-C05',
  'CTN-U01', 'CTN-U02', 'CTN-U03', 'CTN-U04', 'CTN-U05', 'CTN-U06',
]);

export function getPanelResources(visitorType: VisitorType): ResourceItem[] {
  let order: string[];
  let hidden: Set<string>;

  switch (visitorType) {
    case 'cuso':
      order = CUSO_PANEL_ORDER;
      hidden = CUSO_HIDDEN;
      break;
    case 'credit_union':
      order = CU_PANEL_ORDER;
      hidden = CU_HIDDEN;
      break;
    default:
      order = UNKNOWN_PANEL_ORDER;
      hidden = UNKNOWN_HIDDEN;
  }

  const byId = new Map(CONTENT_CATALOG.map(r => [r.id, r]));
  const result: ResourceItem[] = [];
  const added = new Set<string>();

  for (const id of order) {
    const r = byId.get(id);
    if (r && !hidden.has(id)) {
      result.push(r);
      added.add(id);
    }
  }

  for (const r of CONTENT_CATALOG) {
    if (!added.has(r.id) && !hidden.has(r.id)) {
      result.push(r);
      added.add(r.id);
    }
  }

  return result;
}

// ── Proactive content suggestion (§4) ───────────────────────────────────────

const MAX_OFFERS_PER_SESSION = 3;

export interface ContentSuggestion {
  resource: ResourceItem;
  script: string;
}

export class ContentSuggestionEngine {
  private offeredTopics = new Set<string>();
  private offerCount = 0;
  private deliveryPreference: 'immediate' | 'queued' | null = null;

  get canOffer(): boolean {
    return this.offerCount < MAX_OFFERS_PER_SESSION;
  }

  get offersRemaining(): number {
    return MAX_OFFERS_PER_SESSION - this.offerCount;
  }

  setDeliveryPreference(pref: 'immediate' | 'queued'): void {
    this.deliveryPreference = pref;
  }

  getDeliveryPreference(): 'immediate' | 'queued' | null {
    return this.deliveryPreference;
  }

  checkForSuggestion(userMessage: string, visitorType: VisitorType): ContentSuggestion | null {
    if (!this.canOffer) return null;

    const candidates = ALL_RESOURCES.filter(r => {
      if (!r.triggerSignals) return false;
      if (this.offeredTopics.has(r.id)) return false;
      if (visitorType === 'unknown' && (r.audience === 'cuso' || r.audience === 'credit_union')) return false;
      if (visitorType === 'cuso' && r.audience === 'credit_union') return false;
      if (visitorType === 'credit_union' && r.audience === 'cuso') return false;
      return r.triggerSignals.test(userMessage);
    });

    if (candidates.length === 0) return null;

    const resource = candidates[0]!;
    this.offeredTopics.add(resource.id);
    this.offerCount++;

    return {
      resource,
      script: buildOfferScript(resource, visitorType),
    };
  }

  recordOffer(resourceId: string): void {
    this.offeredTopics.add(resourceId);
  }
}

// ── Delivery scripts (§8) ───────────────────────────────────────────────────

function buildOfferScript(resource: ResourceItem, visitorType: VisitorType): string {
  if (visitorType === 'cuso') {
    if (resource.id === 'CTN-C01') {
      return "Since you're evaluating this for your member credit unions, I have a document that shows how the multi-tenant deployment works — each CU gets its own branding and configuration while you manage the pipeline centrally. Want me to send that over?";
    }
    if (resource.id === 'CTN-C05') {
      return "I have an overview that breaks down exactly what your team manages at the CUSO level versus what each credit union controls on their own. It covers admin roles, branding, configuration boundaries — the whole governance picture. Want me to email it?";
    }
  }

  if (visitorType === 'credit_union') {
    if (resource.id === 'CTN-U02') {
      return "If you're thinking about how this works in your branches, I have a guide that walks through the BranchPortal deployment — the hardware, the member experience, how it extends your team's reach. Want me to send it?";
    }
    if (resource.id === 'CTN-U04') {
      return "A lot of credit unions ask about how this fits with their existing loan officers. I have a guide that covers exactly that — how Ailana handles the warm transfer, what context your MLO sees, how attribution works. Want me to email it?";
    }
  }

  return `I have a ${resource.description.toLowerCase()} that covers exactly what you're asking about. Want me to send it to your email, or would you rather keep talking and I'll include it in a recap afterward?`;
}

export const DELIVERY_SCRIPTS = {
  emailConfirmImmediate: (title: string) =>
    `Done — I just sent the ${title} to your email. You should see it in a moment.`,
  emailConfirmQueued: (title: string) =>
    `Got it — I'll include the ${title} in your recap email after we wrap up.`,
  contentNotAvailable:
    "We don't have a specific document on that topic yet, but I can certainly walk you through it right now. And if you'd like, I can connect you with our team who can provide more detailed materials. Would either of those help?",
  whatDoYouHave: (recommendedTitle: string) =>
    `I have several resources I can share — it depends on what's most relevant to you. Based on our conversation, I'd recommend the ${recommendedTitle}. You can also tap the resources icon to browse everything available. What sounds most useful?`,
  sendAll:
    "I'll send everything over to your email right now. You'll get them as individual documents so they're easy to find and share. Anything specific you'd like me to walk through while those are on the way?",
  deliveryPreferenceAsk:
    "Want me to send it now or include it in a recap email after we wrap up?",
} as const;
