# ConvergentAI Platform Revision Guide
## Content Delivery System, Resources Panel & Visitor Segmentation
### Implementation Specification for Development Team

**Version 1.0 | November 30, 2026**
**Prepared by:** David Patten, Founder & CEO
**Classification:** Internal — Development Team

---

## 1. Market Focus Decision

Effective immediately: ConvergentAI's market focus is **mortgage-focused CUSOs and credit unions**. Independent mortgage banks (IMBs) may be entertained in the future but are not the current target audience.

This decision affects all visitor-facing content, Ailana's conversational framing, the resources panel, email templates, and the content catalog. All references to "financial institutions" or "lenders" should be replaced with "credit unions and CUSOs" in visitor-facing contexts.

### 1.1 Implementation Impact

| Area | Change Required | Priority |
|------|----------------|----------|
| Ailana conversation framing | Default to CU/CUSO terminology; "member" not "customer"; "credit union" not "lender" | P0 |
| Content catalog | Split into General, CUSO-specific, and CU-specific categories | P0 |
| Resources panel | Filter content by visitor type (CUSO vs. CU vs. Unknown) | P0 |
| Email templates | Separate CUSO and CU post-session email templates | P1 |
| Website text | Refer to separate Website Revision Guide (delivered Nov 22) | P1 |
| Analytics & reporting | Segment all metrics by visitor type (CUSO vs. CU) | P2 |

---

## 2. Visitor Type Segmentation: CUSO vs. Credit Union

Ailana must distinguish between CUSO prospects and credit union prospects. These are fundamentally different audiences with different concerns, decision-making structures, and content needs. The platform must track, store, and act on this classification throughout the session.

### 2.1 CUSO Prospect Profile

A CUSO (Credit Union Service Organization) evaluates ConvergentAI on behalf of multiple credit unions. Their evaluation criteria differ substantially from a single CU.

| Concern Area | What They Need to Know |
|---|---|
| Multi-tenant architecture | How one deployment serves many CU brands with per-CU isolation |
| Centralized pipeline | Aggregate visibility across member credit unions' loan pipelines |
| White-labeling | Per-CU branding, configuration, and customization options |
| Reporting & analytics | Portfolio-level metrics and per-CU breakdowns |
| Pricing model | Multi-CU deployment economics, volume benefits, shared infrastructure costs |
| Core system diversity | Integration with diverse core systems across their member CUs |
| Go-to-market | How to roll the platform out to their member credit unions |
| Governance | What the CUSO controls centrally vs. what individual CU admins manage |

**Typical roles:** CUSO CEO/President, VP of Mortgage Services, VP of Technology, Business Development Director

### 2.2 Credit Union Prospect Profile

A single credit union evaluates ConvergentAI for their own institution. Their evaluation criteria focus on member impact, operational fit, and integration with their specific systems.

| Concern Area | What They Need to Know |
|---|---|
| Member experience | How their members will interact with Ailana day-to-day |
| Core system integration | Integration with their specific core (e.g., Symitar) and LOS |
| Compliance & regulatory | NCUA, SAFE Act, state-specific regulatory alignment |
| Branch deployment | BranchPortal for their physical locations — hardware, setup, experience |
| Staffing impact | How Ailana works alongside their existing MLOs and staff |
| Data privacy & security | Member data protection, encryption, row-level isolation |
| Implementation timeline | Effort and timeline for a single institution deployment |
| Cost vs. volume | Cost relative to their current mortgage production volume |

**Typical roles:** CEO, VP of Lending, VP of Member Services, CTO/IT Director, Mortgage Manager

### 2.3 Visitor Type Detection Logic

Ailana infers the visitor type from conversational signals. She **never asks "Are you a CUSO or a credit union?" directly**. If unclear after several exchanges, she uses a soft question.

| Signal Type | Example Phrases / Behaviors | Classification |
|---|---|---|
| CUSO signal | "our member credit unions", "we serve X credit unions", mentions CUSO by name, asks about multi-tenant, asks about deploying across institutions, "our CUs" (plural) | CUSO prospect |
| CU signal | "our members", "our branch", mentions their CU by name, asks about single-institution deployment, "our LOS" or "our core system" (singular) | CU prospect |
| Ambiguous | General questions, hasn't mentioned institution type, talks about "mortgage lending" generically | Unknown — serve general content only |

**Soft detection fallback:** *"Are you looking at this for a single institution or across multiple credit unions?"*

### 2.4 Session State Requirements

| Field | Type | Values | Behavior |
|---|---|---|---|
| `visitor_type` | enum | `cuso` \| `credit_union` \| `unknown` | Set when first signal detected; can be reclassified if stronger signal appears |
| `visitor_type_confidence` | enum | `high` \| `medium` \| `low` | High = explicit mention; Medium = inferred from topic pattern; Low = single weak signal |
| `visitor_type_signals` | array | List of detected signal strings | Append each signal; used for analytics and audit |
| `visitor_org_name` | string | Institution name if mentioned | Captured from conversation; used in email personalization |

---

## 3. Content Delivery System — Three Mechanisms

Ailana delivers supporting content through three complementary channels. Each serves a different user behavior pattern, and they work together to maximize content engagement without being pushy.

| Mechanism | Trigger | Delivery Method | User Behavior |
|---|---|---|---|
| 1. Proactive suggestion | Ailana detects topic match | Conversational offer → email or panel | Visitor is engaged in conversation; Ailana recognizes relevant content |
| 2. Resources panel | Visitor opens panel independently | Self-serve UI panel with View/Email actions | Visitor wants to browse on their own terms |
| 3. Post-session email | Session ends | Automated email with recap + resources | Visitor reflects after the session; catches missed content |

---

## 4. Mechanism 1: Proactive Content Suggestions

During conversation, Ailana detects that a topic the visitor is asking about has a relevant supporting document. She **answers the question first**, then offers the resource as a follow-up — never interrupting her own answer to pitch a document.

### 4.1 Suggestion Rules (Enforce in Prompt Logic)

| Rule | Implementation Detail |
|---|---|
| One per topic | Track topics offered per session. If visitor declines, do not re-offer on that topic. |
| Max three per session | Hard cap: `session_content_offers_count <= 3`. Prevents the conversation from feeling like a marketing funnel. |
| Answer first, offer second | Proactive offer logic fires AFTER Ailana's response is complete, never mid-answer. |
| No stacking | Never offer multiple resources in one message. One resource, one moment. |
| Respect conversation stage | Block offers during: identity verification, affordability review, findings delivery, MLO transfer. Allow during: exploratory conversation, demo viewing, general Q&A. |

### 4.2 Trigger Map — General (Any Visitor Type)

| Visitor Signal | Resource ID | Suggested Content |
|---|---|---|
| Asks about 24/7 engagement, after-hours, digital strategy | CTN-01 | The Phygital Imperative whitepaper |
| Asks about compliance, SAFE Act, regulations | CTN-03 | Compliance & Security Summary |
| Asks about platform capabilities broadly | CTN-02 | Platform Overview |
| Asks about ROI, metrics, business case | CTN-04 | ROI & Impact Summary |
| Asks about eClosing, digital closing | CTN-05 | eClosing Overview |
| Asks about integration, LOS, existing systems | CTN-06 | Integration Capabilities Summary |

### 4.3 Trigger Map — CUSO Prospect Only

> These triggers activate only when `visitor_type = 'cuso'`

| Visitor Signal | Resource ID | Suggested Content |
|---|---|---|
| Asks about deploying across member CUs | CTN-C01 | CUSO Deployment & Multi-Tenant Model |
| Asks about pipeline visibility across CUs | CTN-C02 | CUSO Pipeline & Reporting Guide |
| Asks about rolling out to member CUs | CTN-C03 | CUSO Go-to-Market Playbook |
| Asks about economics, pricing for multiple CUs | CTN-C04 | CUSO Pricing & ROI Model |
| Asks about governance, who controls what | CTN-C05 | CUSO Administration Overview |

### 4.4 Trigger Map — Credit Union Prospect Only

> These triggers activate only when `visitor_type = 'credit_union'`

| Visitor Signal | Resource ID | Suggested Content |
|---|---|---|
| Asks about BranchPortal, in-branch deployment | CTN-U02 | BranchPortal Deployment Guide |
| Asks about mortgage process, member journey | CTN-U01 | Member Journey Walkthrough |
| Asks about member onboarding, account opening | CTN-U03 | Member Onboarding Guide |
| Asks about staffing, MLO workflow | CTN-U04 | MLO & Staff Integration Guide |
| Asks about core system integration | CTN-U05 | Core Integration Summary |
| Asks about member data, security, privacy | CTN-U06 | Security & Data Privacy Overview |

---

## 5. Mechanism 2: Email Delivery — Immediate vs. Queued

### 5.1 Email Address Retrieval

Ailana has access to the visitor's email address when it has been captured via the website integration. If the visitor hasn't provided an email yet and requests a resource, this becomes a natural email capture moment — Ailana asks for the email to deliver the content.

### 5.2 Delivery Options

| Option | When to Use | Implementation |
|---|---|---|
| Immediate | Visitor expresses urgency: "send it now", "can I get that right away", "I want to look at it" | Dispatch email via platform email service during the active session. Confirm delivery in conversation. |
| Queued (post-session) | Visitor says "that'd be great", "sure", or doesn't express urgency | Add resource to session queue. Bundle into post-session summary email. |
| Default | No clear preference expressed | Default to **IMMEDIATE** — more responsive; visitor can save for later. |

### 5.3 Decision Logic (Prompt Implementation)

When a visitor accepts a content offer and their preference is ambiguous, Ailana asks:
> *"Want me to send it now or include it in a recap email after we wrap up?"*

This is the only time Ailana asks about delivery preference — once the visitor chooses, that preference applies to all subsequent offers in the session.

### 5.4 Post-Session Summary Email

Every session that captures an email address generates a post-session summary email, regardless of whether resources were requested.

| Section | Content | Conditional? |
|---|---|---|
| Recap | Brief summary of topics discussed during the session | Always included |
| Resources (sent) | Links to any resources sent during the session | Only if resources were sent during session |
| Resources (queued) | Any resources the visitor requested for post-session delivery | Only if visitor queued resources |
| Suggested resources | Up to 2 additional resources mapped to topics discussed (not already sent) | Always — max 2, labeled "You might also find these useful" |
| Next steps | Scheduled demo, follow-up call, or suggested next action | Always included |
| Availability | "I'm available 24/7 if you want to continue our conversation" | Always included |

### 5.5 Post-Session Email — CUSO vs. CU Variants

| Element | CUSO Prospect Email | CU Prospect Email |
|---|---|---|
| Terminology | "serving your member credit unions" | "your members" |
| Metrics framing | Portfolio-level metrics and ROI projections | Single-institution metrics and implementation timeline |
| CTA / next steps | "Schedule a technical deep-dive" or "See a multi-tenant demo" | "See a live demo with your branding" or "Talk to our team about integration" |
| Resources included | CUSO-specific only (CTN-C01–C05) + general | CU-specific only (CTN-U01–U06) + general |
| Resources excluded | BranchPortal Guide, MLO & Staff Guide | CUSO Deployment Model, Pipeline Guide, Go-to-Market Playbook |

---

## 6. Mechanism 3: Resources Panel (Self-Serve UI)

### 6.1 UI Specification

| Element | Desktop | Mobile |
|---|---|---|
| Trigger | Document/resources icon in conversation toolbar | Same icon in toolbar |
| Panel type | Side panel (right side, overlays conversation) | Slide-out panel from bottom or right |
| Badge | Subtle count badge showing number of available resources (filtered) | Same |
| Ailana reaction | None — panel opening is entirely self-directed, no narration | Same |
| Panel header | "Resources" with subtitle "Personalized for you" | Same |
| Close action | Close button (×) in panel header | Swipe down or close button |

### 6.2 Resource Card Layout

Each resource card in the panel displays:

| Element | Description | Implementation Notes |
|---|---|---|
| Document icon | File type icon (PDF, interactive, etc.) | Standard file type icons |
| Title | Document title — plain language, not marketing copy | Bold, 14–16px |
| Description | One-line description of what the document covers | Regular weight, 12–14px, gray text |
| [View] button | Opens in-panel viewer or new browser tab | PDF: in-panel viewer; Interactive: new tab |
| [Email to me] button | Sends immediately to captured email address | Disabled state if no email captured; triggers email capture on click |

A **"Send all to my email"** button appears at the bottom of the panel.

### 6.3 Panel Content Filtering — CUSO Visitor

> Active when `visitor_type = 'cuso'`

| Position | Resource ID | Content | Rationale |
|---|---|---|---|
| 1 (top) | CTN-C01 | CUSO Deployment & Multi-Tenant Model | Primary CUSO concern |
| 2 | CTN-C02 | CUSO Pipeline & Reporting Guide | Key CUSO value prop |
| 3 | CTN-C03 | CUSO Go-to-Market Playbook | Internal sell to member CUs |
| 4 | CTN-02 | Platform Overview | Broad reference |
| 5 | CTN-03 | Compliance & Security Summary | Board-level confidence |
| 6 | CTN-04 | ROI & Impact Summary | Business case |
| 7 | CTN-05 | eClosing Overview | If conversation touched on this |
| Hidden | CTN-U02 | BranchPortal Guide | Single-CU operational detail |
| Hidden | CTN-U04 | MLO & Staff Integration Guide | Per-CU operational detail |
| Hidden | CTN-U03 | Member Onboarding Guide | CU-level detail |

### 6.4 Panel Content Filtering — Credit Union Visitor

> Active when `visitor_type = 'credit_union'`

| Position | Resource ID | Content | Rationale |
|---|---|---|---|
| 1 (top) | CTN-U01 | Member Journey Walkthrough | Primary CU concern |
| 2 | CTN-U02 | BranchPortal Deployment Guide | Physical branch matters |
| 3 | CTN-02 | Platform Overview | Full capabilities |
| 4 | CTN-03 | Compliance & Security Summary | Board/NCUA confidence |
| 5 | CTN-U04 | MLO & Staff Integration Guide | Team fit |
| 6 | CTN-U03 | Member Onboarding Guide | Account opening |
| 7 | CTN-04 | ROI & Impact Summary | Business case |
| 8 | CTN-U05 | Core Integration Summary | Technical integration |
| Hidden | CTN-C01 | CUSO Deployment Model | Not relevant to single CU |
| Hidden | CTN-C02 | CUSO Pipeline & Reporting Guide | Not relevant to single CU |
| Hidden | CTN-C03 | CUSO Go-to-Market Playbook | Not relevant to single CU |

### 6.5 Panel Content Filtering — Unknown Visitor

> Active when `visitor_type = 'unknown'`

| Position | Resource ID | Content | Rationale |
|---|---|---|---|
| 1 (top) | CTN-01 | The Phygital Imperative | Broadest appeal |
| 2 | CTN-02 | Platform Overview | No audience assumption |
| 3 | CTN-03 | Compliance & Security Summary | Universally relevant |
| 4 | CTN-04 | ROI & Impact Summary | General business case |
| Hidden | All CTN-C* | All CUSO-specific content | Don't reveal until type known |
| Hidden | All CTN-U* | All CU-specific content | Don't reveal until type known |

### 6.6 Panel Behavior Rules

| Rule | Implementation |
|---|---|
| Topic elevation | When a topic signal is detected (e.g., visitor asks about eClosing), move that resource to the top of the current panel view |
| Silent transitions | When `visitor_type` reclassifies (e.g., unknown → cuso), the panel reorders on next open. No announcement, no visual reset. |
| Show vs. hide | Hide only when content clearly doesn't apply. When in doubt, show it — the visitor can decide. |
| Badge count update | Badge updates in real-time as resources are added/removed by filtering logic |

---

## 7. Content Catalog — Full Inventory

All content is categorized by audience. Resource IDs follow a consistent naming convention: `CTN-##` for general content, `CTN-C##` for CUSO-specific, `CTN-U##` for CU-specific.

### 7.1 General Content (All Visitors)

| ID | Title | Format | Description |
|---|---|---|---|
| CTN-01 | The Phygital Imperative | PDF whitepaper | How credit unions bridge digital and in-person member service |
| CTN-02 | Platform Overview | PDF one-pager | Complete platform capabilities — AI avatar, Document Portal, LiveAgent, eClosing, integrations |
| CTN-03 | Compliance & Security Summary | PDF | SAFE Act, TRID, Reg B; AES-256 encryption; audit trails; SOC 2; AI governance |
| CTN-04 | ROI & Impact Summary | PDF one-pager | Projected outcomes (bounce rate, app starts, closed loans) with disclaimers |
| CTN-05 | eClosing Overview | PDF | Digital closing room — eSign, RON, hybrid close, disclosure delivery |
| CTN-06 | Integration Capabilities | PDF one-pager | LOS adapter architecture, CRM integration, core-agnostic design (no vendor names) |

### 7.2 CUSO-Specific Content

| ID | Title | Format | Description |
|---|---|---|---|
| CTN-C01 | CUSO Deployment & Multi-Tenant Model | PDF | One deployment serves multiple CU brands — architecture, isolation, branding, config |
| CTN-C02 | CUSO Pipeline & Reporting Guide | PDF | Aggregate pipeline visibility across member CUs, per-CU data isolation, portfolio analytics |
| CTN-C03 | CUSO Go-to-Market Playbook | PDF | Introduce platform to member CUs — phased rollout, training, adoption strategies |
| CTN-C04 | CUSO Pricing & ROI Model | PDF one-pager | Multi-CU economics — shared infra, per-CU licensing, volume benefits, 3X production case |
| CTN-C05 | CUSO Administration Overview | PDF | Governance model — CUSO central control vs. per-CU independent configuration |

### 7.3 Credit Union–Specific Content

| ID | Title | Format | Description |
|---|---|---|---|
| CTN-U01 | Member Journey Walkthrough | PDF / interactive | Visual walkthrough from first question to funded loan |
| CTN-U02 | BranchPortal Deployment Guide | PDF | In-branch AI concierge — hardware, setup, member experience, SEG extension |
| CTN-U03 | Member Onboarding Guide | PDF | AI-guided membership opening — eligibility, identity, product selection, funding |
| CTN-U04 | MLO & Staff Integration Guide | PDF | Ailana + loan officers — warm transfers, session context, attribution, staffing impact |
| CTN-U05 | Core Integration Summary | PDF one-pager | CU core system integration — account verification, real-time data |
| CTN-U06 | Security & Data Privacy Overview | PDF | Member data protection, encryption, row-level isolation, CU board regulatory compliance |

### 7.4 Roadmap Content (Post-Launch)

| ID | Title | Audience | Timing | Notes |
|---|---|---|---|---|
| CTN-11 | Case Study: [First Pilot CU] | CU | Post-pilot | Real-world single-CU deployment results |
| CTN-12 | Case Study: [First CUSO] | CUSO | Post-pilot | Multi-CU deployment with aggregate metrics |
| CTN-13 | SEG Program Guide | CU | Post-launch | Employer group deployment playbook |
| CTN-14 | AI Avatar Customization Guide | All | Post-launch | Persona creation, brand alignment, behavioral controls |
| CTN-15 | Affordability Panel Overview | All | Post-launch | Interactive affordability tool for members |
| CTN-16 | CUSO Board Presentation Template | CUSO | Post-launch | Ready-to-present slides for CUSO board evaluation |
| CTN-17 | CU Board Presentation Template | CU | Post-launch | Ready-to-present slides for CU board evaluation |

---

## 8. Ailana Delivery Scripts (Prompt Implementation)

These scripts define Ailana's exact phrasing for content delivery interactions. Implement as prompt templates with variable substitution where indicated by `[brackets]`.

### 8.1 General Scripts

| Scenario | Ailana's Script |
|---|---|
| Proactive offer — standard | "I have a [document description] that covers exactly what you're asking about. Want me to send it to your email, or would you rather keep talking and I'll include it in a recap afterward?" |
| Proactive offer — after demo | "That walkthrough covers the highlights. If you'd like a document you can share with your team, I can send over the [document title]. Want me to email it now?" |
| Email confirm — immediate | "Done — I just sent the [document title] to [email]. You should see it in a moment. Now, [continues conversation]." |
| Email confirm — queued | "Got it — I'll include that in your recap email after we wrap up. [Continues conversation]." |
| Content not available | "We don't have a specific document on that topic yet, but I can certainly walk you through it right now. And if you'd like, I can connect you with our team who can provide more detailed materials. Would either of those help?" |
| "What do you have?" | "I have several resources I can share — it depends on what's most relevant to you. Based on our conversation, I'd recommend the [most relevant resource]. You can also tap the resources icon to browse everything available. What sounds most useful?" |
| "Send all" request | "I'll send everything over to [email] right now. You'll get them as individual documents so they're easy to find and share. Anything specific you'd like me to walk through while those are on the way?" |

### 8.2 CUSO-Specific Scripts

| Scenario | Ailana's Script |
|---|---|
| Multi-tenant proactive offer | "Since you're evaluating this for your member credit unions, I have a document that shows how the multi-tenant deployment works — each CU gets its own branding and configuration while you manage the pipeline centrally. Want me to send that over?" |
| Governance / control question | "I have an overview that breaks down exactly what your team manages at the CUSO level versus what each credit union controls on their own. It covers admin roles, branding, configuration boundaries — the whole governance picture. Want me to email it?" |

### 8.3 Credit Union–Specific Scripts

| Scenario | Ailana's Script |
|---|---|
| Branch deployment offer | "If you're thinking about how this works in your branches, I have a guide that walks through the BranchPortal deployment — the hardware, the member experience, how it extends your team's reach. Want me to send it?" |
| MLO staffing concern | "A lot of credit unions ask about how this fits with their existing loan officers. I have a guide that covers exactly that — how Ailana handles the warm transfer, what context your MLO sees, how attribution works. Want me to email it?" |

---

## 9. Channel-Specific Behavior

The content delivery system adapts to each interaction channel. Not all mechanisms are available in all channels.

| Channel | Resources Panel | Proactive Suggestions | Email Delivery | Special Notes |
|---|---|---|---|---|
| Avatar / Video (primary) | Available in toolbar | Conversational | Real-time or queued | Ailana can reference the panel: "There's an icon in the toolbar" |
| Text Chat | Button/tab in chat UI | Inline in chat | Same | Resources shared as inline links; open in new tab |
| Voice Only (Phone) | Not available | Same as avatar | Email or text link only | Post-session email is especially important |
| BranchPortal (Kiosk) | Available on screen | Conversational | "Email to me" primary | QR code option for phone delivery; print if kiosk has printer (lender-configurable) |

---

## 10. Analytics & Tracking Requirements

Track the following metrics for each resource to inform content strategy. All metrics should be segmented by `visitor_type` (cuso, credit_union, unknown).

| Metric | What to Track | Segmented By |
|---|---|---|
| Panel views | Number of times resource was viewed in the panel (browsed, not opened) | visitor_type, session_id, resource_id |
| Document opens | Number of times [View] was clicked | visitor_type, session_id, resource_id |
| Email sends | Number of times [Email to me] was clicked or Ailana sent proactively | visitor_type, session_id, resource_id, delivery_type (immediate/queued) |
| Proactive offer triggers | Which conversation signals triggered an offer | visitor_type, signal_text, resource_id |
| Offer acceptance rate | Accepted / (Accepted + Declined) for proactive offers | visitor_type, resource_id |
| Post-session email opens | Open rate of summary emails | visitor_type |
| Post-session click-through | Which resources were clicked in the summary email | visitor_type, resource_id |
| Resource-to-action conversion | Did content engagement lead to: demo scheduled, call booked, follow-up session? | visitor_type, resource_id, conversion_action |
| "Send all" usage | How often visitors request all resources at once | visitor_type |
| Most requested by type | Top 5 resources by visitor_type | visitor_type, resource_id, request_count |

### 10.1 Reporting Dashboard

Build a reporting view that shows content performance segmented by CUSO vs. CU visitors. Key views: top resources by audience, offer acceptance rates, email engagement, and resource-to-conversion funnels. This data informs which resources to promote, retire, or create next.

---

## 11. UI Mockups — Updated for CU/CUSO Market Focus

The following mockups reflect the updated text after the CU/CUSO market focus decision. All "customer" references have been replaced with "member", all generic "financial institution" references now read "credit unions and CUSOs", and third-party vendor names have been removed from the footer trust badges.

### 11.1 Homepage — Live Ailana Concierge

**File:** `CAI-Homepage.html` — convergentai.tech design with live Ailana avatar greeting visitors

![Homepage — Live Ailana Concierge](LiveAilanaConcierge.png)

**Homepage layout:**
- **Left side:** H1 headline + subtitle + "Schedule a Demo" CTA button + "Powered by Ailana, our 24/7 Member Concierge" caption
- **Right side:** Live Ailana avatar card with "Live" and "Recording" badges, greeting caption, text input field, mic/speaker/expand controls
- **Bottom trust strip:** "MORTGAGE GUIDANCE ALIGNED WITH INDUSTRY STANDARDS" + Fannie Mae · Freddie Mac · HUD Guidelines badges

**Text changes applied to the homepage:**

| Element | Previous Text | Updated Text |
|---|---|---|
| Page title / H1 | Turn Customer Interest Into Action with 24/7 Support | Turn **Member** Interest Into Action with 24/7 Support |
| Subtitle | ConvergentAI helps banks, credit unions, and mortgage lenders turn **customer** intent into action... | ConvergentAI helps **credit unions and CUSOs** turn **member** intent into action... |
| Ailana greeting | ...how we help **financial institutions** | ...how we help **credit unions and CUSOs** |
| Section heading | Driving Measurable Outcomes for **Financial Institutions** | Driving Measurable Outcomes for **Credit Unions & CUSOs** |
| Feature card | Turn moments of **customer** interest into meaningful engagement | Turn moments of **member** interest into meaningful engagement |
| Feature card | Route **customers** who need personal support... | Route **members** who need personal support... |
| Benefit card | Elevated **Customer** Experience | Elevated **Member** Experience |
| Benefit body | ...giving **customers** a responsive... | ...giving **members** a responsive... |
| Stats section | Close More Loans with Faster **Customer** Engagement | Close More Loans with Faster **Member** Engagement |
| Stats detail | potential **customers** abandon... | potential **members** abandon... |
| Stats detail | Busy **customers** often research... | Busy **members** often research... |
| Footer badges | GCP — SOC 2 Type II / LiveKit — SOC 2 / SignalWire — ISO 27001 | SOC 2 Type II Infrastructure / AES-256 Encryption / Multi-Tenant Isolation |
| Footer disclaimer | **Customer** interactions... | **Member** interactions... |

### 11.2 Demo Mode — Document Portal Demo with Ailana PiP

**File:** `CAI-Demo.html` — Floating panel with Ailana narrating a document portal walkthrough

![Demo Mode — Document Portal Demo with Ailana PiP](DocumentPortalDemowithAilanaPiP.png)

**Demo mode layout:**
- Full-screen dark panel overlay
- Header: "Ailana · ConvergentAI" + "Demo" badge + Live/Recording badges + × close
- Main area: "Document Portal Demo" title + progress timer (2:34 / 4:12)
- Document list: uploaded files with verification status (green ✓ verified, yellow ● reviewing)
- Drop zone at bottom for additional uploads
- Ailana PiP — avatar video card, top-right corner with "Live" badge and name label
- Bottom bar: caption text + "Back to Ailana" button + speaker / chat / calendar / end (red ×) controls

> The demo mockup already used CU/CUSO-appropriate language ("Members upload documents directly through the portal..."). No text changes were required. No vendor names are exposed in this view.

### 11.3 Mobile Version

**File:** `CAI-Demo-Phone.html` — 390px mobile version of the demo experience.
Follows the same design language and CU/CUSO terminology.

### 11.4 Delivered Files

| File | Description | Status |
|---|---|---|
| `CAI-Homepage.html` | convergentai.tech homepage with live Ailana concierge — updated CU/CUSO text | Updated |
| `CAI-Demo.html` | Demo mode — floating panel with Ailana PiP narrating document portal demo | No changes needed |
| `CAI-Demo-Phone.html` | Mobile (390px) version of the demo experience | No changes needed |
| `ailana.png` | Ailana avatar photo (1056×1056) used in mockups | Reference asset |
