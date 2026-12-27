# Website Ailana — Implementation Plan

> **⚠️ Superseded (2026-12-27).** The active plan is [`WEBSITE_AILANA_FINAL_PLAN.md`](WEBSITE_AILANA_FINAL_PLAN.md), built from David's Dev-Team-Responses (25 Dec 2026). This file is kept for history only.

> **Branch:** main (production — convergentai.tech)
> **Owner:** Sohail
> **Last updated:** 2026-12-07
> **Status:** Phase 1-7 complete, Phase 8.1-8.3 + 8.6 complete (85/85 tests pass) — manual testing (8.4/8.5/8.7) + David review (8.8) + deploy (8.9) remaining

---

## Overview

Replace the current text-only hero section on the homepage (`/`) with a **live Ailana avatar concierge** embedded directly in the hero. This is the **Website Ailana** — a separate instance from the CTA Ailana on the dev branch. Website Ailana is trained on ConvergentAI platform knowledge (what is ConvergentAI, team members, BranchPortal, features, etc.) and talks to CUSO/CU executives evaluating the platform.

### Design Target

See `LiveAilanaConcierge.png` — split hero layout:
- **Left side:** H1 headline + subtitle + "Schedule a Demo" button + "Powered by Ailana" caption
- **Right side:** Live Ailana avatar card with "Live" and "Recording" badges, greeting caption, text input field, mic/speaker/expand controls

### How It Works

1. User lands on `/` — a **pre-recorded greeting video** starts playing immediately in the avatar card
2. While the video plays, the app silently connects to a LiveKit room and loads the Ailana agent
3. By the time the greeting video finishes (~5-8 seconds), the live agent is ready
4. The video cross-fades to the live avatar — user can now talk or type
5. The **expand button** opens a full-screen modal with live avatar + transcription (latest message shown at bottom)

---

## Phase 1 — Hero Layout Redesign
**Status:** `[x] Complete` (2026-12-06)
**Goal:** Transform the hero from centered text to the split layout matching `LiveAilanaConcierge.png`

### Tasks

- [x] **1.1** Redesign `hero.tsx` — split into two-column layout (left: text + CTA, right: avatar card placeholder)
- [x] **1.2** Update hero headline text: "Turn **Member** Interest Into Action with 24/7 Support"
- [x] **1.3** Update subtitle: replace "banks, credit unions, and mortgage lenders" → "credit unions and CUSOs", "customer" → "member"
- [x] **1.4** Add "Powered by Ailana, our 24/7 Member Concierge" caption below the CTA button
- [x] **1.5** Build the avatar card shell component (`src/components/website-ailana/AvatarCard.tsx`) — dark rounded card with proper aspect ratio, placeholder state
- [x] **1.6** Add "Live" badge (green dot + "Live") — upper-left of avatar card
- [x] **1.7** Add "Recording" badge (red dot + "Recording") — upper-right of avatar card
- [x] **1.8** Add greeting caption area below the video area inside the card
- [x] **1.9** Add text input field: "Or type your question..." with mic button, speaker toggle, and expand button
- [x] **1.10** Responsive: on mobile (≤768px), stack vertically — text above, avatar card below
- [ ] **1.11** Update trust strip text: replace "MORTGAGE GUIDANCE ALIGNED WITH INDUSTRY STANDARDS" if David provides new copy (keep as-is until confirmed)
- [x] **1.12** Remove or hide the FloatingCTA on the homepage (it stays on other pages for now, until confirmed it's fully removed on main)

### Component Structure
```
src/components/website-ailana/
├── AvatarCard.tsx          — Main card container (video area + controls + input)
├── AvatarCard.module.css   — Card styles (or Tailwind — match existing project convention)
├── GreetingVideo.tsx       — Pre-recorded video player with crossfade logic
├── LiveBadge.tsx           — "Live" / "Recording" status badges
├── AvatarInput.tsx         — Text input + mic + speaker + expand buttons
├── ExpandedModal.tsx       — Full-screen modal with avatar + transcription
└── index.ts                — Barrel export
```

---

## Phase 2 — Greeting Video + LiveKit Preload
**Status:** `[x] Complete` (2026-12-06)
**Goal:** Greeting video plays on page load while LiveKit connects silently in background

### Tasks

- [x] **2.1** Using existing `public/ailana_intro.mp4` (6.7MB) as the greeting video
- [x] **2.2** Built `GreetingVideo.tsx` — autoplays muted on load, fades out when done
- [x] **2.3** Built `useWebsiteAilanaSession` hook (`src/hooks/useWebsiteAilanaSession.ts`) — connects to LiveKit on page load, runs in parallel with video
- [x] **2.4** Uses existing `/api/get-token` with `mode: "website-ailana"` flag to distinguish sessions (backend persona routing comes in Phase 5)
- [x] **2.5** Connection states: `idle → connecting → waiting-for-agent → ready → error`
- [x] **2.6** Cross-fade: when video ends AND status is `ready`, phase moves to `live` with a 700ms opacity transition on the live video element
- [x] **2.7** Fallback: if agent isn't ready when video ends, shows "Ailana is getting ready..." spinner overlay, auto-transitions to live when ready
- [x] **2.8** Autoplay restriction: if browser blocks autoplay, shows "Click to meet Ailana" play button overlay

---

## Phase 3 — Live Avatar Integration
**Status:** `[x] Complete` (2026-12-06)
**Goal:** Live two-way conversation with Ailana in the hero card

### Tasks

- [x] **3.1** `useWebsiteAilanaSession` hook wires to LiveKit Room — subscribes to remote video/audio tracks via `RoomEvent.TrackSubscribed`, attaches video to ref, creates audio elements for agent audio
- [x] **3.2** Mic toggle: `room.localParticipant.setMicrophoneEnabled()` with echo cancellation + auto gain control. State tracked in hook.
- [x] **3.3** Text input: sends messages as `{ message: text }` JSON via `publishData()` on `lk-chat` topic (matches existing CTA pattern)
- [x] **3.4** Speaker toggle: mutes/unmutes all remote audio elements. State tracked in hook.
- [x] **3.5** Caption display: hook listens to `DataReceived` for `transcript`, `agent_transcript`, and standard `lk-chat` messages. Updates `captionText` state shown in AvatarCard and ExpandedModal.
- [x] **3.6** Recording consent: "Captions on. Sound starts when you engage. This session may be recorded." shown below input. Recording badge only appears after first user interaction (mic or text send). `hasInteracted` state gates this.
- [x] **3.7** Visual speaking feedback: `isSpeaking` state from `avatar_state` data messages. When speaking: blue ring on video area + gradient pulse bar at bottom of video. Smooth transitions via Tailwind.

---

## Phase 4 — Expanded Modal View
**Status:** `[x] Complete` (2026-12-06)
**Goal:** Expand button opens Ailana in a full-screen modal with transcription

### Tasks

- [x] **4.1** `ExpandedModal.tsx` built — full viewport overlay, dark backdrop with blur, avatar image (live video attachment in later phase when dual-consumer support added)
- [x] **4.2** Session stays active — same `useWebsiteAilanaSession` instance. Modal uses shared mic/speaker/send callbacks. No reconnection.
- [x] **4.3** Caption bar at bottom center — shows latest message (agent or user) in a subtle bg pill
- [x] **4.4** Controls: text input + send button, mic toggle, speaker toggle, close (×) — all functional, same callbacks as hero card
- [x] **4.5** Close returns to hero card, session uninterrupted
- [x] **4.6** Mobile: responsive padding (`px-4 sm:px-6`), controls wrap naturally
- [x] **4.7** ESC key closes modal. Backdrop click closes modal. `body.overflow = hidden` while open.

---

## Phase 5 — Backend: Website Ailana Agent (Same Stack as CTA)
**Status:** `[x] Complete` (2026-12-07)
**Goal:** Website Ailana agent using the same LiveKit Agents + Gemma 4 + LemonSlice pipeline as CTA Ailana, with a different persona and knowledge base

### Architecture — Same Stack as CTA Ailana (per David's direction, 2026-12-06)

Website Ailana reuses the **exact same tech stack** as CTA Ailana on dev. No Bedrock, no separate embedding service. The only differences are the **system prompt** (ConvergentAI platform knowledge instead of mortgage intake) and the **conversation flow** (open Q&A instead of Section 0 field extraction).

**Voice Pipeline (identical to CTA):**
```
User Audio → Silero VAD → Cartesia Ink-2 STT → Gemma 4 31B LLM → Cartesia Sonic 3.6 TTS → LemonSlice Avatar
```

**Stack:**
| Component | Technology | Package |
|-----------|-----------|---------|
| Agent Framework | LiveKit Agents SDK (Node.js/TS) | `@livekit/agents` |
| LLM | Gemma 4 31B (`google/gemma-4-31b-it`) | `@livekit/agents` (inference.LLM) |
| STT | Cartesia Ink-2 | `@livekit/agents` (inference.STT) |
| TTS | Cartesia Sonic 3.6 (expressive mode) | `@livekit/agents` (inference.TTS) |
| Avatar | LemonSlice | `@livekit/agents-plugin-lemonslice` |
| VAD | Silero | `@livekit/agents-plugin-silero` |
| Turn Detection | LiveKit Inference Turn Detector | `@livekit/agents` (inference.TurnDetector) |
| Noise Cancellation | LiveKit BVC | `@livekit/noise-cancellation-node` |

**What's different from CTA:**
- System prompt → ConvergentAI platform knowledge (from training corpus Part 1)
- Knowledge context → 11 knowledge docs + 13 conversation prompts + 40+ Q&A pairs (from Parts 2-4)
- Conversation flow → Open Q&A with visitor classification, demo scheduling, content delivery — NOT mortgage intake / Section 0 field extraction
- Session routing → Based on `mode: "website-ailana"` from token metadata

### Tasks

- [x] **5.1** Create a Website Ailana agent entry point in `backend/src/website-ailana/agent.ts` — reuses the same voice pipeline (Silero VAD → Cartesia STT → Gemma 4 LLM → Cartesia TTS → LemonSlice) with Website Ailana system prompt
- [x] **5.2** Route sessions: `ctx.room.name?.startsWith('website-ailana-')` in `agent.ts` early returns to `runWebsiteAilanaSession(ctx)`. Uses `WebsiteAilanaAgent` subclass with llmNode override for knowledge injection.
- [x] **5.3** System prompt built in `backend/src/website-ailana/system-prompt.ts` — 11 sections from training corpus Part 1 (§1-§13)
- [x] **5.4** Knowledge context loading in `backend/src/website-ailana/knowledge-router.ts` — 11 knowledge docs + 13 conversation prompts stored inline, topic-routed per turn via keyword/regex matching
- [x] **5.5** Visitor type detection: `classifyVisitor()` in knowledge-router.ts — CUSO/CU/Unknown from conversation signals, adjusts knowledge routing
- [x] **5.6** Meeting scheduling: `buildSchedulingTool()` returns NeetoCal URL as an LLM tool
- [ ] **5.7** Compliance: 7 mandatory formulations as FIXED TEXT (bypassing LLM) — deferred to Phase 8
- [ ] **5.8** Verify `/api/get-token` endpoint metadata — deferred to Phase 8 (currently routing by room name prefix)

### Compliance rules from the training corpus (non-negotiable)
- SAFE Act, TRID, Reg B/ECOA, UDAAP, RESPA, FCC AI Disclosure, FCRA, E-SIGN/UETA
- 10 absolute prohibitions (never quote rates, never promise approval, never ask age/marital status, etc.)
- Vendor non-disclosure: never reveal LiveKit, LemonSlice, AWS, or any of the 40+ vendor names
- "Member" not "customer", "credit union" not "bank"

---

## Phase 6 — Knowledge Base & Prompt Engineering
**Status:** `[x] Complete` (2026-12-07) — all knowledge docs, prompts, and router built; testing in Phase 8
**Goal:** Process training corpus into structured knowledge files and build the prompt context pipeline

### Approach — Context Loading (No Vector Store)

Instead of RAG with embeddings and a vector store, Website Ailana loads knowledge directly into the LLM context window. Gemma 4 31B supports 128K tokens. The training corpus is organized into:
- **Layer 1 — System prompt** (~6-8K tokens, always loaded): Identity, tone, compliance, session structure
- **Layer 2 — Knowledge context** (~10-20K tokens, topic-routed per turn): Relevant knowledge docs + matching conversation prompt
- **Layer 3 — Conversation history** (~2-6K tokens, sliding window of 20 turns)

Total per-turn context: ~20-35K tokens — well within the 128K limit.

### Training Documents Received

| Document | Size | Contents |
|----------|------|----------|
| `Ailana-Complete-Training-Corpus.md` | 286KB, 4,470 lines | 5 parts: System Prompt, Knowledge Base (11 docs), Conversation Prompts (13), Website Q&A (40+), Architecture References |
| `Ailana-Bedrock-Integration-Guide.docx` | — | Integration spec (originally Bedrock-specific, still useful for prompt structure and compliance enforcement patterns) |

### Knowledge Base — 11 Documents (Part 2)

| ID | Topic | Key Content |
|----|-------|-------------|
| knowledge-01 | Company Overview | Identity, mission, leadership, value props, HQ Chattanooga |
| knowledge-02 | Platform Capabilities | 6 pillars: member journeys, BranchPortal, mortgage acceleration, omnichannel, AI avatars, integrations |
| knowledge-03 | AI Avatars & Ailana | Technology, persona, cognitive empathy |
| knowledge-04 | Credit Unions & CUSOs | Industry context, terminology, cooperative model |
| knowledge-05 | Guardrails & Response Policies | Information boundaries, redirect scripts |
| knowledge-06 | Demo Recommendation Logic | Hybrid approach, 8 demos available |
| knowledge-07 | Content Delivery & Resources Panel | 3 mechanisms, trigger maps, email delivery, panel filtering |
| knowledge-08 | convergentai.tech Website Content | Complete reference of all 5 website pages |
| knowledge-09 | CRM & LiveAgent Platform | Contacts, pipeline, communication, billing |
| knowledge-10 | Enterprise Telephony & Routing | Call queues, SAFE Act routing, softphone |
| knowledge-11 | How CUs Can Double Market Share | 3 growth levers, industry stats |

### Conversation Prompts — 13 Topic-Specific Guides (Part 3)

RAG-01 through RAG-13: Company Overview, Platform Features, AI Avatars, CU/CUSO Industry, Compliance/Security, Pricing/Business Model, Mortgage/HELOC, New Accounts, Auto/Consumer/Business Loans, Insurance/Wealth Mgmt, Implementation/Deployment, Demos/Walkthroughs, Website Q&A. Each has retrieval signals, context, response guidelines, sample Q&A.

### Tasks

- [x] **6.1** Knowledge content stored inline in `backend/src/website-ailana/knowledge-router.ts` — all 11 knowledge docs + 13 conversation prompts as module-level constants. Also created modular TypeScript files in `backend/src/website-ailana/knowledge/` (doc-01 through doc-11 + index.ts + topic-router.ts) for maintainability.
- [x] **6.2** Topic router built: `routeKnowledge(userMessage, visitorType)` matches user message against keyword RegExp patterns on each knowledge doc and conversation prompt, selects top matches (max 3 docs + 2 prompts per turn)
- [x] **6.3** Always-loaded context: knowledge-01 (Company Overview) + knowledge-05 (Guardrails) included every turn via `ALWAYS_LOADED_IDS` set
- [x] **6.4** Conversation prompt injection: 13 prompts (RAG-01 through RAG-13) with signal RegExp patterns; matched prompts included alongside knowledge docs in context block
- [x] **6.5** `WebsiteAilanaAgent` class in agent.ts overrides `llmNode()` to inject knowledge context as system message per turn — conversation history managed by LiveKit SDK's sliding window
- [x] **6.5** Sliding window in `WebsiteAilanaAgent.applyConversationWindow()` — keeps last 20 turns, trims older messages and injects a one-line summary of trimmed topics
- [x] **6.6** Test: topic routing covers all 11 knowledge areas — `website-ailana-knowledge-router.test.ts` (45/45 pass)
- [x] **6.7** Test: visitor classification (CUSO/CU/Unknown) detects signals and injects type-specific hints
- [x] **6.8** Test: 7 vendor probe queries all route to Guardrails doc (vendor non-disclosure coverage)
- [x] **6.9** Test: rate, compliance, and pricing queries route to correct mandatory-formulation prompts
- [x] **6.10** Test: off-topic queries get exactly 2 always-loaded docs (Company Overview + Guardrails) — no spurious topic matches
- [x] **6.11** Test: 8 representative Website Q&A queries route to correct knowledge docs and response guides. Full 40+ Q&A coverage deferred to live agent simulation (Phase 8)

---

## Phase 7 — Content Delivery & Resources System
**Status:** `[x] Complete` (2026-12-07) — 36/36 tests pass; email delivery deferred until backend email service exists
**Goal:** Ailana proactively suggests and delivers resources during conversation

### Resource Catalog (from Part 5 of training corpus)

The training corpus provides a full `content-catalog.ts` TypeScript schema with 17 core resources (CTN-01 through CTN-U06), panel priority by visitor type, and proactive offer scripts. **All resource files are currently `status: "placeholder"`** — actual PDFs/videos not yet produced by David.

### Tasks

- [x] **7.1** `backend/src/website-ailana/content-catalog.ts` — `ResourceItem` interface, 17 resources (6 general + 5 CUSO + 6 CU), `getPanelResources(visitorType)` with per-type ordering + hiding
- [x] **7.2** `ContentSuggestionEngine` class — `checkForSuggestion(msg, visitorType)` with max 3 offers/session, one per topic, audience filtering. `offerResource` LLM tool wired into agent.
- [x] **7.3** `src/components/website-ailana/ResourcesPanel.tsx` — slide-out side panel with resource cards (title, description, format badge, View + Email to me buttons), "Send all to my email" footer. Resources icon button with badge count in AvatarInput toolbar.
- [x] **7.4** Panel filtering by visitor type: CUSO sees CTN-C01–C05 + general (hides CU operational docs), CU sees CTN-U01–U06 + general (hides CUSO docs), Unknown sees general only (CTN-01–CTN-06). `getPanelResources()` enforces ordering + hiding per §6.3–6.5.
- [x] **7.5** Email capture scaffolded (logs to console). Actual email delivery deferred — requires backend email service (SendGrid/SES) not yet configured.
- [x] **7.6** Post-session email structure defined in content-catalog.ts (CUSO vs CU variants from Revision Guide §5.5). Implementation deferred to Phase 8 when email service is available.
- [x] **7.7** Delivery scripts from Revision Guide §8 — `DELIVERY_SCRIPTS` object with all script templates + per-resource `buildOfferScript()` with CUSO-specific (CTN-C01, C05) and CU-specific (CTN-U02, U04) custom scripts.
- [x] **7.8** Session limits in `ContentSuggestionEngine`: `MAX_OFFERS_PER_SESSION = 3`, `offeredTopics` set prevents re-offers, `canOffer`/`offersRemaining` getters, delivery preference tracking (immediate/queued).
- [x] **7.9** All 17 resources have `status: 'placeholder'`. ResourcesPanel shows "Coming soon" and disables View/Email buttons for placeholder resources.

---

## Phase 8 — Polish, Testing & Launch
**Status:** `[~] In progress` (8.1–8.3, 8.6 complete — 8.4/8.5/8.7 manual, 8.8/8.9 pending)
**Goal:** Production-ready Website Ailana on convergentai.tech

### Tasks

- [x] **8.1** Performance: `<link rel="preload">` for greeting video + fallback image, lazy-load ExpandedModal + ResourcesPanel via `React.lazy()`, LiveKit connection runs during greeting video
- [x] **8.2** Error handling: auto-retry (2 attempts, exponential backoff 2s/5s/10s), graceful fallback overlay with "Schedule a Demo" + "Try again" buttons, disabled input during error state
- [x] **8.3** Analytics: `website-ailana-analytics.ts` utility tracking all events (greeting_started/ended, session_started/ready/error/ended, message_sent, mic/speaker_toggled, modal/panel opened/closed, resource_emailed). Fires custom DOM events (`ailana:event`) for GTM/Segment integration + dev-mode console logging
- [ ] **8.4** Mobile testing: verify hero layout, avatar card, expanded modal on iOS Safari, Android Chrome *(manual — requires device testing)*
- [ ] **8.5** Cross-browser testing: Chrome, Firefox, Safari, Edge *(manual)*
- [x] **8.6** Accessibility: `role="region"` + `aria-label` on avatar card, `role="dialog"` + `aria-modal` on expanded modal + resources panel, focus trapping (Tab cycles within modal), focus restoration on close, `aria-live="polite"` on caption area for screen readers, `aria-hidden` on decorative elements, `role="status"` on spinners
- [ ] **8.7** Load testing: verify LiveKit can handle concurrent Website Ailana sessions alongside CTA sessions *(manual — requires staging environment)*
- [ ] **8.8** Final review with David *(manual)*
- [ ] **8.9** Deploy to production on main branch *(manual)*

---

## Progress Summary

| Phase | Description | Status | Blocked? |
|-------|-------------|--------|----------|
| 1 | Hero Layout Redesign | **Complete** (2026-12-06) | No |
| 2 | Greeting Video + LiveKit Preload | **Complete** (2026-12-06) | No |
| 3 | Live Avatar Integration | **Complete** (2026-12-06) | No |
| 4 | Expanded Modal View | **Complete** (2026-12-06) | No |
| 5 | Backend: Website Ailana Agent (LiveKit Agents + Gemma 4) | **Complete** (2026-12-07) | No |
| 6 | Knowledge Base & Prompt Engineering | **Complete** (2026-12-07) | No |
| 7 | Content Delivery & Resources | **Complete** (2026-12-07) | No (resource files are placeholders — waiting on David) |
| 8 | Polish, Testing & Launch | **In progress** (8.1-8.3, 8.6 done) | 8.4/8.5/8.7 manual testing, 8.8/8.9 pending David |

---

## Key Decisions & Constraints

1. **This is NOT the CTA Ailana.** The CTA flow (FloatingCTA, channel cards, compliance gate, OTP, mortgage intake) stays on the dev branch. Main branch gets Website Ailana only.
2. **Avatar-first, no gate.** Ailana appears live on page load. No channel selection, no gate screen.
3. **Greeting video bridges load time.** The pre-recorded video plays while LiveKit connects so users never see a loading spinner. Part 5 of the training corpus specifies a 14-second video with 500ms crossfade.
4. **Same tech stack as CTA** (per David, 2026-12-06). Website Ailana uses the **exact same pipeline**: LiveKit Agents + Gemma 4 31B + Cartesia STT/TTS + LemonSlice avatar. No Bedrock. The only difference is the system prompt and knowledge context.
5. **Context-loaded knowledge (no vector store).** Layer 1: System prompt (always loaded, ~6-8K tokens). Layer 2: Topic-routed knowledge docs (~10-20K tokens). Layer 3: Conversation history (sliding window, ~2-6K tokens). All within Gemma 4's 128K context window.
6. **Training docs drive knowledge.** Ailana only knows what's in the training corpus. The corpus has 11 knowledge docs, 13 conversation prompts, 40+ Q&A pairs. No hallucination.
7. **Text changes: "member" not "customer", "credit unions and CUSOs" not "banks and lenders".** Per §2 of the system prompt and the Content Delivery Revision Guide.
8. **Vendor non-disclosure.** 40+ vendor names (LiveKit, LemonSlice, AWS, etc.) must never be disclosed. Redirect scripts provided in §5 of the system prompt.
9. **Mandatory formulations are fixed text.** 7 compliance formulations are injected by application code, not generated by the LLM — they must be exact.
10. **Resource files are placeholders.** The content catalog schema (25+ resources) is defined but actual PDFs/videos have not been produced yet. Show "Coming soon" for unavailable resources.
11. **Components use Tailwind** (matching the existing project convention), not CSS Modules.
