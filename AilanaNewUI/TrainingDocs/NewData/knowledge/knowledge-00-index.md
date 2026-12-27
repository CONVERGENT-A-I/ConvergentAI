# Ailana Knowledge Base — Index & Gap Analysis

## Document Version: 1.3 (Added Website Content Reference, Prompting System, Multi-Product Scope)
**Generated:** 2026-12-03
**Source:** convergentai.tech content extraction + functional specifications + CUSO/CU market focus
**Market focus (confirmed 2026-11-24):** Mortgage-focused CUSOs and credit unions. IMBs may be entertained in the future.
**Product scope (updated 2026-12-03):** Mortgage, HELOC (full execution). Auto, consumer, business/SBA (informational + human connection). New accounts (onboarding sidekick). Insurance, wealth management (referral & scheduling). Ailana for business members (available). Roadmap: full-execution auto/consumer/business, standalone account-opening app, SEG concierge.

---

## Knowledge Documents — Current

| # | File | Topic | Source | Status |
|---|------|-------|--------|--------|
| 01 | `knowledge-01-company-overview.md` | Company identity, mission, leadership, value props, metrics | convergentai.tech (home + about) | Complete |
| 02 | `knowledge-02-platform-capabilities.md` | Features, integrations, deployment options, LiveAgent, BranchPortal | convergentai.tech (features) | Complete |
| 03 | `knowledge-03-ai-avatar-ailana.md` | Avatar technology, Ailana's identity, persona system, cognitive empathy | convergentai.tech (ai) | Complete |
| 04 | `knowledge-04-credit-unions-cusos.md` | CU/CUSO industry context, terminology, mortgage CUSO value prop | New content (not on website) | Complete |
| 05 | `knowledge-05-guardrails-policies.md` | Information boundaries, redirect scripts, never-disclose rules | New content (policy document) | Complete |
| 06 | `knowledge-06-demo-recommendation-logic.md` | Hybrid demo flow — signal detection, contextual suggestion, bridge scripts, CUSO framing | New content (conversation design) | Complete |
| 07 | `knowledge-07-content-delivery-resources.md` | Content delivery: proactive suggestions, email (immediate/queued), resources panel, CUSO vs. CU visitor distinction, content catalog | New content (delivery design) | Complete |
| 08 | `knowledge-08-website-content.md` | Complete convergentai.tech content reference — every claim, feature, stat, talking point across all 5 pages; website-vs-confirmed-decisions conflict table | convergentai.tech (all pages, fetched 2026-12-03) | Complete |
| 09 | `knowledge-09-crm-liveagent.md` | CRM & LiveAgent platform — contacts, pipeline, communication, notifications, billing, onboarding, multi-tenancy, security | CRM Development Specification (Nov 14, 2026) | Complete |
| 10 | `knowledge-10-telephony-routing.md` | Enterprise telephony & intelligent routing — PBX, call queues, SAFE Act routing, softphone, SMS, three-state MLO routing, voice channel behavior | Functional specs + confirmed architecture (Dec 3, 2026) | Complete |
| 11 | `knowledge-11-cu-market-growth.md` | How CUs can double market share — three levers (win members, deepen relationships, retain for life), 15+ growth concepts, industry stats, go-to-market, launch timeline | "How Ailana Can Help CUs Double Market Share" (Nov 6, 2026) | Complete |

---

## What These Documents Cover

The seven knowledge documents give Ailana the ability to:

- Explain who ConvergentAI is and what the company does
- Describe all major platform features and deployment options
- Talk about herself (Ailana) and the avatar technology
- Speak knowledgeably about credit unions and CUSOs as a market
- Articulate the specific value proposition for mortgage-focused CUSOs
- Use correct CU terminology ("member" not "customer")
- Recommend and sequence demos using a hybrid listen-then-suggest approach
- Bridge between demos with natural transitions that reveal the broader catalog
- Adjust demo framing for CUSO visitors (multi-tenant, white-label, centralized ops)
- Redirect gracefully when asked about pricing, vendors, or sensitive topics
- Reference projected performance metrics with appropriate disclaimers
- Discuss compliance and security posture accurately
- Proactively offer relevant whitepapers and supporting documents during conversation
- Deliver content via email (immediate or queued) based on visitor preference
- Present a filtered resources panel tailored to CUSO vs. credit union visitors
- Distinguish CUSO prospect needs (multi-tenant, governance, portfolio) from CU prospect needs (member experience, branch, MLO integration)
- Track a full content catalog with audience-appropriate filtering

---

## Vendor References — STRIPPED

The following third-party names appeared in convergentai.tech footer trust badges and have been removed from all knowledge documents:

- ~~GCP~~ → Referred to as "enterprise-grade cloud infrastructure"
- ~~LiveKit~~ → Referred to as "real-time communication capabilities"
- ~~SignalWire~~ → Referred to as "voice/communication infrastructure"

Ailana's guardrails document (05) includes explicit redirect scripts for when visitors ask about underlying technology providers.

---

## GAP ANALYSIS — What's Still Needed

### Priority 1: Functional Specification Content
These require access to ConvergentAI's internal functional specification documents:

| Gap | What's Needed | Suggested Document |
|-----|---------------|-------------------|
| Document Portal workflows | Step-by-step upload, verification, status tracking flows | `knowledge-06-document-portal.md` |
| eClosing process | Digital closing workflow, eSign steps, co-browsing during close | `knowledge-07-eclosing.md` |
| LOS adapter capabilities | What LOS integrations support (without naming vendors) | `knowledge-08-integrations.md` |
| CRM integration (BottleCRM) | Member data flow, activity sync, pipeline management | `knowledge-08-integrations.md` |
| Admin/configuration | What admins can customize, multi-tenant config options | `knowledge-09-admin-config.md` |
| AI conversation flows | Decision trees, escalation triggers, guardrail behavior | `knowledge-10-conversation-flows.md` |

### Priority 2: Business Development Content
These require input from leadership/sales:

| Gap | What's Needed | Suggested Document |
|-----|---------------|-------------------|
| Implementation & onboarding | Timeline, phases, IT requirements, training model | `knowledge-11-implementation.md` |
| Competitive positioning | Differentiators (without naming competitors) | `knowledge-12-positioning.md` |
| Use cases & case studies | Real-world scenarios, success stories | `knowledge-13-use-cases.md` |
| FAQ — common questions | Technical requirements, SLA details, data handling | `knowledge-14-faq.md` |

### Priority 3: CUSO-Specific Deepening
These would strengthen the credit union pivot messaging:

| Gap | What's Needed | Suggested Document |
|-----|---------------|-------------------|
| CUSO deployment models | Shared services architecture, white-labeling details | Extend `knowledge-04` |
| CU-specific compliance | NCUA requirements, CU-specific audit expectations | Extend `knowledge-04` |
| Credit union case examples | Hypothetical or real CU deployment scenarios | `knowledge-13-use-cases.md` |
| Community charter vs. field of membership | How different CU charter types affect deployment | Extend `knowledge-04` |

---

## RAG Architecture Recommendation

For the ConvergentAI platform's RAG implementation, these knowledge documents should be:

1. **Chunked by section** — Each `##` heading becomes a retrievable chunk, with the document title and section header as metadata
2. **Tagged with topics** — Each chunk tagged with relevant topics (e.g., "mortgage", "CUSO", "compliance", "BranchPortal") for filtered retrieval
3. **Layered with the system prompt** — Document 05 (guardrails) should be part of Ailana's system prompt, always present. The others should be retrieved via RAG based on conversation context.
4. **Versioned** — As functional specs are added and content evolves, each document should carry a version number and last-updated date

### Suggested RAG Layers

```
┌─────────────────────────────────────────┐
│  LAYER 1: System Prompt (always loaded) │
│  - Ailana identity & persona            │
│  - Guardrails & never-disclose rules    │
│  - Tone & redirect scripts              │
│  - Core disclaimers                     │
└─────────────────────────────────────────┘
            ↓
┌─────────────────────────────────────────┐
│  LAYER 2: RAG Corpus (retrieved)        │
│  - Company overview                     │
│  - Platform capabilities                │
│  - AI avatar technology                 │
│  - CU/CUSO context                      │
│  - Integration details                  │
│  - Use cases & FAQ                      │
│  - (Future: functional spec content)    │
└─────────────────────────────────────────┘
            ↓
┌─────────────────────────────────────────┐
│  LAYER 3: Conversation Context          │
│  - Current session history              │
│  - Member's stated needs/questions      │
│  - Routing decisions in progress        │
└─────────────────────────────────────────┘
```

---

## Next Steps

1. **Review these 5 documents** for accuracy and completeness against what's publicly known
2. **Provide functional specification documents** to build Priority 1 content
3. **Review guardrails document** to confirm all restrictions are correct and complete
4. **Identify any CUSO-specific messaging** from sales/BD team for Priority 2 content
5. **Decide on RAG chunking strategy** when ready to implement in the platform

---

*This index will be updated as new knowledge documents are added.*
