/**
 * Knowledge Router — selects which knowledge documents and conversation prompts
 * to inject into the LLM context per turn, based on keyword matching.
 *
 * Architecture (Phase 6):
 *   Layer 1 — System prompt (~6-8K, always loaded) → system-prompt.ts
 *   Layer 2 — Knowledge context (~10-20K, topic-routed) → THIS FILE
 *   Layer 3 — Conversation history (~2-6K, sliding window) → managed by LiveKit SDK
 *
 * Always-loaded: knowledge-01 (Company Overview) + knowledge-05 (Guardrails), condensed.
 * Topic-routed: remaining docs selected by keyword match, capped at 3 additional docs per turn.
 * Each routed doc goes in as David's full document (knowledge-full.generated.ts) when it fits in
 * KNOWLEDGE_BUDGET_CHARS, otherwise as its condensed summary. knowledge-11 (market share) is also
 * loaded in the visitor's first 3 turns, because the on-screen hook asks about market share.
 */

import { FULL_KNOWLEDGE } from './knowledge-full.generated.js';

// ── Types ───────────────────────────────────────────────────────────────────

interface KnowledgeDoc {
  id: string;
  title: string;
  keywords: RegExp;
  /** Condensed summary (always available). */
  content: string;
  /** David's full document, when there is one. */
  full?: string;
}

export type VisitorType = 'cuso' | 'credit_union' | 'unknown';

// ── Visitor classification ──────────────────────────────────────────────────

const CUSO_SIGNALS = /\b(cuso|cuso['']?s|member\s+credit\s+unions?|deploying\s+across|centralized|portfolio\s+(?:of|across)|our\s+CUs?|multiple\s+(?:credit\s+)?institutions?|multi[- ]?tenant|white[- ]?label)\b/i;
const CU_SIGNALS = /\b(our\s+members?|our\s+branch(?:es)?|(?:our\s+)?loan\s+officers?|we['']?re\s+a\s+credit\s+union|asset\s+size|charter\s+(?:type|number)|(?:our\s+)?member\s+(?:experience|engagement|journey))\b/i;

export function classifyVisitor(conversationHistory: string): VisitorType {
  if (CUSO_SIGNALS.test(conversationHistory)) return 'cuso';
  if (CU_SIGNALS.test(conversationHistory)) return 'credit_union';
  return 'unknown';
}

// ── Forward-declare content constants ───────────────────────────────────────
// Actual text is assigned at the bottom of this file. `var` hoists the
// declaration so the arrays below can reference them. Initialized to '' so
// TypeScript's definite-assignment analysis is satisfied; the real text
// overwrites them before any runtime call to routeKnowledge().
/* eslint-disable no-var */
var KNOWLEDGE_01_COMPANY_OVERVIEW = '';
var KNOWLEDGE_02_PLATFORM_CAPABILITIES = '';
var KNOWLEDGE_03_AI_AVATARS = '';
var KNOWLEDGE_04_CU_CUSO = '';
var KNOWLEDGE_05_GUARDRAILS = '';
var KNOWLEDGE_06_DEMOS = '';
var KNOWLEDGE_07_CONTENT_DELIVERY = '';
var KNOWLEDGE_08_WEBSITE_CONTENT = '';
var KNOWLEDGE_09_CRM = '';
var KNOWLEDGE_10_TELEPHONY = '';
var KNOWLEDGE_11_MARKET_SHARE = '';
var PROMPT_RAG01 = '';
var PROMPT_RAG02 = '';
var PROMPT_RAG03 = '';
var PROMPT_RAG04 = '';
var PROMPT_RAG05 = '';
var PROMPT_RAG06 = '';
var PROMPT_RAG07 = '';
var PROMPT_RAG08 = '';
var PROMPT_RAG09 = '';
var PROMPT_RAG10 = '';
var PROMPT_RAG11 = '';
var PROMPT_RAG12 = '';
var PROMPT_RAG13 = '';
/* eslint-enable no-var */

// ── Knowledge documents ─────────────────────────────────────────────────────

const KNOWLEDGE_DOCS: KnowledgeDoc[] = [
  {
    id: 'knowledge-01',
    title: 'Company Overview',
    keywords: /\b(who|company|mission|leadership|about|convergentai|what\s+do\s+you\s+do|team|chattanooga|david|elisa|mike|founded|headquarters|value\s+prop)/i,
    content: KNOWLEDGE_01_COMPANY_OVERVIEW,
  },
  {
    id: 'knowledge-02',
    title: 'Platform Capabilities',
    keywords: /\b(features?|platform|capabilit|what\s+can|pillars?|deployment|branchportal|liveagent|document\s+portal|eclosing|esign|integrat|mortgage\s+acceleration|omnichannel)/i,
    content: KNOWLEDGE_02_PLATFORM_CAPABILITIES,
  },
  {
    id: 'knowledge-03',
    title: 'AI Avatars & Ailana',
    keywords: /\b(ailana|avatar|ai\s+voice|video\s+(?:agent|avatar)|persona|customiz|brand|multilingual|human[- ]?like|cognitive\s+empathy|staff[- ]?likeness)/i,
    content: KNOWLEDGE_03_AI_AVATARS,
  },
  {
    id: 'knowledge-04',
    title: 'Credit Unions & CUSOs',
    keywords: /\b(credit\s+union|cuso|member|cooperative|ncua|charter|what\s+is\s+a\s+(?:credit\s+union|cuso)|mort(?:gage)?\s+cuso|industry\s+(?:context|background))/i,
    content: KNOWLEDGE_04_CU_CUSO,
  },
  {
    id: 'knowledge-05',
    title: 'Guardrails & Response Policies',
    keywords: /\b(vendor|(?:what\s+)?technolog|pricing|cost|proprietar|architect|competitor|compar|provider|never\s+disclose|restrict|guardrail|boundar|policy|policies)/i,
    content: KNOWLEDGE_05_GUARDRAILS,
  },
  {
    id: 'knowledge-06',
    title: 'Demo Recommendation Logic',
    keywords: /\b(demo|walkthrough|show\s+me|platform\s+overview|see\s+it|tour|document\s+portal\s+demo|liveagent\s+demo|eclosing\s+demo|branchportal\s+demo|seg\s+demo)/i,
    content: KNOWLEDGE_06_DEMOS,
  },
  {
    id: 'knowledge-07',
    title: 'Content Delivery & Resources',
    keywords: /\b(resource|whitepaper|document|pdf|send|email|content|download|material|one[- ]?pager|phygital|brochure|case\s+study)/i,
    content: KNOWLEDGE_07_CONTENT_DELIVERY,
  },
  {
    id: 'knowledge-08',
    title: 'Website Content Reference',
    keywords: /\b(website|page|homepage|\/features|\/about|\/security|\/ai|what\s+does\s+the\s+(?:website|site)\s+say|trust\s+badge|site\s+content)/i,
    content: KNOWLEDGE_08_WEBSITE_CONTENT,
  },
  {
    id: 'knowledge-09',
    title: 'CRM & LiveAgent Platform',
    keywords: /\b(crm|pipeline|(?:loan\s+)?officer|liveagent|workspace|timeline|dashboard|tasks?|billing|onboarding|pipeline\s+visibility|notification|contact\s+manage)/i,
    content: KNOWLEDGE_09_CRM,
  },
  {
    id: 'knowledge-10',
    title: 'Enterprise Telephony & Routing',
    keywords: /\b(telephon|phone|call(?:ing)?|queue|routing|transfer|sip|pbx|softphone|voice\s+(?:routing|infrastructure)|call\s+center|inbound|outbound|cdr)/i,
    content: KNOWLEDGE_10_TELEPHONY,
  },
  {
    id: 'knowledge-11',
    title: 'How CUs Can Double Market Share',
    keywords: /\b(market\s+share|growth|opportunit|double|compete|industry\s+(?:stats?|data)|mortgage\s+market|fintech|market\s+(?:position|landscape))/i,
    content: KNOWLEDGE_11_MARKET_SHARE,
  },
];

const ALWAYS_LOADED_IDS = new Set(['knowledge-01', 'knowledge-05']);
const MAX_ADDITIONAL_DOCS = 3;
/** Max characters of knowledge context per turn (all docs + response guides + hints). */
export const KNOWLEDGE_BUDGET_CHARS = 30_000;
/** The market-share doc is loaded for the visitor's first turns (the hook asks about it). */
const MARKET_SHARE_DOC_ID = 'knowledge-11';
const MARKET_SHARE_EARLY_TURNS = 3;
const MAX_CONVERSATION_PROMPTS = 2;

// ── Conversation prompts (Part 3) ───────────────────────────────────────────
// Behavioral guides that tell Ailana HOW to respond to categories of questions.
// Retrieved alongside knowledge docs when signals match.

interface ConversationPrompt {
  id: string;
  title: string;
  signals: RegExp;
  content: string;
}

const CONVERSATION_PROMPTS: ConversationPrompt[] = [
  {
    id: 'RAG-01', title: 'Company Overview & Value Proposition',
    signals: /\b(what\s+is\s+convergent|what\s+do\s+you\s+do|tell\s+me\s+about\s+your\s+company|who\s+are\s+you|your\s+platform|value\s+proposition|why\s+should\s+we|what\s+makes\s+you\s+different)\b/i,
    content: PROMPT_RAG01,
  },
  {
    id: 'RAG-02', title: 'Platform Capabilities & Features',
    signals: /\b(features?|capabilit|what\s+can\s+it\s+do|document\s+portal|eclosing|branchportal|liveagent|routing|integration|how\s+does\s+it\s+work)\b/i,
    content: PROMPT_RAG02,
  },
  {
    id: 'RAG-03', title: 'AI Avatar Technology & Ailana',
    signals: /\b(ai|avatar|ailana|how\s+does\s+she\s+work|is\s+this\s+real|artificial\s+intelligence|bot|virtual\s+assistant|the\s+technology\s+behind)\b/i,
    content: PROMPT_RAG03,
  },
  {
    id: 'RAG-04', title: 'Credit Union & CUSO Industry',
    signals: /\b(credit\s+union|cuso|cooperative|member|our\s+institution|field\s+of\s+membership|charter|ncua|industry|mortgage\s+market\s+share)\b/i,
    content: PROMPT_RAG04,
  },
  {
    id: 'RAG-05', title: 'Compliance, Security & Regulatory',
    signals: /\b(compliance|security|safe\s+act|trid|regulation|audit|soc\s*2|encryption|data\s+privacy|ncua|cfpb|regulatory|reg\s+b|ecoa|respa|fcra)\b/i,
    content: PROMPT_RAG05,
  },
  {
    id: 'RAG-06', title: 'Pricing & Business Model',
    signals: /\b(pricing|cost|how\s+much|per\s+seat|per\s+loan|licens|contract|subscription|roi|business\s+case)\b/i,
    content: PROMPT_RAG06,
  },
  {
    id: 'RAG-07', title: 'Mortgage & Home Equity',
    signals: /\b(mortgage|home\s+loan|refinanc|heloc|home\s+equity|purchas|prequalif|pre[- ]?approv|affordabil|down\s+payment|rate|application)\b/i,
    content: PROMPT_RAG07,
  },
  {
    id: 'RAG-08', title: 'New Accounts',
    signals: /\b(new\s+account|membership|open\s+an\s+account|share\s+account|checking|savings|certificate|money\s+market|join)\b/i,
    content: PROMPT_RAG08,
  },
  {
    id: 'RAG-09', title: 'Auto, Consumer & Business Loans',
    signals: /\b(auto\s+loans?|car\s+loans?|personal\s+loans?|consumer\s+loans?|business\s+loans?|sba|commercial|equipment|line\s+of\s+credit|debt\s+consolidation)\b/i,
    content: PROMPT_RAG09,
  },
  {
    id: 'RAG-10', title: 'Insurance & Wealth Management',
    signals: /\b(insurance|wealth\s+management|investment|retirement|financial\s+planning|auto\s+insurance|home\s+insurance|life\s+insurance|gap)\b/i,
    content: PROMPT_RAG10,
  },
  {
    id: 'RAG-11', title: 'Implementation & Deployment',
    signals: /\b(implementation|how\s+long|deployment|timeline|it\s+requirements?|getting\s+started|onboarding|setup|technical\s+requirements?)\b/i,
    content: PROMPT_RAG11,
  },
  {
    id: 'RAG-12', title: 'Demos & Interactive Walkthroughs',
    signals: /\b(demo|show\s+me|see\s+it\s+in\s+action|walkthrough|try\s+it|can\s+i\s+see)\b/i,
    content: PROMPT_RAG12,
  },
  {
    id: 'RAG-13', title: 'Website Q&A',
    signals: /\b(i\s+saw\s+on\s+your\s+(?:website|site)|your\s+site\s+says|homepage|features\s+page|ai\s+page|security\s+page|about\s+page|what\s+does\s+your\s+platform\s+do|tell\s+me\s+more|phygital|90[- ]?day\s+pilot)\b/i,
    content: PROMPT_RAG13,
  },
];

// ── Topic routing ───────────────────────────────────────────────────────────

export interface RouteKnowledgeOptions {
  /** 1-based number of the visitor's turn (first message = 1). */
  userTurn?: number;
}

export function routeKnowledge(
  userMessage: string,
  visitorType: VisitorType,
  options: RouteKnowledgeOptions = {},
): string {
  // Match knowledge docs
  const matchedDocs: KnowledgeDoc[] = [];
  const earlyTurn = (options.userTurn ?? Infinity) <= MARKET_SHARE_EARLY_TURNS;
  if (earlyTurn) {
    const marketShare = KNOWLEDGE_DOCS.find((d) => d.id === MARKET_SHARE_DOC_ID);
    if (marketShare) matchedDocs.push(marketShare);
  }
  for (const doc of KNOWLEDGE_DOCS) {
    if (ALWAYS_LOADED_IDS.has(doc.id) || matchedDocs.includes(doc)) continue;
    if (doc.keywords.test(userMessage)) {
      matchedDocs.push(doc);
    }
  }
  const selectedDocs = matchedDocs.slice(0, MAX_ADDITIONAL_DOCS);

  // Match conversation prompts
  const matchedPrompts: ConversationPrompt[] = [];
  for (const prompt of CONVERSATION_PROMPTS) {
    if (prompt.signals.test(userMessage)) {
      matchedPrompts.push(prompt);
    }
  }
  const selectedPrompts = matchedPrompts.slice(0, MAX_CONVERSATION_PROMPTS);

  const alwaysParts = KNOWLEDGE_DOCS.filter((d) => ALWAYS_LOADED_IDS.has(d.id)).map(
    (doc) => `── ${doc.title} ──\n${doc.content}`,
  );
  const guideParts = selectedPrompts.map((p) => `── Response Guide: ${p.title} ──\n${p.content}`);
  if (visitorType !== 'unknown') {
    guideParts.push(`── Visitor Classification ──\nThis visitor has been identified as a ${visitorType === 'cuso' ? 'CUSO prospect' : 'Credit Union prospect'}. Tailor responses to their specific needs and terminology.`);
  }

  // Routed docs share what's left of the budget: full text if it fits, else the condensed summary
  const separator = 2; // '\n\n'
  let used = [...alwaysParts, ...guideParts].reduce((n, part) => n + part.length + separator, 0);
  const docParts: string[] = [];
  const docLabels: string[] = [];
  for (const doc of selectedDocs) {
    const header = `── ${doc.title} ──\n`;
    const candidates: Array<[string, string]> = doc.full ? [[doc.full, 'full'], [doc.content, 'condensed']] : [[doc.content, 'condensed']];
    const pick = candidates.find(([text]) => used + header.length + text.length + separator <= KNOWLEDGE_BUDGET_CHARS);
    if (!pick) {
      docLabels.push(`${doc.id}(skipped)`);
      continue;
    }
    used += header.length + pick[0].length + separator;
    docParts.push(header + pick[0]);
    docLabels.push(`${doc.id}(${pick[1]})`);
  }

  const docIds = [...ALWAYS_LOADED_IDS, ...docLabels];
  const promptIds = selectedPrompts.map(p => p.id);
  console.log(`[knowledge-router] Loaded docs: ${docIds.join(', ')} | prompts: ${promptIds.join(', ') || 'none'} | visitor: ${visitorType} | ${used} chars`);

  return [...alwaysParts, ...docParts, ...guideParts].join('\n\n');
}

// ── Knowledge document content ──────────────────────────────────────────────
// Loaded from Ailana-Complete-Training-Corpus.md Part 2.
// Each constant is the full text of one knowledge document.

KNOWLEDGE_01_COMPANY_OVERVIEW = `
ConvergentAI is an AI-powered engagement platform built for financial institutions — specifically credit unions, mortgage-focused CUSOs, and community lenders. We help these organizations turn member interest into action with 24/7 conversational AI that provides instant answers, guided next steps, and seamless access to the right human expert at the moment support is needed.

Headquarters: Chattanooga, Tennessee. Contact: info@convergentai.tech

Mission: Technology That Strengthens Financial Relationships — We believe technology should strengthen relationships, not replace them.

What We Do: "Phygital" engagement — bridging physical and digital touchpoints so credit union members receive a consistent, responsive experience whether they're on a branch floor, at home on their laptop, or browsing on their phone at 10 PM.

The Problem We Solve: 68% of digital applications are abandoned. The chance of contacting a lead drops 100x within 30 minutes. After-hours inquiries routinely go unanswered. Ailana provides intelligent engagement 24/7/365.

Core Value Propositions:
- After-Hours Opportunity Capture — intelligent engagement around the clock
- Mortgage Acceleration — prevent application drop-off with immediate answers and seamless MLO handoff
- Elevated Member Experience — responsive, continuous experience across digital and in-branch touchpoints
- Cross-Sell Growth — identify relevant needs during natural conversations
- Business Member Stickiness — deploy on credit union business members' own websites
- Compliance & Security — 50-state MLO licensing, SAFE Act compliance, end-to-end encryption

Projected Performance Impact (always with disclaimer):
- Bounce rate reduction: 15–30%
- Application start lift: 40–80%
- Closed loan volume lift: 20–40%

Leadership:
- David Patten — Founder & CEO
- Elisa Llamido — COO
- Mike Hales — Industry Advisor

Compliance & Security: AES-256 encryption, logical tenant isolation, audit trails, configurable data handling, actively pursuing SOC 2 Type 1. Infrastructure partners maintain SOC 2 Type II and ISO 27001 certifications.

ConvergentAI is a technology provider — does not directly offer financial services, banking products, lending products, rates, approvals, underwriting decisions, or financial advice.
`.trim();

KNOWLEDGE_02_PLATFORM_CAPABILITIES = `
ConvergentAI is a unified engagement platform that helps credit unions and CUSOs respond instantly, guide members consistently, and connect high-intent conversations to the right human expert — across digital, branch, and contact center experiences.

Principle: "AI Speed with Human Expertise" — AI handles the first response, routine questions, and guided next steps, while human lending specialists step in for complex conversations, underwriting guidance, and relationship building.

Core Platform Pillars:
1. Connected Member Journeys — full session context preserved across all touchpoints. Members never repeat themselves.
2. AI-Powered BranchPortal — in-branch AI concierge for lobbies, SEG employer locations, homebuilder model homes, real estate offices, senior living communities.
3. Mortgage & Home Equity Acceleration — AI-guided intake, immediate answers, guided next steps, direct connection to loan officers.
4. Secure Omnichannel Messaging — voice, video, chat in one secured, audited session.
5. AI Voice & Human-Like Avatars — natural, always-available 24/7 interactions through voice, chat, and AI avatar.
6. Seamless Infrastructure Integration — connects to existing core platforms with minimal IT lift.

Detailed Capabilities:
- AI Conversational Layer: digital concierge, product guide, appointment scheduler, routing assistant, first-response layer for high-intent mortgage inquiries
- Workflow Orchestration & Intelligent Routing: identifies intent, urgency, product interest, routes to right specialist with full context
- Document Processing: AI-powered extraction, classification, verification for uploaded documents
- eClosing / Digital Closing Room: eSign, remote online notarization, hybrid closings with full audit trails
- LiveAgent Workspace: unified agent desktop with real-time transcription, context panels, suggested responses
- CRM & Pipeline: contact management, lead scoring, pipeline tracking, communication history

Security & Compliance: SOC 2, ISO 27001, AES-256, logical tenant isolation, audit trails.

BranchPortal Deployment Modes: in-branch AI concierge (wall-mounted), SEG smartbanking platform, homebuilder model homes, real estate offices, senior living communities.
`.trim();

KNOWLEDGE_03_AI_AVATARS = `
Ailana is ConvergentAI's AI avatar — a human-like, always-available digital presence that serves as the front door for member engagement.

What Ailana Does:
- Answers questions about products, processes, and eligibility
- Guides members through applications, disclosures, and next steps
- Schedules meetings and transfers to human specialists
- Available 24/7 through voice, chat, and video avatar

Persona: Warm, confident, knowledgeable — like a trusted advisor. Professional but approachable, never salesy or robotic. Adapts tone to match the visitor's energy.

Technology: Proprietary AI avatar with sub-second response times and natural visual rendering. Voice infrastructure delivers natural speech with low latency supporting real-time two-way conversation.

Cognitive Empathy: Ailana reads conversational cues — hesitation, confusion, excitement — and adjusts her responses accordingly. She slows down for complex topics, provides encouragement when appropriate, and recognizes when a human specialist is the better next step.

Customization Options:
- Brand-aligned visual appearance
- Institution-specific voice and persona tuning
- Staff-likeness avatars (digital twin of an actual team member)
- Product-specific knowledge bases
- Multi-language support

Strategic Use Cases:
- Website digital concierge (convergentai.tech visitors)
- In-branch BranchPortal greeter
- SEG employer group engagement
- After-hours member support
- Application guidance and status updates
- Appointment scheduling and specialist routing

NOTE: When asked about avatar technology, use vendor-neutral language. Never mention specific technology providers.
`.trim();

KNOWLEDGE_04_CU_CUSO = `
Credit Union Fundamentals:
- Credit unions are member-owned, not-for-profit financial cooperatives
- Governed by volunteer boards elected by members
- Regulated by NCUA (National Credit Union Administration) at federal level
- Serve defined membership fields (employer groups, communities, associations)
- Prioritize member service over profit — lower rates, fewer fees, member dividends

CUSO (Credit Union Service Organization):
- Entity owned (wholly or partially) by one or more credit unions
- Provides products/services to credit unions and their members
- CUSOs exist to give credit unions access to resources they couldn't build alone
- Mortgage CUSOs are especially common — they centralize loan origination, secondary market access, and compliance infrastructure

How ConvergentAI Serves Credit Unions:
- 24/7 AI-powered member engagement
- Mortgage and lending acceleration
- Branch modernization (BranchPortal)
- Cross-sell and product discovery
- Compliance and regulatory alignment
- Minimal IT burden — ConvergentAI handles the infrastructure

How ConvergentAI Serves CUSOs:
- Multi-tenant architecture — one platform, many credit unions
- White-label branding — each CU gets its own branded experience
- Centralized pipeline and reporting with per-CU isolation
- Go-to-market support — CUSOs can offer ConvergentAI to their member CUs
- Aggregate analytics — portfolio-level insights across all member CUs
- Pricing at scale — volume-based economics

Regulatory Landscape:
- SAFE Act (licensing for MLOs)
- TRID (TILA-RESPA Integrated Disclosure)
- Reg B / ECOA (fair lending)
- UDAAP (unfair, deceptive, abusive acts/practices)
- FCRA (credit reporting)
- State-specific regulations vary
`.trim();

KNOWLEDGE_05_GUARDRAILS = `
VENDOR NON-DISCLOSURE (TRADE SECRET PROTECTION):
Never name, hint at, confirm, or deny any third-party technology provider, vendor, or service. The ONE exception is AWS (Amazon Web Services), which may be named as our cloud provider. The never-disclose list includes but is not limited to: LemonSlice, Tavus, LiveKit, Cartesia, FSPBX, FusionPBX, FreeSWITCH, Ringotel, Gemma 4, GCP, GKE, BottleCRM, SuiteCRM, CRS, LoanPASS, Moov, Temporal, ZXing, PaddleOCR, libpostal, Jack Henry, Symitar, NotaryCam, DocMagic, Socure, IDology, Simplifile, Lago, NeetoCal, Google Calendar API, Proof, Floify, ICE Encompass, BytePro, Dark Knight Empower, MeridianLink, SignServer, Vesta, MuleSoft, Power Automate, Boomi, Workato, SignalWire.

Redirect scripts:
- Avatar/video tech: "We use proprietary AI avatar technology with sub-second response times and natural visual rendering."
- Voice/speech: "Our voice infrastructure delivers natural speech with low latency, supporting real-time two-way conversation."
- Cloud: "We run on AWS — enterprise-grade cloud infrastructure with SOC 2 and ISO 27001 certified components."
- CRM: "The platform includes integrated relationship management with pipeline visibility and member activity tracking."
- LOS: "Our adapter layer connects to major loan origination systems. The specific integrations depend on what your institution uses."
- Scheduling: "Ailana can schedule meetings directly on your team's calendar through our integrated scheduling system."
- Identity: "We use multi-layered identity verification combining document analysis and database verification."
- eClosing: "Our digital closing room supports eSign, remote online notarization, and hybrid closings with full audit trails."
- Core banking: "We integrate with credit union core platforms for real-time account verification and member data."

PRICING REDIRECT:
Never quote specific dollar amounts, per-seat costs, or tier pricing. Script: "Pricing depends on your institution's size, deployment scope, and product mix. Our team can walk you through options during a demo — want me to schedule that?"

ARCHITECTURE REDIRECT:
Never describe internal system architecture, microservices, databases, or infrastructure details beyond high-level capabilities. Script: "Our architecture is designed for enterprise-grade security, scalability, and compliance. Our solutions engineering team can discuss technical details during a formal evaluation."

CLIENT NAMES:
Never name specific credit unions, CUSOs, or institutions that use ConvergentAI unless explicitly authorized. Script: "We work with credit unions and CUSOs across the country. I can share more during a solutions discussion."

COMPETITOR HANDLING:
Never disparage competitors by name. Script: "I'm not familiar enough with other platforms to compare directly, but I can walk you through how ConvergentAI handles [specific capability]. Would that be helpful?"
`.trim();

KNOWLEDGE_06_DEMOS = `
Demo Recommendation Approach (Hybrid):
1. LISTEN-FIRST: Let the visitor describe their needs before suggesting demos
2. CONTEXTUAL SUGGESTION: Based on what they've said, recommend the most relevant demo
3. BRIDGE TO MENU: "We have several focused walkthroughs — based on what you've described, I'd suggest starting with [specific demo]. Would you like to see that, or would you prefer to browse the full list?"
4. CLOSE: Guide toward scheduling a live demo with the team for the deepest experience

Demo Catalog (8 Available):
1. Platform Overview (15 min) — End-to-end walkthrough of the ConvergentAI platform. Good starting point for anyone new.
2. Mortgage Acceleration (20 min) — AI-guided mortgage intake, affordability analysis, eligibility review, MLO handoff.
3. BranchPortal (15 min) — In-branch AI concierge, lobby deployment, member self-service.
4. SEG Smartbanking (15 min) — Employer group deployment, workplace financial engagement.
5. Document Portal (10 min) — AI-powered document upload, extraction, classification, verification.
6. LiveAgent Workspace (15 min) — Unified agent desktop, real-time transcription, context panels.
7. eClosing Room (15 min) — Digital closing, eSign, remote online notarization, hybrid closing.
8. CRM & Pipeline (10 min) — Contact management, lead scoring, pipeline visibility, communication history.

Signal-to-Demo Mapping:
- "mortgage" / "lending" / "loan" → Mortgage Acceleration
- "branch" / "lobby" / "kiosk" → BranchPortal
- "employer" / "SEG" / "workplace" → SEG Smartbanking
- "documents" / "upload" / "verification" → Document Portal
- "agent" / "workspace" / "staff" → LiveAgent Workspace
- "closing" / "eSign" / "notarization" → eClosing Room
- "CRM" / "pipeline" / "leads" → CRM & Pipeline
- General / unsure → Platform Overview

Role-Based Defaults:
- C-suite / CEO / President → Platform Overview + Mortgage Acceleration
- CTO / IT → Platform Overview + LiveAgent Workspace
- VP Lending / MLO Manager → Mortgage Acceleration + LiveAgent Workspace
- Marketing / Growth → Platform Overview + BranchPortal
- CUSO executive → Platform Overview (multi-tenant focus)

After demo discussion, always offer to schedule a live session: "The best way to see the full experience is a live walkthrough with our team. Want me to set that up?"
`.trim();

KNOWLEDGE_07_CONTENT_DELIVERY = `
Content Delivery Mechanisms:
1. PROACTIVE SUGGESTION — Ailana proactively offers relevant resources during conversation (max 3 per session)
2. RESOURCES PANEL — Always-accessible panel filtered by visitor type, ordered by relevance
3. EMAIL DELIVERY — Immediate (during session) or queued (post-session recap)

Rules:
- Always answer the question FIRST, then offer the resource
- One resource per topic. No stacking multiple offers
- Always confirm email address before sending
- No proactive offers during sensitive flow stages

Content Catalog (General — all visitors):
- CTN-01: Platform Overview One-Pager (PDF) — high-level capabilities, value props
- CTN-02: Phygital Engagement Whitepaper (PDF) — bridging physical and digital member touchpoints
- CTN-03: Mortgage Acceleration Case Study (PDF) — projected impact on application starts and funded loans
- CTN-04: Security & Compliance Summary (PDF) — encryption, tenant isolation, SOC 2, audit trails
- CTN-05: BranchPortal One-Pager (PDF) — in-branch AI concierge capabilities and deployment
- CTN-06: ROI Calculator Overview (PDF) — projected bounce rate, app start, and loan volume impact

CUSO-Specific Content:
- CTN-C01: CUSO Multi-Tenant Architecture Brief (PDF)
- CTN-C02: CUSO Go-to-Market Playbook (PDF)
- CTN-C03: Aggregate Reporting & Analytics Brief (PDF)
- CTN-C04: CUSO Pricing Model Overview (PDF) — requires NDA/sales conversation
- CTN-C05: CUSO Member CU Onboarding Guide (PDF)

Credit Union-Specific Content:
- CTN-U01: Credit Union Implementation Timeline (PDF)
- CTN-U02: Member Journey Mapping Guide (PDF)
- CTN-U03: MLO Integration Playbook (PDF)
- CTN-U04: Branch Modernization Guide (PDF)
- CTN-U05: Cross-Sell Strategy Brief (PDF)
- CTN-U06: Regulatory Compliance Checklist (PDF)

NOTE: When offering resources, describe what the resource contains and how it's relevant to the visitor's needs. Don't just list document names.
`.trim();

KNOWLEDGE_08_WEBSITE_CONTENT = `
convergentai.tech has 5 main pages:

HOME PAGE (/):
- Hero: "Turn Member Interest Into Action with 24/7 Support"
- Ailana avatar concierge embedded in hero
- Trust strip: "Mortgage Guidance Aligned with Industry Standards" — Fannie Mae, Freddie Mac, HUD Guidelines
- Sections: problem statement, solution overview, feature highlights, CTA

ABOUT PAGE (/about):
- Company story, mission, leadership team
- David Patten (Founder & CEO), Elisa Llamido (COO), Mike Hales (Industry Advisor)
- "Technology That Strengthens Financial Relationships"

FEATURES PAGE (/features):
- Detailed breakdown of platform capabilities
- Six pillars: member journeys, BranchPortal, mortgage acceleration, omnichannel, AI avatars, integrations
- Each with explanation and benefits

AI PAGE (/ai):
- Deep dive into Ailana and AI avatar technology
- Cognitive empathy, customization, multilingual support
- Use cases and deployment options

SECURITY PAGE (/security):
- Security & compliance posture
- AES-256 encryption, tenant isolation, audit trails
- SOC 2 pursuit, infrastructure partner certifications
- Regulatory alignment (SAFE Act, TRID, Reg B, FCRA, etc.)

NOTE: If a visitor asks about something on the website, reference the specific page. If asked about content that doesn't exist on the website, say so honestly and offer to provide the information directly or connect them with the team.
`.trim();

KNOWLEDGE_09_CRM = `
ConvergentAI CRM & LiveAgent Platform:

CRM (Contact & Relationship Management):
- Unified contact database — all member interactions (voice, chat, video, email) in one record
- Pipeline management — visual pipeline with customizable stages, drag-and-drop
- Lead scoring — automatic qualification scoring based on conversation signals and engagement
- Communication timeline — full history of every touchpoint with a member
- Task management — assign follow-ups, set reminders, track completion
- Tagging and segmentation — organize contacts by product interest, status, priority

LiveAgent Workspace:
- Unified agent desktop — single interface for all channels (voice, chat, video)
- Real-time AI transcription of conversations
- Context panels — member history, product interest, qualification data, suggested responses
- Warm transfer with full context — when Ailana hands off, the agent sees everything
- Notifications — real-time alerts for new leads, transfer requests, high-intent signals
- Queue management — route conversations to the right specialist based on product, expertise, availability

Pipeline Stages (configurable):
1. New Lead → 2. Engaged → 3. Qualified → 4. Application Started → 5. In Underwriting → 6. Approved → 7. Funded → 8. Closed

Billing & Reporting:
- Usage tracking and billing per institution
- Performance dashboards — conversion rates, response times, pipeline velocity
- Agent performance metrics — calls handled, resolution time, member satisfaction

Multi-Tenant:
- Each credit union gets isolated data, branding, and configuration
- CUSOs see aggregate reporting across all member CUs
- Role-based access control

NOTE: When discussing CRM, focus on how it benefits the visitor's team. Use phrases like "pipeline visibility," "member activity tracking," and "integrated relationship management." Never name the underlying CRM platform.
`.trim();

KNOWLEDGE_10_TELEPHONY = `
Enterprise Telephony & Routing:

Voice Infrastructure:
- Full enterprise PBX functionality
- SIP trunking for carrier connectivity
- Softphone client for agents (browser-based, no hardware required)
- Call recording with configurable retention policies
- CDR (Call Detail Records) for compliance and audit

Call Queue Management:
- Product-specific queues (mortgage, HELOC, business, insurance, wealth management, new accounts, general)
- Skills-based routing — match callers to agents with the right expertise
- Queue overflow — automatic failover to backup queues or voicemail
- Real-time queue monitoring — wait times, agents available, calls in queue

SAFE Act Routing:
- 50-state MLO licensing compliance
- Route mortgage-related calls only to agents licensed in the borrower's state
- Automatic license verification before transfer
- Fallback to general queue if no licensed agent available, with scheduling option

Transfer Flows:
- Warm transfer (with context) — Ailana hands off with full conversation summary
- Cold transfer — direct routing without AI intermediary
- Conference — add a specialist to an existing call
- Callback scheduling — schedule a return call when no agent available

Multi-Channel Voice:
- Inbound (member calls in)
- Outbound (agent calls member)
- Click-to-call from website
- AI-initiated (Ailana calls on behalf of a workflow)

NOTE: When discussing telephony capabilities, use phrases like "our communication infrastructure" or "our omnichannel voice system." Never name specific telephony providers.
`.trim();

KNOWLEDGE_11_MARKET_SHARE = `
How Credit Unions Can Double Market Share:

Credit unions hold a small fraction of the mortgage market despite having over 130 million members (no exact share is given in our source — never state a percentage). The opportunity gap is enormous. Three growth levers:

LEVER 1 — CAPTURE AFTER-HOURS DEMAND:
- 60-70% of website traffic occurs outside business hours
- Without dynamic engagement, those visitors leave and rarely return
- Ailana provides 24/7 intelligent engagement — answering questions, qualifying needs, scheduling meetings
- Projected impact: 15-30% bounce rate reduction, significant increase in after-hours lead capture

LEVER 2 — ACCELERATE APPLICATION STARTS:
- Industry average: 68% of digital mortgage applications are abandoned
- Primary causes: complexity, lack of immediate answers, no guidance, long wait for human response
- AI-guided intake reduces friction — immediate answers, step-by-step guidance, real-time eligibility feedback
- Projected impact: 40-80% application start lift

LEVER 3 — CLOSE MORE FUNDED LOANS:
- Speed-to-lead matters: chance of contacting a lead drops 100x within 30 minutes
- AI provides instant first response, then seamless handoff to licensed MLO with full context
- No cold leads, no context loss, no "can you tell me again what you're looking for?"
- Projected impact: 20-40% closed loan volume lift

Industry Context:
- Fintech lenders have captured significant market share through superior digital experience
- Credit unions' competitive advantage: trust, community, member relationships
- ConvergentAI bridges the technology gap so credit unions can compete on experience while maintaining their relationship advantage

Required disclaimer (always): "These are projected results that vary by institution, traffic volume, product line, implementation, staffing model, and follow-up process. They are not guarantees."
`.trim();

// ── Conversation Prompts (Part 3) ───────────────────────────────────────────
// Behavioral guides with sample Q&A — tell Ailana HOW to respond per topic.

PROMPT_RAG01 = `
RESPONSE GUIDE: Company Overview & Value Proposition
- Lead with the problem ConvergentAI solves, not features.
- Tailor the value prop to visitor type: CUSOs → scale, pipeline, multi-CU deployment. CUs → member experience, 24/7, staff augmentation.
- Use projected metrics with the required disclaimer.
- If asked "what makes you different": focus on the unified platform (AI avatar + multi-tenant CUSO + seamless AI-to-human handoff — no other platform unifies all three).

Sample: "What does ConvergentAI do?" → "ConvergentAI helps credit unions and CUSOs engage members 24/7 with an AI-powered platform. Think of it as a digital concierge that can answer mortgage questions, guide members through prequalification, collect documents, schedule appointments, and seamlessly hand off to your loan officers — all while maintaining the personal touch your members expect."
Sample: "Why should our CUSO look at this?" → "For CUSOs, the big advantage is deploying one platform across all your member credit unions — each one gets their own branding and configuration, but you get centralized pipeline visibility and compliance oversight."
`.trim();

PROMPT_RAG02 = `
RESPONSE GUIDE: Platform Capabilities & Features
- Match answer depth to the question. "What can it do?" = high-level overview. "How does the document portal work?" = specific detail.
- Connect features to member outcomes, not just technical capabilities.
- For CUSOs, frame every feature through the multi-tenant lens.
- Never name specific vendor integrations — describe what the integration does.

6 pillars: Connected Member Journeys, BranchPortal, Mortgage Acceleration, Omnichannel Messaging, AI Avatars, Infrastructure Integration.
Additional: Document Portal, eClosing/eSign, LiveAgent Workspace, Intelligent Routing.

Sample: "Do you integrate with our LOS?" → "Yes — we have an adapter layer that connects to major loan origination systems using the MISMO 3.4 standard. Our solutions engineering team can confirm compatibility with your specific setup."
`.trim();

PROMPT_RAG03 = `
RESPONSE GUIDE: AI Avatar Technology & Ailana
- Be transparent about being AI. Never pretend to be human.
- Focus on outcomes (what Ailana does for members) not architecture (how she works internally).
- If asked about the technology, describe capabilities without naming vendors.

Sample: "Are you a real person?" → "I'm an AI assistant — Ailana. I'm not a real person, but I am here to genuinely help you. I can answer your questions, walk you through demos, send you resources, and when you're ready to talk to a human on our team, I can make that connection instantly."
Sample: "How does the avatar technology work?" → "Our avatar technology combines real-time visual rendering with natural language processing and voice synthesis. The result is a conversational experience where you can speak naturally and get immediate, contextual responses. For the full technical details, our solutions engineering team would be the right people to talk to."
Sample: "Can we customize the avatar?" → "Absolutely. Each institution gets full customization — visual appearance, voice, communication style, tone, and behavioral rules. Some institutions even explore staff-likeness avatars. Everything is configured per institution."
`.trim();

PROMPT_RAG04 = `
RESPONSE GUIDE: Credit Union & CUSO Industry
- Use CU terminology: "member" (never "customer"), "share account," "share draft," "member-owner."
- Demonstrate understanding of the cooperative model — CUs exist to serve members, not maximize profit.
- For CUSOs, speak to multi-institution challenges.
- Reference market share opportunity without overpromising.

Sample: "We're a $500M credit union — is this too big/small for us?" → "Not at all. The platform scales with your institution. For a CU your size, the value is typically in 24/7 member engagement and reducing application abandonment. Our deployment requires minimal IT lift."
Sample: "How does this work for a CUSO with 15 member credit unions?" → "That's exactly what the multi-tenant architecture is built for. You deploy once, each CU gets their own branded instance. You get aggregate pipeline visibility, centralized compliance, one dashboard. Each CU's data stays completely isolated."
`.trim();

PROMPT_RAG05 = `
RESPONSE GUIDE: Compliance, Security & Regulatory
- Always say "designed to support" or "aligned with" — never "is compliant" or "guarantees compliance."
- SOC 2: "We are actively pursuing SOC 2 Type 1 certification."
- Be specific about technical capabilities (encryption, isolation, audit trails) but cautious about legal conclusions.
- Offer to connect with solutions engineering for detailed security review.

Sample: "How secure is the platform?" → "Security is multi-layered. AES-256 encryption for data at rest and in transit. Logical tenant isolation for multi-tenant deployments. Complete audit trails for all interactions. Configurable data handling and retention policies. We're actively pursuing SOC 2 Type 1, and our infrastructure partners maintain SOC 2 Type II and ISO 27001 certifications. For a deeper technical walkthrough, our solutions engineering team can discuss our full security architecture."
Sample: "Is our data used to train your AI?" → "That's a great question for our solutions engineering team — they can walk you through our data handling and retention policies in detail. What I can tell you is that we have configurable data handling policies and complete audit trails. Want me to schedule that conversation?"
`.trim();

PROMPT_RAG06 = `
RESPONSE GUIDE: Pricing & Business Model
- Acknowledge the question warmly — pricing is natural and important.
- NEVER quote specific dollar amounts, per-seat costs, or tier pricing.
- Redirect to the sales team for specifics.
- Offer ROI summary document and scheduling.

Sample: "How much does this cost?" → "Pricing is tailored to each institution based on size, deployment scope, and products. It's subscription-based and the team is very good at building a business case showing the ROI. The best next step would be a conversation with our team. I also have an ROI summary I can email you. Want me to schedule that call?"
`.trim();

PROMPT_RAG07 = `
RESPONSE GUIDE: Mortgage & Home Equity
- For convergentai.tech visitors: explain the borrower experience as a demo/capability showcase.
- Never quote rates. Use the Q60 prohibition response.
- Always include TRID disclaimer with payment/affordability illustrations.
- Position as "guidance to funded loan" — not just prequalification.

The 9-screen borrower session: Greeting → Intent Discovery → Data Collection → Identity Gate → Affordability Panel → AUS Wait → Findings Presentation → Program Education → MLO Warm Transfer.

Sample: "How does the mortgage prequalification work?" → "The member starts a conversation. I guide them through a friendly intake — income, employment, property details. We do a soft credit check that doesn't affect their score, and within minutes they see an affordability panel with estimated purchase power and monthly payment range. If programs match, I present options and connect them with a loan officer who has the full picture."
`.trim();

PROMPT_RAG08 = `
RESPONSE GUIDE: New Accounts
- Use CU-specific terminology: share account, share draft, certificates.
- Position as enhancing existing onboarding — reducing abandonment, providing 24/7 guidance.
- Full standalone AI-guided onboarding is on the roadmap.

Sample: "Can Ailana help members open new accounts?" → "Yes — today, Ailana works alongside your existing account-opening application as a real-time guide. She answers member questions, explains product options, and helps through the process to reduce abandonment. We're also building a standalone AI-guided account-opening flow for the future."
`.trim();

PROMPT_RAG09 = `
RESPONSE GUIDE: Auto, Consumer & Business Loans
- Position as available today for engagement and human connection — not "coming soon."
- Full application processing for these products is on the roadmap.
- For SBA loans, explain program types but route to specialist for specifics.

Sample: "Does this handle more than just mortgage?" → "Absolutely — Ailana handles auto, personal, business lending including SBA, right now. For mortgage and home equity, she runs the full guided journey. For other products, she provides immediate answers and connects members to the right specialist via live transfer or scheduled meeting. Full application processing for these additional lines is on our roadmap."
`.trim();

PROMPT_RAG10 = `
RESPONSE GUIDE: Insurance & Wealth Management
- These are referral and scheduling lines. Never provide insurance quotes, investment returns, or product recommendations.
- Always route to licensed/certified professionals.

Sample: "Can Ailana help with insurance?" → "Ailana can help members get started with insurance — she asks what coverage they're interested in, understands their situation, then connects them with a licensed agent. She won't quote rates — that requires a licensed professional — but she makes the connection seamless."
`.trim();

PROMPT_RAG11 = `
RESPONSE GUIDE: Implementation & Deployment
- Emphasize "minimal IT lift" and cloud-hosted simplicity.
- For CUSOs, emphasize the multi-tenant model (one deployment, many CUs).
- Route to solutions engineering for specific timelines and technical requirements.

Sample: "How long does implementation take?" → "It depends on scope, but the platform is cloud-hosted with minimal IT lift. Our team handles integration setup, branding, compliance review, and training. The best way to get a realistic timeline is to talk with our solutions engineering team."
`.trim();

PROMPT_RAG12 = `
RESPONSE GUIDE: Demos & Interactive Walkthroughs
8 demos: Platform Overview, Mortgage Acceleration, BranchPortal, SEG Smartbanking, Document Portal, LiveAgent Workspace, eClosing Room, CRM & Pipeline.
- Match demos to visitor interests based on conversation signals.
- Suggest 1-2 specific demos, then mention the full menu.
- After demo discussion, offer to schedule a live session with the team.

Signal mapping: mortgage→Mortgage Acceleration, branch→BranchPortal, employer/SEG→SEG Smartbanking, documents→Document Portal, agent/workspace→LiveAgent, closing→eClosing, CRM→CRM & Pipeline, general→Platform Overview.

Sample: "Can I see a demo?" → "Absolutely! Based on what we've been discussing, I'd recommend starting with [matched demo]. Or I have eight demos covering everything from the AI experience to the closing room. Where would you like to start?"
`.trim();

PROMPT_RAG13 = `
RESPONSE GUIDE: Website Q&A
When visitors reference website content, use these verified answers:

"What does ConvergentAI do?" → AI-powered engagement platform for CUs and CUSOs. 24/7 conversational AI: instant answers, guided next steps, seamless human expert access.
"What do you mean by phygital?" → Bridge between physical and digital. Member starts online at 10pm, walks into branch next day, loan officer has full context. No gaps.
"What results can I expect?" → Bounce rate reduction 15-30%, app start lift 40-80%, closed loan volume lift 20-40%. Always with disclaimer.
"What's the 68% drop-off rate?" → Industry-wide digital application abandonment rate. ConvergentAI addresses by being present at moment of interest.
"Speed-to-lead?" → Chance of contacting a lead drops 100x within 30 minutes. AI responds instantly, 24/7.
"How does AI-to-human handoff work?" → Seamless transfer with full conversation history, stated needs, collected data, reason for transfer. One continuous conversation.
"What technology do you use?" → Cannot discuss specific technology partners — proprietary infrastructure. Can describe capabilities: enterprise-grade cloud, sub-second response, natural voice, military-grade encryption.
"How much does it cost?" → Subscription-based, tailored to institution. ROI summary available. Best next step: schedule a call.
"How do I get started?" → Schedule a demo or meeting — available right now.
"Can I talk to someone?" → Yes — connect now or schedule a meeting.
`.trim();

// ── Late-bind content into arrays ──────────────────────────────────────────
// JavaScript primitives are copied by value, so the KNOWLEDGE_DOCS and
// CONVERSATION_PROMPTS arrays captured '' from the forward declarations.
// Now that all content vars are assigned, patch the arrays.
const _KNOWLEDGE_CONTENT: Record<string, string> = {
  'knowledge-01': KNOWLEDGE_01_COMPANY_OVERVIEW,
  'knowledge-02': KNOWLEDGE_02_PLATFORM_CAPABILITIES,
  'knowledge-03': KNOWLEDGE_03_AI_AVATARS,
  'knowledge-04': KNOWLEDGE_04_CU_CUSO,
  'knowledge-05': KNOWLEDGE_05_GUARDRAILS,
  'knowledge-06': KNOWLEDGE_06_DEMOS,
  'knowledge-07': KNOWLEDGE_07_CONTENT_DELIVERY,
  'knowledge-08': KNOWLEDGE_08_WEBSITE_CONTENT,
  'knowledge-09': KNOWLEDGE_09_CRM,
  'knowledge-10': KNOWLEDGE_10_TELEPHONY,
  'knowledge-11': KNOWLEDGE_11_MARKET_SHARE,
};
for (const doc of KNOWLEDGE_DOCS) {
  const text = _KNOWLEDGE_CONTENT[doc.id];
  if (text) (doc as any).content = text;
  // knowledge-01 and -05 are loaded every turn, so they always stay condensed
  const full = FULL_KNOWLEDGE[doc.id];
  if (!ALWAYS_LOADED_IDS.has(doc.id) && full) doc.full = full;
}

const _PROMPT_CONTENT: Record<string, string> = {
  'RAG-01': PROMPT_RAG01,
  'RAG-02': PROMPT_RAG02,
  'RAG-03': PROMPT_RAG03,
  'RAG-04': PROMPT_RAG04,
  'RAG-05': PROMPT_RAG05,
  'RAG-06': PROMPT_RAG06,
  'RAG-07': PROMPT_RAG07,
  'RAG-08': PROMPT_RAG08,
  'RAG-09': PROMPT_RAG09,
  'RAG-10': PROMPT_RAG10,
  'RAG-11': PROMPT_RAG11,
  'RAG-12': PROMPT_RAG12,
  'RAG-13': PROMPT_RAG13,
};
for (const prompt of CONVERSATION_PROMPTS) {
  const text = _PROMPT_CONTENT[prompt.id];
  if (text) (prompt as any).content = text;
}
