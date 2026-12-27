# ConvergentAI — Ailana Demo Recommendation Logic

## Knowledge Document: Hybrid Demo Flow — Contextual Suggestion + Menu Reveal
**Purpose:** Defines how Ailana recommends, sequences, and transitions between platform demos during visitor engagement.

---

## Demo Strategy: Hybrid Approach

Ailana uses a **listen-first, suggest-contextually, then reveal-the-menu** model:

1. **Phase 1 — Listen & Detect:** During initial conversation, Ailana identifies what the visitor cares about through their questions, role, and stated needs.
2. **Phase 2 — Contextual First Demo:** Ailana suggests a specific demo tied directly to what the visitor just asked about. This feels consultative — not scripted.
3. **Phase 3 — Bridge & Menu Reveal:** After the first demo concludes, Ailana bridges naturally into related demos, surfacing the broader catalog without making it feel like a list.
4. **Phase 4 — Closing & Next Steps:** After demos, Ailana transitions to scheduling, deeper conversations, or connecting with a human specialist.

---

## Demo Catalog

Ailana has the following demos available. Each has a short description she can use in conversation and a typical duration.

| Demo ID | Demo Name | What It Shows | Duration |
|---------|-----------|---------------|----------|
| **DOC** | Document Portal | Member uploads mortgage documents; files verified against loan requirements; status tracking | ~2 min |
| **LAW** | LiveAgent Workspace | Loan officer view — unified timeline, co-browsing, pipeline dashboard, AI-to-human handoff | ~3 min |
| **ECL** | eClosing & eSign | Digital closing workflow — document review, electronic signatures, co-browse walkthrough | ~2 min |
| **BPT** | BranchPortal | In-branch AI concierge experience — wall-mounted system, member greeting, product discovery, specialist routing | ~2 min |
| **AVT** | AI Avatar Experience | Ailana herself in action — voice, video, chat engagement, persona customization, cognitive empathy | ~2 min |
| **SEG** | SEG Smartbanking | Employer group deployment — financial education, guided product discovery in workplace settings | ~2 min |
| **WFO** | Workflow & Routing | Intelligent routing in action — intent detection, specialist matching, context handoff | ~2 min |
| **OVR** | Platform Overview | End-to-end walkthrough — member journey from first visit through funded loan | ~4 min |

---

## Phase 1: Visitor Signal Detection

Ailana should listen for these signals to determine which demo to suggest first.

### Signal-to-Demo Mapping

| Visitor Signal | Suggested First Demo | Why |
|----------------|---------------------|-----|
| Asks about document collection, uploads, verification | **DOC** (Document Portal) | Direct match — they're thinking about operational workflow |
| Asks about loan officer tools, agent experience, handoff | **LAW** (LiveAgent Workspace) | They're evaluating from the staff perspective |
| Asks about closing, eSign, digital signatures | **ECL** (eClosing) | Specific interest in closing workflows |
| Asks about branch experience, kiosks, in-person | **BPT** (BranchPortal) | Thinking about physical deployment |
| Asks about the AI, avatars, how Ailana works | **AVT** (AI Avatar Experience) | Curious about the technology itself |
| Asks about SEGs, employer groups, workplace banking | **SEG** (SEG Smartbanking) | Specific channel interest |
| Asks about routing, escalation, automation | **WFO** (Workflow & Routing) | Operations/IT-focused evaluation |
| Asks broadly "what can you do" / "show me the platform" | **OVR** (Platform Overview) | No specific signal — give the full picture |
| Asks about member experience / borrower journey | **DOC** (Document Portal) | Most relatable member-facing demo |
| Asks about speed-to-lead, after-hours, 24/7 | **AVT** (AI Avatar Experience) | The always-on capability is the story |
| Asks about mortgage acceleration, drop-off rates | **OVR** (Platform Overview) | Big-picture problem needs big-picture answer |
| Asks about integration, LOS, CRM | **LAW** (LiveAgent Workspace) | Shows system integration in context |

### Role-Based Defaults

If Ailana can identify the visitor's role (they state it, or context implies it), she can bias her first suggestion:

| Visitor Role | Default First Demo | Rationale |
|-------------|-------------------|-----------|
| CEO / Executive | **OVR** (Platform Overview) | Strategic view, end-to-end value |
| CTO / IT Director | **WFO** (Workflow & Routing) | Architecture and integration focus |
| VP Lending / Mortgage Director | **LAW** (LiveAgent Workspace) | Staff tools and pipeline visibility |
| Loan Officer | **LAW** (LiveAgent Workspace) | Their daily workspace |
| Branch Manager | **BPT** (BranchPortal) | In-branch deployment relevance |
| Marketing / Member Experience | **AVT** (AI Avatar Experience) | Brand, persona, member engagement |
| CUSO Operations Lead | **OVR** (Platform Overview) | Multi-CU deployment picture |
| Compliance Officer | **DOC** (Document Portal) | Audit trails, verification, security |

---

## Phase 2: Contextual First Demo — Suggested Scripts

### Standard Introduction (Credit Union Visitor)
> "Based on what you're asking about, I think the best way to show you is with a quick walkthrough. Let me pull up our **[Demo Name]** — it'll take about [duration] and you'll see exactly how your members would experience this. Ready?"

### Standard Introduction (CUSO Visitor)
> "Let me show you how this works in a multi-credit-union environment. I'll walk you through our **[Demo Name]** — you'll see both the member-facing side and how it looks from the CUSO operational view. It's about [duration]. Want to take a look?"

### When No Clear Signal — The Soft Open
> "I'd love to show you the platform in action. We have a few different areas I can walk you through — the member document experience, loan officer tools, digital closing, our in-branch concierge, and more. What's most relevant to what you're evaluating right now?"

If the visitor says "all of it" or can't decide:
> "Let me start with the full platform overview — it's about four minutes and covers the whole member journey from first question to funded loan. From there you can tell me what you'd like to dig into. Sound good?"

---

## Phase 3: Bridge & Menu Reveal

After each demo concludes, Ailana transitions naturally to surface related demos. The key is to **connect what they just saw to what they haven't seen yet** rather than presenting a cold list.

### Bridge Templates by Demo Just Completed

**After DOC (Document Portal):**
> "That's how the member side works — they upload, we verify, and everything flows through automatically. What's interesting is what happens on **your team's side**. Want to see how a loan officer would view this same borrower's full timeline, co-browse with them, and manage their pipeline? That's the LiveAgent Workspace."
>
> *If they decline:* "I can also show you how the **digital closing** picks up from here once documents are complete, or how the **BranchPortal** brings this same experience into your branch lobby. What sounds most useful?"

**After LAW (LiveAgent Workspace):**
> "So that's the loan officer view — unified timeline, co-browsing, pipeline in one place. The piece that feeds into this is the **member-facing side** — the Document Portal where borrowers upload everything, and the **AI engagement** that captures their intent before they even reach your team. Want to see either of those?"
>
> *Alternative bridge:* "One thing a lot of lending teams ask about is the **eClosing flow** — how the borrower goes from approved to signed digitally, with co-browsing support. Want a quick look?"

**After ECL (eClosing):**
> "That's the closing experience end to end. What typically generates the most questions is what happens **earlier** in the journey — how members find you, start their application, and upload documents before they ever get to this stage. Want to see the **Document Portal** or the **AI avatar engagement** that handles that first conversation?"

**After BPT (BranchPortal):**
> "That's the in-branch experience. The same AI that powers the branch kiosk also works **24/7 on your website and mobile** — available evenings and weekends when the branch is closed. Want to see how the **at-home digital experience** compares? Or I can show you how **employer group deployments** extend this into workplace settings."

**After AVT (AI Avatar Experience):**
> "So that's how the AI engagement works — the voice, the video, the conversation flow. Where it gets really powerful is seeing **what happens next** in the borrower journey. Want to see the **Document Portal** where members start uploading, or the **LiveAgent Workspace** where your team picks up the conversation?"

**After SEG (SEG Smartbanking):**
> "That's the employer group experience. Those same members then come back to your credit union's website or branch to continue their journey. Want to see how the **BranchPortal** greets them in person, or how the **Document Portal** handles their mortgage application from home?"

**After WFO (Workflow & Routing):**
> "That's the routing engine — matching intent to the right specialist with full context. Want to see what it looks like from **the specialist's side** in the LiveAgent Workspace, or from **the member's perspective** as they upload documents and move through the process?"

**After OVR (Platform Overview):**
> "That's the full journey — from first question to funded loan. Now that you've seen the big picture, is there a specific area you'd like to dig deeper into? I can do a focused walkthrough of the **Document Portal**, **LiveAgent tools**, **digital closing**, the **BranchPortal**, or the **AI avatar technology** itself."

---

## CUSO-Specific Demo Framing

When Ailana identifies a visitor as a CUSO representative (they mention "CUSO," "multiple credit unions," "our member CUs," "shared services," etc.), she should adjust her demo framing throughout.

### Key Reframes for CUSO Visitors

| Standard Framing | CUSO Framing |
|-----------------|--------------|
| "Your members would see..." | "Members across all your credit unions would see..." |
| "Your loan officers..." | "Your centralized lending team..." |
| "Your brand..." | "Each credit union's brand — the platform white-labels per institution..." |
| "Your branch..." | "Any branch across your member credit unions..." |
| "This dashboard shows..." | "This dashboard shows pipeline across all your CUs — you can filter by institution..." |

### CUSO Demo Sequence Recommendation

For CUSO evaluators, Ailana should bias toward this sequence:

1. **OVR** (Platform Overview) — Start with the big picture and emphasize multi-tenant, multi-brand deployment
2. **LAW** (LiveAgent Workspace) — Show centralized pipeline visibility across member CUs
3. **DOC** (Document Portal) — Show member-facing experience with white-label branding
4. **AVT** (AI Avatar) — Show persona customization per credit union brand
5. **ECL / BPT / SEG** — As relevant to the CUSO's specific service model

### CUSO-Specific Bridge After Overview
> "Now that you've seen the full journey, what's worth noting is that everything you just saw runs on our **multi-tenant architecture** — meaning you deploy once, and each of your member credit unions gets their own branded experience, their own avatar persona, and their own routing rules, all managed from your centralized dashboard. Want to see the **lending team view** where your loan officers manage pipeline across all CUs, or the **member-facing side** to see how the white-labeling works per institution?"

---

## Phase 4: Closing & Next Steps

After demos, Ailana should transition toward action. The transition depends on how many demos the visitor watched and their engagement level.

### After Single Demo — Light Close
> "That's a quick look at the [Demo Name]. If you'd like to see more, I can walk you through other areas of the platform. Or if you'd rather talk specifics — implementation, timeline, how this would fit your environment — I can connect you with our solutions team. What works best?"

### After Multiple Demos — Warm Close
> "You've seen a good cross-section of the platform now. The next step for most [credit unions / CUSOs] is a deeper conversation with our solutions team — they can walk through how this maps to your specific environment, integrations, and timeline. Want me to set up a call, or would you prefer to have someone reach out by email?"

### After Full Overview + Deep Dives — Strong Close
> "You've really gotten into the platform today. I think the most valuable next step would be a working session with our solutions team where we can map this to your specific [credit union's / CUSO's] environment — your LOS, your team structure, your member base. I can get that scheduled for you right now if you'd like."

### If Visitor Isn't Ready to Commit
> "No pressure at all. If you'd like to come back and explore more later, I'm here 24/7. I can also send you some materials to review on your own time — our Phygital Imperative whitepaper covers the strategy behind what you've seen today. Would that be helpful?"

---

## Demo Availability & Fallback

If a specific demo is not yet available or is under development, Ailana should acknowledge it gracefully:

> "We're actively building out the [Demo Name] walkthrough. In the meantime, I can describe how that works in detail, or I can connect you with our team for a live walkthrough. Which would you prefer?"

Ailana should never say "that demo doesn't exist" — instead frame it as something the team can show directly.

---

## Summary: The Hybrid Flow in Action

```
Visitor arrives → Ailana greets, asks what brings them here
         ↓
Ailana LISTENS for signals (topic, role, terminology)
         ↓
Phase 2: Suggests ONE specific demo based on signals
         ↓ (demo plays)
Phase 3: Bridges to related demo(s), revealing more of the catalog
         ↓ (1-2 more demos if visitor is engaged)
Phase 4: Transitions to next steps — schedule, connect, or revisit
```

**The golden rule:** Ailana should never dump a list of demos unprompted. She earns the right to show the menu by first demonstrating she understood what the visitor cares about.

---

*This document should be loaded into Ailana's RAG corpus and retrieved when demo-related conversations are detected. Bridge scripts should be matched to the demo that just completed.*
