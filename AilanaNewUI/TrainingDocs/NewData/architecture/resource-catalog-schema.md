# ConvergentAI — Resource Catalog Schema & Multi-Format Support
## Implementation Specification for `/public/resources/` and `content-catalog.ts`

---

## Resource File Structure

```
/public/resources/
├── general/
│   ├── phygital-imperative.pdf            # CTN-01
│   ├── platform-overview.pdf              # CTN-02
│   ├── compliance-security-summary.pdf    # CTN-03
│   ├── roi-impact-summary.pdf             # CTN-04
│   ├── eclosing-overview.pdf              # CTN-05
│   └── integration-capabilities.pdf       # CTN-06
├── cuso/
│   ├── cuso-deployment-model.pdf          # CTN-C01
│   ├── cuso-pipeline-reporting.pdf        # CTN-C02
│   ├── cuso-go-to-market.pdf              # CTN-C03
│   ├── cuso-pricing-roi.pdf               # CTN-C04
│   └── cuso-administration.pdf            # CTN-C05
├── credit-union/
│   ├── member-journey-walkthrough.pdf     # CTN-U01
│   ├── branchportal-deployment.pdf        # CTN-U02
│   ├── member-onboarding.pdf              # CTN-U03
│   ├── mlo-staff-integration.pdf          # CTN-U04
│   ├── core-integration-summary.pdf       # CTN-U05
│   └── security-data-privacy.pdf          # CTN-U06
├── media/
│   ├── platform-overview-video.mp4        # CTN-M01
│   ├── ailana-demo-reel.mp4              # CTN-M02
│   ├── branchportal-walkthrough.mp4      # CTN-M03
│   ├── document-portal-demo.mp4          # CTN-M04
│   └── eclosing-demo.mp4                 # CTN-M05
└── whitepapers/
    ├── phygital-imperative-full.pdf       # CTN-W01 (full whitepaper)
    ├── cu-mortgage-market-share.pdf       # CTN-W02
    └── ai-governance-framework.pdf        # CTN-W03
```

---

## TypeScript Schema: `content-catalog.ts`

```typescript
// Resource format types
type ResourceFormat = 'pdf' | 'pdf-onepager' | 'pdf-whitepaper' | 'video' | 'interactive' | 'slides';

// Audience targeting
type AudienceType = 'all' | 'cuso' | 'credit-union';

// Visitor type for filtering
type VisitorType = 'cuso' | 'credit_union' | 'unknown';

// Delivery methods supported per format
type DeliveryMethod = 'view-inline' | 'view-newtab' | 'email' | 'download' | 'qr-code' | 'stream';

interface ResourceItem {
  id: string;                          // e.g. "CTN-01", "CTN-C01", "CTN-M01"
  title: string;                       // Display title
  description: string;                 // One-line description (plain language)
  format: ResourceFormat;              // File format category
  mimeType: string;                    // MIME type for delivery
  fileExtension: string;               // .pdf, .mp4, etc.
  url: string;                         // Path to file in /public/resources/
  thumbnailUrl?: string;               // Optional thumbnail for media/whitepapers
  audience: AudienceType;              // Who this content is for
  category: 'general' | 'cuso' | 'credit-union' | 'media' | 'whitepaper';
  deliveryMethods: DeliveryMethod[];   // Supported delivery actions
  fileSizeBytes?: number;              // File size (for download estimates)
  durationSeconds?: number;            // Duration for video/audio resources
  triggerSignals: string[];            // Conversation signals that suggest this resource
  panelPriority: {                     // Position in resources panel by visitor type
    cuso: number | null;               // null = hidden from this visitor type
    credit_union: number | null;
    unknown: number | null;
  };
  proactiveOffer: {                    // Proactive suggestion configuration
    enabled: boolean;
    visitorTypes: VisitorType[];       // Which visitor types trigger this offer
    script: string;                    // Ailana's offer script text
  };
  metadata: {
    version: string;                   // Document version
    lastUpdated: string;               // ISO date
    author: string;
    pageCount?: number;                // For PDFs
    status: 'available' | 'placeholder' | 'roadmap';
  };
}

// Full catalog
const contentCatalog: ResourceItem[] = [

  // === GENERAL CONTENT (All Visitors) ===

  {
    id: "CTN-01",
    title: "The Phygital Imperative",
    description: "How credit unions bridge digital and in-person member service to build lasting relationships",
    format: "pdf-whitepaper",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/general/phygital-imperative.pdf",
    thumbnailUrl: "/resources/thumbnails/phygital-imperative.jpg",
    audience: "all",
    category: "general",
    deliveryMethods: ["view-inline", "email", "download", "qr-code"],
    triggerSignals: ["24/7 engagement", "after-hours", "digital strategy", "phygital", "bridge digital"],
    panelPriority: { cuso: null, credit_union: null, unknown: 1 },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso", "credit_union", "unknown"],
      script: "We have a whitepaper that covers exactly this — how credit unions are bridging the gap between digital and in-person member service. Want me to send it to your email?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 12, status: "placeholder" }
  },

  {
    id: "CTN-02",
    title: "Platform Overview",
    description: "Complete platform capabilities — AI avatar, Document Portal, LiveAgent, eClosing, integrations",
    format: "pdf-onepager",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/general/platform-overview.pdf",
    audience: "all",
    category: "general",
    deliveryMethods: ["view-inline", "email", "download", "qr-code"],
    triggerSignals: ["platform capabilities", "what do you offer", "full platform", "features", "overview"],
    panelPriority: { cuso: 4, credit_union: 3, unknown: 2 },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso", "credit_union", "unknown"],
      script: "I can send you a one-pager that covers the full platform — all the components and how they connect. Want that in your inbox?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 2, status: "placeholder" }
  },

  {
    id: "CTN-03",
    title: "Compliance & Security Summary",
    description: "SAFE Act, TRID, Reg B alignment; AES-256 encryption; audit trails; SOC 2 pursuit; AI governance",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/general/compliance-security-summary.pdf",
    audience: "all",
    category: "general",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["compliance", "SAFE Act", "regulations", "security", "TRID", "audit", "SOC 2"],
    panelPriority: { cuso: 5, credit_union: 4, unknown: 3 },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso", "credit_union", "unknown"],
      script: "I can send you a summary of how our platform handles regulatory compliance — SAFE Act, TRID, audit trails, the full picture. Want me to email that over?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 6, status: "placeholder" }
  },

  {
    id: "CTN-04",
    title: "ROI & Impact Summary",
    description: "Projected outcomes (bounce rate, app starts, closed loans) with disclaimers",
    format: "pdf-onepager",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/general/roi-impact-summary.pdf",
    audience: "all",
    category: "general",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["ROI", "metrics", "business case", "results", "outcomes", "impact"],
    panelPriority: { cuso: 6, credit_union: 7, unknown: 4 },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso", "credit_union", "unknown"],
      script: "We have a summary of projected outcomes and the business case — want me to send that over?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 2, status: "placeholder" }
  },

  {
    id: "CTN-05",
    title: "eClosing Overview",
    description: "Digital closing room capabilities — eSign, RON, hybrid close, disclosure delivery",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/general/eclosing-overview.pdf",
    audience: "all",
    category: "general",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["eClosing", "digital closing", "eSign", "RON", "closing room"],
    panelPriority: { cuso: 7, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso", "credit_union", "unknown"],
      script: "I can send you an overview of how our digital closing room works — eSign, RON, the full workflow. Want me to email it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 4, status: "placeholder" }
  },

  {
    id: "CTN-06",
    title: "Integration Capabilities",
    description: "LOS adapter architecture, CRM integration, core-agnostic design (no vendor names)",
    format: "pdf-onepager",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/general/integration-capabilities.pdf",
    audience: "all",
    category: "general",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["integration", "LOS", "existing systems", "CRM", "connect"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso", "credit_union", "unknown"],
      script: "I can send you a summary of our integration architecture — how we connect with existing loan origination systems and core platforms. Want me to email that?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 2, status: "placeholder" }
  },

  // === CUSO-SPECIFIC CONTENT ===

  {
    id: "CTN-C01",
    title: "CUSO Deployment & Multi-Tenant Model",
    description: "How one platform deployment serves multiple CU brands — architecture, isolation, branding, configuration",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/cuso/cuso-deployment-model.pdf",
    audience: "cuso",
    category: "cuso",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["deploying across", "member credit unions", "multi-tenant", "multiple CUs", "centralized"],
    panelPriority: { cuso: 1, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso"],
      script: "Since you're evaluating this for your member credit unions, I have a document that shows how the multi-tenant deployment works — each CU gets its own branding and configuration while you manage the pipeline centrally. Want me to send that over?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 8, status: "placeholder" }
  },

  {
    id: "CTN-C02",
    title: "CUSO Pipeline & Reporting Guide",
    description: "Aggregate pipeline visibility across member CUs, per-CU data isolation, portfolio-level analytics",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/cuso/cuso-pipeline-reporting.pdf",
    audience: "cuso",
    category: "cuso",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["pipeline visibility", "reporting across", "aggregate", "portfolio", "analytics"],
    panelPriority: { cuso: 2, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso"],
      script: "We have a guide showing how CUSOs get aggregate pipeline visibility while each credit union sees only their own data. Want me to email that?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 6, status: "placeholder" }
  },

  {
    id: "CTN-C03",
    title: "CUSO Go-to-Market Playbook",
    description: "How to introduce the platform to member credit unions — phased rollout, training, adoption strategies",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/cuso/cuso-go-to-market.pdf",
    audience: "cuso",
    category: "cuso",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["rolling out", "introduce to CUs", "adoption", "training", "change management"],
    panelPriority: { cuso: 3, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso"],
      script: "I can send you a playbook we put together for how CUSOs introduce the platform to their member credit unions — phased rollout, training, change management. Want it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 10, status: "placeholder" }
  },

  {
    id: "CTN-C04",
    title: "CUSO Pricing & ROI Model",
    description: "Multi-CU economics — shared infrastructure, per-CU licensing, volume benefits, 3X production case",
    format: "pdf-onepager",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/cuso/cuso-pricing-roi.pdf",
    audience: "cuso",
    category: "cuso",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["economics", "pricing for multiple", "cost per CU", "volume", "licensing"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso"],
      script: "I have a document that shows how the economics work at the CUSO level — shared infrastructure costs, per-CU licensing, volume benefits. Want me to send that?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 2, status: "placeholder" }
  },

  {
    id: "CTN-C05",
    title: "CUSO Administration Overview",
    description: "Governance model — what the CUSO manages centrally vs. what each CU controls independently",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/cuso/cuso-administration.pdf",
    audience: "cuso",
    category: "cuso",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["governance", "who controls", "admin", "CUSO vs CU control", "configuration"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso"],
      script: "I have an overview that breaks down exactly what your team manages at the CUSO level versus what each credit union controls on their own. Want me to email it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 4, status: "placeholder" }
  },

  // === CREDIT UNION-SPECIFIC CONTENT ===

  {
    id: "CTN-U01",
    title: "Member Journey Walkthrough",
    description: "Visual walkthrough of the member experience from first question to funded loan",
    format: "interactive",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/credit-union/member-journey-walkthrough.pdf",
    audience: "credit-union",
    category: "credit-union",
    deliveryMethods: ["view-inline", "view-newtab", "email", "download"],
    triggerSignals: ["member experience", "mortgage process", "borrower journey", "how it works for members"],
    panelPriority: { cuso: null, credit_union: 1, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["credit_union"],
      script: "I have a visual walkthrough of the member experience from first question to funded loan. Want me to email it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 8, status: "placeholder" }
  },

  {
    id: "CTN-U02",
    title: "BranchPortal Deployment Guide",
    description: "In-branch AI concierge — hardware, setup, member experience, SEG extension",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/credit-union/branchportal-deployment.pdf",
    audience: "credit-union",
    category: "credit-union",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["BranchPortal", "in-branch", "lobby", "branch deployment", "kiosk"],
    panelPriority: { cuso: null, credit_union: 2, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["credit_union"],
      script: "If you're thinking about how this works in your branches, I have a guide that walks through the BranchPortal deployment — the hardware, the member experience, how it extends your team's reach. Want me to send it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 6, status: "placeholder" }
  },

  {
    id: "CTN-U03",
    title: "Member Onboarding Guide",
    description: "AI-guided membership opening — eligibility, identity, product selection, funding",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/credit-union/member-onboarding.pdf",
    audience: "credit-union",
    category: "credit-union",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["member onboarding", "account opening", "new member", "membership"],
    panelPriority: { cuso: null, credit_union: 6, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["credit_union"],
      script: "We have a guide that shows how the AI-guided membership opening works — from eligibility through funding. Want it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 6, status: "placeholder" }
  },

  {
    id: "CTN-U04",
    title: "MLO & Staff Integration Guide",
    description: "How Ailana works alongside loan officers — warm transfers, session context, attribution, staffing impact",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/credit-union/mlo-staff-integration.pdf",
    audience: "credit-union",
    category: "credit-union",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["staffing", "MLO", "loan officers", "team", "warm transfer", "attribution"],
    panelPriority: { cuso: null, credit_union: 5, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["credit_union"],
      script: "A lot of credit unions ask about how this fits with their existing loan officers. I have a guide that covers exactly that — how Ailana handles the warm transfer, what context your MLO sees, how attribution works. Want me to email it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 4, status: "placeholder" }
  },

  {
    id: "CTN-U05",
    title: "Core Integration Summary",
    description: "How the platform integrates with credit union core systems — account verification, real-time data",
    format: "pdf-onepager",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/credit-union/core-integration-summary.pdf",
    audience: "credit-union",
    category: "credit-union",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["core system", "integration", "Symitar", "core banking", "data connection"],
    panelPriority: { cuso: null, credit_union: 8, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["credit_union"],
      script: "I have a summary of how we integrate with credit union core platforms — account verification, real-time data, the technical approach. Want me to email it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 2, status: "placeholder" }
  },

  {
    id: "CTN-U06",
    title: "Security & Data Privacy Overview",
    description: "Member data protection, encryption, row-level isolation, regulatory compliance for CU boards",
    format: "pdf",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/credit-union/security-data-privacy.pdf",
    audience: "credit-union",
    category: "credit-union",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["security", "data privacy", "encryption", "member data", "board presentation"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["credit_union"],
      script: "We have a detailed overview of our security architecture — encryption, data isolation, member privacy protections. Want me to send it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 6, status: "placeholder" }
  },

  // === MEDIA RESOURCES (New Category) ===

  {
    id: "CTN-M01",
    title: "Platform Overview Video",
    description: "2-minute narrated overview of the full ConvergentAI platform and member experience",
    format: "video",
    mimeType: "video/mp4",
    fileExtension: ".mp4",
    url: "/resources/media/platform-overview-video.mp4",
    thumbnailUrl: "/resources/thumbnails/platform-overview-video.jpg",
    audience: "all",
    category: "media",
    deliveryMethods: ["stream", "email", "download"],
    durationSeconds: 120,
    triggerSignals: ["see the platform", "show me how it works", "video", "quick overview"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso", "credit_union", "unknown"],
      script: "I have a short video that shows the full platform in action — it's about two minutes. Want me to play it, or would you rather I email you the link?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", status: "placeholder" }
  },

  {
    id: "CTN-M02",
    title: "Ailana Demo Reel",
    description: "Compilation of Ailana interacting with members across mortgage discovery, branch, and phone channels",
    format: "video",
    mimeType: "video/mp4",
    fileExtension: ".mp4",
    url: "/resources/media/ailana-demo-reel.mp4",
    thumbnailUrl: "/resources/thumbnails/ailana-demo-reel.jpg",
    audience: "all",
    category: "media",
    deliveryMethods: ["stream", "email"],
    durationSeconds: 180,
    triggerSignals: ["see Ailana", "demo of the AI", "avatar in action", "what does she look like"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: false,
      visitorTypes: [],
      script: ""
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", status: "placeholder" }
  },

  {
    id: "CTN-M03",
    title: "BranchPortal Walkthrough",
    description: "Video tour of the in-branch BranchPortal experience from member greeting to staff routing",
    format: "video",
    mimeType: "video/mp4",
    fileExtension: ".mp4",
    url: "/resources/media/branchportal-walkthrough.mp4",
    thumbnailUrl: "/resources/thumbnails/branchportal-walkthrough.jpg",
    audience: "credit-union",
    category: "media",
    deliveryMethods: ["stream", "email"],
    durationSeconds: 120,
    triggerSignals: ["see BranchPortal", "branch video", "in-branch demo"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: false,
      visitorTypes: ["credit_union"],
      script: "I have a short video walkthrough of the BranchPortal experience — want me to play it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", status: "placeholder" }
  },

  // === WHITEPAPERS (Extended Content) ===

  {
    id: "CTN-W01",
    title: "The Phygital Imperative — Full Whitepaper",
    description: "Complete research paper on bridging digital and in-person financial services for credit unions",
    format: "pdf-whitepaper",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/whitepapers/phygital-imperative-full.pdf",
    thumbnailUrl: "/resources/thumbnails/phygital-imperative-full.jpg",
    audience: "all",
    category: "whitepaper",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["full whitepaper", "research", "phygital", "deep dive on digital strategy"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: false,
      visitorTypes: [],
      script: ""
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 24, status: "placeholder" }
  },

  {
    id: "CTN-W02",
    title: "Credit Union Mortgage Market Share",
    description: "How credit unions can triple mortgage production through AI-powered member engagement",
    format: "pdf-whitepaper",
    mimeType: "application/pdf",
    fileExtension: ".pdf",
    url: "/resources/whitepapers/cu-mortgage-market-share.pdf",
    audience: "all",
    category: "whitepaper",
    deliveryMethods: ["view-inline", "email", "download"],
    triggerSignals: ["market share", "mortgage production", "triple", "growth strategy"],
    panelPriority: { cuso: null, credit_union: null, unknown: null },
    proactiveOffer: {
      enabled: true,
      visitorTypes: ["cuso", "credit_union"],
      script: "We have research on how credit unions are using AI to significantly grow their mortgage production. Want me to send it?"
    },
    metadata: { version: "1.0", lastUpdated: "2026-12-01", author: "ConvergentAI", pageCount: 16, status: "placeholder" }
  }
];

// === HELPER FUNCTIONS ===

/** Get resources filtered by visitor type */
function getResourcesForVisitor(visitorType: VisitorType): ResourceItem[] {
  return contentCatalog
    .filter(r => r.panelPriority[visitorType] !== null && r.metadata.status === 'available')
    .sort((a, b) => (a.panelPriority[visitorType] || 99) - (b.panelPriority[visitorType] || 99));
}

/** Get proactive offer candidates for a visitor type */
function getProactiveOffers(visitorType: VisitorType): ResourceItem[] {
  return contentCatalog.filter(r =>
    r.proactiveOffer.enabled &&
    r.proactiveOffer.visitorTypes.includes(visitorType) &&
    r.metadata.status === 'available'
  );
}

/** Match conversation signal to resources */
function matchSignalToResources(signal: string, visitorType: VisitorType): ResourceItem[] {
  const normalizedSignal = signal.toLowerCase();
  return contentCatalog.filter(r =>
    r.triggerSignals.some(ts => normalizedSignal.includes(ts.toLowerCase())) &&
    (r.audience === 'all' || r.audience === visitorType || visitorType === 'unknown')
  );
}

/** Get delivery methods appropriate for a channel */
function getDeliveryMethodsForChannel(
  resource: ResourceItem,
  channel: 'avatar' | 'chat' | 'phone' | 'branchportal'
): DeliveryMethod[] {
  const channelMethods: Record<string, DeliveryMethod[]> = {
    avatar: ['view-inline', 'view-newtab', 'email', 'stream'],
    chat: ['view-newtab', 'email', 'download'],
    phone: ['email'],
    branchportal: ['view-inline', 'email', 'qr-code']
  };
  return resource.deliveryMethods.filter(dm => channelMethods[channel].includes(dm));
}

export { contentCatalog, getResourcesForVisitor, getProactiveOffers, matchSignalToResources, getDeliveryMethodsForChannel };
export type { ResourceItem, ResourceFormat, AudienceType, VisitorType, DeliveryMethod };
```

---

## Files David Needs to Provide

All 17 launch resources + 5 media files + 3 whitepapers need actual content files. Current status: **all URLs are placeholders**.

| ID | Title | Format | Status | Action Needed |
|----|-------|--------|--------|---------------|
| CTN-01 | The Phygital Imperative | PDF | Placeholder | Provide PDF or Google Slides → export |
| CTN-02 | Platform Overview | PDF one-pager | Placeholder | Provide PDF |
| CTN-03 | Compliance & Security Summary | PDF | Placeholder | Provide PDF |
| CTN-04 | ROI & Impact Summary | PDF one-pager | Placeholder | Provide PDF |
| CTN-05 | eClosing Overview | PDF | Placeholder | Provide PDF |
| CTN-06 | Integration Capabilities | PDF one-pager | Placeholder | Provide PDF |
| CTN-C01 | CUSO Deployment & Multi-Tenant Model | PDF | Placeholder | Provide PDF |
| CTN-C02 | CUSO Pipeline & Reporting Guide | PDF | Placeholder | Provide PDF |
| CTN-C03 | CUSO Go-to-Market Playbook | PDF | Placeholder | Provide PDF |
| CTN-C04 | CUSO Pricing & ROI Model | PDF one-pager | Placeholder | Provide PDF |
| CTN-C05 | CUSO Administration Overview | PDF | Placeholder | Provide PDF |
| CTN-U01 | Member Journey Walkthrough | PDF / interactive | Placeholder | Provide PDF or interactive page |
| CTN-U02 | BranchPortal Deployment Guide | PDF | Placeholder | Provide PDF |
| CTN-U03 | Member Onboarding Guide | PDF | Placeholder | Provide PDF |
| CTN-U04 | MLO & Staff Integration Guide | PDF | Placeholder | Provide PDF |
| CTN-U05 | Core Integration Summary | PDF one-pager | Placeholder | Provide PDF |
| CTN-U06 | Security & Data Privacy Overview | PDF | Placeholder | Provide PDF |
| CTN-M01 | Platform Overview Video | MP4 | Placeholder | Record or produce |
| CTN-M02 | Ailana Demo Reel | MP4 | Placeholder | Compile from demos |
| CTN-M03 | BranchPortal Walkthrough | MP4 | Placeholder | Record or produce |
| CTN-W01 | Phygital Imperative — Full | PDF whitepaper | Placeholder | Provide full whitepaper PDF |
| CTN-W02 | CU Mortgage Market Share | PDF whitepaper | Placeholder | Adapt from CU strategy doc |

Once files are provided, drop them into `/public/resources/` following the directory structure above, and update the `url` field for each entry in `content-catalog.ts`.
