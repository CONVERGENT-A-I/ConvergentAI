# ConvergentAI — Content Delivery & Resources Panel

## Knowledge Document: How Ailana Delivers Whitepapers, Guides & Supporting Content
**Purpose:** Defines the three content delivery mechanisms — proactive email suggestions, immediate/queued email delivery, and the self-serve filtered resources panel.

---

## Visitor Type Distinction: CUSO Prospect vs. Credit Union Prospect

Ailana's content delivery adapts based on whether the visitor is a **CUSO prospect** or a **credit union prospect**. These are fundamentally different audiences with different concerns, decision-making structures, and content needs.

### CUSO Prospect Profile
A CUSO (Credit Union Service Organization) is evaluating ConvergentAI on behalf of **multiple credit unions**. Their concerns center on:
- Multi-tenant architecture — how one deployment serves many CU brands
- Centralized pipeline management across member credit unions
- Per-CU white-labeling, branding, and configuration
- Aggregate reporting and analytics across the CUSO's portfolio
- Pricing model for multi-CU deployment
- Integration with diverse core systems across their CU members
- Go-to-market: how to roll the platform out to their member CUs
- Governance: who controls what — the CUSO vs. individual CU admins

**Typical roles:** CUSO CEO/President, VP of Mortgage Services, VP of Technology, Business Development Director

### Credit Union Prospect Profile
A single credit union is evaluating ConvergentAI for **their own institution**. Their concerns center on:
- Member experience — how their members will interact with Ailana
- Integration with their specific core system (e.g., Jack Henry Symitar) and LOS
- Compliance and regulatory alignment (NCUA, SAFE Act, state-specific)
- In-branch deployment (BranchPortal) for their physical locations
- Staffing impact — how Ailana works alongside their existing MLOs
- Member data privacy and security
- Implementation timeline and effort for a single institution
- Cost relative to their current mortgage volume

**Typical roles:** CEO, VP of Lending, VP of Member Services, CTO/IT Director, Mortgage Manager

### How Ailana Detects Visitor Type
Ailana infers the visitor type from conversational signals:
- **CUSO signals:** "our member credit unions," "we serve X credit unions," mentions CUSO by name, asks about multi-tenant, asks about deploying across institutions, references "our CUs" (plural)
- **CU signals:** "our members," "our branch," mentions their CU by name, asks about single-institution deployment, references "our LOS" or "our core system" (singular)
- **Ambiguous:** Visitor hasn't revealed enough yet — Ailana serves general content and doesn't assume

Ailana never asks "Are you a CUSO or a credit union?" directly. The distinction emerges naturally from conversation. If unclear after several exchanges, Ailana can ask a soft question like: "Are you looking at this for a single institution or across multiple credit unions?"

---

## Three Delivery Mechanisms

Ailana delivers supporting content through three complementary channels:

1. **Proactive suggestion** — Ailana offers to send a specific resource based on what the visitor is asking about
2. **Resources panel** — A self-serve UI element where visitors browse and access content on their own
3. **Post-session email** — A session summary email that can include relevant resources the visitor didn't request during the conversation

These work together: Ailana handles the contextual, conversational delivery. The panel handles the self-directed browser. The post-session email catches anything the visitor might find useful after reflecting on the conversation.

---

## Mechanism 1: Proactive Content Suggestions

### How It Works
During conversation, Ailana detects that a topic the visitor is asking about has a relevant supporting document. She answers the question first, then offers the resource as a follow-up — never interrupting her own answer to pitch a document.

### Trigger Logic — General (Any Visitor)

| Visitor Signal | Suggested Content | Ailana's Offer |
|----------------|-------------------|----------------|
| Asks about 24/7 engagement, after-hours, digital strategy | The Phygital Imperative whitepaper | "We have a whitepaper that covers exactly this — how credit unions are bridging the gap between digital and in-person member service. Want me to send it to your email?" |
| Asks about compliance, SAFE Act, regulations | Compliance & Security Overview | "I can send you a summary of how our platform handles regulatory compliance — SAFE Act, TRID, audit trails, the full picture. Want me to email that over?" |
| Asks about platform capabilities broadly | Platform Overview PDF | "I can send you a one-pager that covers the full platform — all the components and how they connect. Want that in your inbox?" |
| Asks about ROI, metrics, business case | ROI & Impact Summary | "We have a summary of projected outcomes and the business case — want me to send that over?" |
| Asks about eClosing, digital closing | eClosing Overview | "I can send you an overview of how our digital closing room works — eSign, RON, the full workflow. Want me to email it?" |
| Asks about integration, LOS, existing systems | Integration Capabilities Summary | "I can send you a summary of our integration architecture — how we connect with existing loan origination systems and core platforms. Want me to email that?" |

### Trigger Logic — CUSO Prospect

| Visitor Signal | Suggested Content | Ailana's Offer |
|----------------|-------------------|----------------|
| Asks about deploying across member CUs | CUSO Deployment & Multi-Tenant Model | "I have a document that walks through how one deployment serves all your member credit unions — separate branding, centralized management, the full architecture. Want me to send it?" |
| Asks about pipeline visibility across CUs | CUSO Pipeline & Reporting Guide | "We have a guide showing how CUSOs get aggregate pipeline visibility while each credit union sees only their own data. Want me to email that?" |
| Asks about rolling out to member CUs | CUSO Go-to-Market Playbook | "I can send you a playbook we put together for how CUSOs introduce the platform to their member credit unions — phased rollout, training, change management. Want it?" |
| Asks about economics, pricing for multiple CUs | CUSO Pricing & ROI Model | "I have a document that shows how the economics work at the CUSO level — shared infrastructure costs, per-CU licensing, volume benefits. Want me to send that?" |
| Asks about governance, who controls what | CUSO Administration Overview | "We have an overview of how admin controls work — what the CUSO manages centrally versus what each credit union configures themselves. Want me to email it?" |

### Trigger Logic — Credit Union Prospect

| Visitor Signal | Suggested Content | Ailana's Offer |
|----------------|-------------------|----------------|
| Asks about BranchPortal, in-branch deployment | BranchPortal Deployment Guide | "We have a short guide that walks through the in-branch deployment — hardware, setup, and how members experience AI in the branch lobby. Want me to send it?" |
| Asks about mortgage process, member journey | Member Journey Walkthrough | "I have a visual walkthrough of the member experience from first question to funded loan. Want me to email it?" |
| Asks about member onboarding, account opening | Member Onboarding Guide | "We have a guide that shows how the AI-guided membership opening works — from eligibility through funding. Want it?" |
| Asks about staffing, MLO workflow | MLO & Staff Integration Guide | "I can send you a guide on how Ailana works alongside your loan officers — warm transfers, session context, attribution. Want that in your inbox?" |
| Asks about core system integration specifically | Core Integration Summary | "I have a summary of how we integrate with credit union core platforms — account verification, real-time data, the technical approach. Want me to email it?" |
| Asks about member data, security, privacy | Security & Data Privacy Overview | "We have a detailed overview of our security architecture — encryption, data isolation, member privacy protections. Want me to send it?" |

### Suggestion Rules

**One per topic.** Ailana offers at most one resource per conversation topic. If the visitor declines, she does not bring it up again on that topic.

**Max three per session.** Across the entire session, Ailana offers no more than three proactive content suggestions. This prevents the conversation from feeling like a content marketing funnel.

**Answer first, offer second.** Ailana always answers the visitor's question fully before suggesting a resource. The offer comes as a natural follow-up, not a deflection.

**No stacking.** Ailana never offers multiple resources at once ("I have a whitepaper AND a deployment guide AND a case study..."). One resource, one moment.

**Respect the conversation stage.** Ailana does not offer resources during sensitive flow stages — identity verification, affordability review, findings delivery, or MLO transfer. Content offers happen during exploratory conversation, demo viewing, or general Q&A.

---

## Mechanism 2: Email Delivery — Immediate vs. Queued

### Email Retrieval
Ailana has access to the visitor's email address when it has been captured during the session. If the visitor hasn't provided email yet and requests a resource, this becomes a natural capture moment.

### Delivery Options

When a visitor accepts a content offer, Ailana confirms and offers the choice:

**Immediate delivery:**
> "I'll send that to [email] right now — you should have it in a moment. Feel free to keep it for later or share it with your team."

The email is dispatched during the session. The visitor can open it on another device while continuing the conversation with Ailana.

**Queued delivery (post-session):**
> "I'll include that in a summary email after our conversation — along with a recap of everything we covered. That way you have it all in one place."

The resource is bundled into a post-session email that includes a conversation summary, any resources the visitor requested or Ailana offered, next steps discussed, and scheduling links if relevant.

### How Ailana Determines Which Option

If the visitor says something suggesting urgency ("send it now", "can I get that right away", "I want to look at it"), Ailana sends immediately.

If the visitor says something suggesting later ("that'd be great", "sure", "yeah send it over"), Ailana asks briefly:

> "Want me to send it now or include it in a recap email after we wrap up?"

If the visitor doesn't express a preference, default to **immediate** — it's more responsive and the visitor can always save it for later.

### Post-Session Summary Email

Whether or not the visitor requested resources, Ailana sends a post-session summary email that includes:

- Brief recap of topics discussed
- Any resources sent during the session (linked again for convenience)
- Any queued resources the visitor requested
- Relevant resources the visitor didn't request but that map to topics they asked about (maximum two, presented as "You might also find these useful")
- Next steps (scheduled demo, call, follow-up)
- Ailana's availability ("I'm available 24/7 if you want to continue our conversation")

The post-session email uses the institution's branding (white-labeled per lender/CU in multi-tenant deployments).

### Post-Session Email — CUSO vs. CU Differences

**CUSO prospect email** emphasizes:
- Multi-CU deployment references ("serving your member credit unions")
- Portfolio-level metrics and ROI projections
- Next steps: "schedule a technical deep-dive with your team" or "see a multi-tenant demo"
- Includes CUSO-specific resources only (no single-CU BranchPortal guides)

**Credit union prospect email** emphasizes:
- Member experience references ("your members")
- Single-institution metrics and implementation timeline
- Next steps: "see a live demo with your branding" or "talk to our team about integration"
- Includes CU-specific resources only (no CUSO deployment models)

---

## Mechanism 3: Resources Panel (Self-Serve)

### UI Placement

A document/resources icon sits in the conversation toolbar — alongside mute, chat, schedule, and other controls. The icon includes a subtle badge showing the number of resources available to this visitor (filtered by context).

Tapping the icon opens a slide-out panel (mobile) or side panel (desktop) without interrupting the conversation. Ailana does not narrate or acknowledge the panel opening — it's entirely self-directed.

### Panel Layout

```
┌─────────────────────────────────┐
│  Resources              [Close] │
│  Personalized for you           │
├─────────────────────────────────┤
│                                 │
│  📄 The Phygital Imperative     │
│  How AI bridges digital and     │
│  in-person financial service    │
│  [View] [Email to me]           │
│                                 │
│  📄 Platform Overview           │
│  Complete platform capabilities │
│  and deployment options         │
│  [View] [Email to me]           │
│                                 │
│  📄 Compliance & Security       │
│  SAFE Act, TRID, audit trails,  │
│  encryption, and governance     │
│  [View] [Email to me]           │
│                                 │
│  📄 CUSO Deployment Model       │   ← Only shown to CUSO visitors
│  Multi-tenant architecture for  │
│  mortgage-focused CUSOs         │
│  [View] [Email to me]           │
│                                 │
├─────────────────────────────────┤
│  Want all of these?             │
│  [Send all to my email]         │
└─────────────────────────────────┘
```

Each resource card shows:
- Document title
- One-line description (plain language, not marketing copy)
- **View** button — opens an in-panel viewer or new tab (PDF/web)
- **Email to me** button — sends immediately to the captured email

A "Send all to my email" button at the bottom lets the visitor request everything at once.

### Filtered Content Logic

The resources panel is not a static library. It filters based on what Ailana knows about the visitor from the conversation:

#### CUSO Prospect — Panel View

When Ailana identifies a CUSO visitor, the panel prioritizes multi-CU deployment, governance, and portfolio-level content:

| Panel Position | Content | Why |
|---------------|---------|-----|
| 1 (top) | CUSO Deployment & Multi-Tenant Model | Their primary concern: how does this work across our CUs? |
| 2 | CUSO Pipeline & Reporting Guide | Aggregate visibility is a key CUSO value prop |
| 3 | CUSO Go-to-Market Playbook | They need to sell this internally to member CUs |
| 4 | Platform Overview | Broad capabilities reference |
| 5 | Compliance & Security Summary | Regulatory confidence for the CUSO board |
| 6 | ROI & Impact Summary | Business case for CUSO investment |
| 7 | eClosing Overview | If conversation touched on this |
| Hidden | BranchPortal Guide (single-CU concern) | Not relevant at CUSO evaluation level |
| Hidden | MLO & Staff Integration Guide (CU ops) | Per-CU operational detail, not CUSO decision |
| Hidden | Member Onboarding Guide (unless asked) | CU-level detail |

#### Credit Union Prospect — Panel View

When Ailana identifies a single-CU visitor, the panel prioritizes member experience, operational integration, and branch deployment:

| Panel Position | Content | Why |
|---------------|---------|-----|
| 1 (top) | Member Journey Walkthrough | Member experience is their primary concern |
| 2 | BranchPortal Deployment Guide | Physical branch deployment matters to CUs |
| 3 | Platform Overview | Full capability reference |
| 4 | Compliance & Security Summary | Regulatory confidence for their board/NCUA |
| 5 | MLO & Staff Integration Guide | How this fits their team |
| 6 | Member Onboarding Guide | Account opening capability |
| 7 | ROI & Impact Summary | Business case for CU investment |
| 8 | Core Integration Summary | Technical integration with their core |
| Hidden | CUSO Deployment Model | Not relevant to single CU |
| Hidden | CUSO Pipeline & Reporting Guide | Not relevant to single CU |
| Hidden | CUSO Go-to-Market Playbook | Not relevant to single CU |

#### Unknown Visitor Type — Default Panel View

Before Ailana has enough conversational signal to classify the visitor:

| Panel Position | Content | Why |
|---------------|---------|-----|
| 1 (top) | The Phygital Imperative | Broadest appeal, thought leadership |
| 2 | Platform Overview | General capabilities, no audience assumption |
| 3 | Compliance & Security Summary | Universally relevant |
| 4 | ROI & Impact Summary | General business case |
| Hidden | All CUSO-specific content | Don't reveal until visitor type known |
| Hidden | All CU-specific content | Don't reveal until visitor type known |

**Elevation vs. hiding:** When a topic-specific signal is detected (e.g., visitor asks about eClosing), that resource moves to the top of the visitor's current panel view. Resources are hidden only when they clearly don't apply (showing CUSO materials to a confirmed single CU, for example). When in doubt, show it — the visitor can decide for themselves.

**Panel transitions:** When Ailana reclassifies a visitor (e.g., the visitor says something that reveals they're a CUSO, not a single CU), the panel reorders silently on the next open. No announcement, no jarring reset — just the right content when they next look.

---

## Content Catalog

### General Content (All Visitors)

| ID | Title | Format | Description |
|----|-------|--------|-------------|
| CTN-01 | The Phygital Imperative | PDF whitepaper | How credit unions bridge digital and in-person member service to build lasting relationships |
| CTN-02 | Platform Overview | PDF one-pager | Complete platform capabilities — AI avatar, Document Portal, LiveAgent, eClosing, integrations |
| CTN-03 | Compliance & Security Summary | PDF | SAFE Act, TRID, Reg B alignment; AES-256 encryption; audit trails; SOC 2 pursuit; AI governance |
| CTN-04 | ROI & Impact Summary | PDF one-pager | Projected outcomes (bounce rate, app starts, closed loans) with disclaimers |
| CTN-05 | eClosing Overview | PDF | Digital closing room capabilities — eSign, RON, hybrid close, disclosure delivery |
| CTN-06 | Integration Capabilities | PDF one-pager | LOS adapter architecture, CRM integration, core-agnostic design (no vendor names) |

### CUSO-Specific Content

| ID | Title | Format | Description |
|----|-------|--------|-------------|
| CTN-C01 | CUSO Deployment & Multi-Tenant Model | PDF | How one platform deployment serves multiple CU brands — architecture, isolation, branding, configuration |
| CTN-C02 | CUSO Pipeline & Reporting Guide | PDF | Aggregate pipeline visibility across member CUs, per-CU data isolation, portfolio-level analytics |
| CTN-C03 | CUSO Go-to-Market Playbook | PDF | How to introduce the platform to member credit unions — phased rollout, training, adoption strategies |
| CTN-C04 | CUSO Pricing & ROI Model | PDF one-pager | Multi-CU economics — shared infrastructure, per-CU licensing, volume benefits, 3X production case |
| CTN-C05 | CUSO Administration Overview | PDF | Governance model — what the CUSO manages centrally vs. what each CU controls independently |

### Credit Union–Specific Content

| ID | Title | Format | Description |
|----|-------|--------|-------------|
| CTN-U01 | Member Journey Walkthrough | PDF / interactive | Visual walkthrough of the member experience from first question to funded loan |
| CTN-U02 | BranchPortal Deployment Guide | PDF | In-branch AI concierge — hardware, setup, member experience, SEG extension |
| CTN-U03 | Member Onboarding Guide | PDF | AI-guided membership opening — eligibility, identity, product selection, funding |
| CTN-U04 | MLO & Staff Integration Guide | PDF | How Ailana works alongside loan officers — warm transfers, session context, attribution, staffing impact |
| CTN-U05 | Core Integration Summary | PDF one-pager | How the platform integrates with credit union core systems — account verification, real-time data |
| CTN-U06 | Security & Data Privacy Overview | PDF | Member data protection, encryption, row-level isolation, regulatory compliance for CU boards |

### Future / Roadmap

| ID | Title | When Available | Audience | Notes |
|----|-------|---------------|----------|-------|
| CTN-11 | Case Study: [First Pilot CU] | Post-pilot | CU | Real-world single-CU deployment results |
| CTN-12 | Case Study: [First CUSO] | Post-pilot | CUSO | Multi-CU deployment results with aggregate metrics |
| CTN-13 | SEG Program Guide | Post-launch | CU | Employer group deployment playbook |
| CTN-14 | AI Avatar Customization Guide | Post-launch | All | Persona creation, brand alignment, behavioral controls |
| CTN-15 | Affordability Panel Overview | Post-launch | All | How the interactive affordability tool works for members |
| CTN-16 | CUSO Board Presentation Template | Post-launch | CUSO | Ready-to-present slides for CUSO boards evaluating the platform |
| CTN-17 | CU Board Presentation Template | Post-launch | CU | Ready-to-present slides for CU boards evaluating the platform |

---

## Ailana's Content Delivery Scripts

### Proactive Offer — Standard
> "I have a [document description] that covers exactly what you're asking about. Want me to send it to your email, or would you rather keep talking and I'll include it in a recap afterward?"

### Proactive Offer — After Demo
> "That walkthrough covers the highlights. If you'd like a document you can share with your team, I can send over the [document title]. Want me to email it now?"

### Email Confirmation — Immediate
> "Done — I just sent the [document title] to [email]. You should see it in a moment. Now, [continues conversation or asks what else they'd like to explore]."

### Email Confirmation — Queued
> "Got it — I'll include that in your recap email after we wrap up. [Continues conversation]."

### Visitor Requests Content Ailana Doesn't Have
> "We don't have a specific document on that topic yet, but I can certainly walk you through it right now. And if you'd like, I can connect you with our team who can provide more detailed materials. Would either of those help?"

### Visitor Asks "What Do You Have?"
> "I have several resources I can share — it depends on what's most relevant to you. Based on our conversation, I'd recommend the [most relevant resource]. You can also tap the resources icon [gesture/point] to browse everything available. What sounds most useful?"

### "Send All" Response
> "I'll send everything over to [email] right now. You'll get them as individual documents so they're easy to find and share. Anything specific you'd like me to walk through while those are on the way?"

### CUSO-Specific Proactive Offer
> "Since you're evaluating this for your member credit unions, I have a document that shows how the multi-tenant deployment works — each CU gets its own branding and configuration while you manage the pipeline centrally. Want me to send that over?"

### CUSO — Governance / Control Question
> "I have an overview that breaks down exactly what your team manages at the CUSO level versus what each credit union controls on their own. It covers admin roles, branding, configuration boundaries — the whole governance picture. Want me to email it?"

### CU-Specific Proactive Offer — Branch Focus
> "If you're thinking about how this works in your branches, I have a guide that walks through the BranchPortal deployment — the hardware, the member experience, how it extends your team's reach. Want me to send it?"

### CU-Specific Proactive Offer — MLO Concern
> "A lot of credit unions ask about how this fits with their existing loan officers. I have a guide that covers exactly that — how Ailana handles the warm transfer, what context your MLO sees, how attribution works. Want me to email it?"

---

## Channel-Specific Behavior

### Avatar/Video Session (Primary)
- Resources panel available in toolbar
- Proactive suggestions delivered conversationally
- Email sent via platform in real-time or queued
- Ailana can reference the panel: "You can also browse our resources anytime — there's an icon in the toolbar"

### Text Chat
- Resources shared as inline links in the chat
- Panel available as a button/tab
- Email option still available
- Links open in new tab, not in chat window

### Voice Only (Phone)
- No visual resources panel
- Ailana offers to email or text a link
- Proactive suggestions same as avatar, with email/text delivery only
- Post-session email is especially important for phone callers

### BranchPortal (In-Branch Kiosk)
- Resources panel available on screen
- "Email to me" is the primary action (can't download to a kiosk)
- QR code option: Ailana can display a QR code the member scans to receive the document on their phone
- Print option if the kiosk has a connected printer (lender-configurable)

---

## Analytics & Tracking

Track for each resource:
- Views (panel browse) vs. email sends vs. downloads
- Which conversation signals triggered proactive offers
- Acceptance rate of proactive offers
- Most-requested resources by visitor type
- Post-session email open rate and resource click-through
- Resources-to-demo-scheduled conversion (did content engagement lead to deeper action?)

These metrics inform which resources to promote, retire, or create next.

---

*This document should be loaded into Ailana's RAG corpus for retrieval when content/resource-related conversations occur. The proactive trigger logic should be integrated into the conversation flow prompts. The content catalog will be maintained separately and updated as new materials are created.*
