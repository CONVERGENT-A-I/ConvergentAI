# Website Ailana — Final Implementation Plan

**Goal:** finish Ailana on the convergentai.tech homepage so every feature David listed in `NewData/Dev-Team-Responses.md` (25 Dec 2026) works end to end, then prove it with LiveKit simulations.

**Sources (read these before working on a phase):**
- `AilanaNewUI/TrainingDocs/NewData/Dev-Team-Responses.md` — David's answers. **Source of truth when documents disagree.**
- `AilanaNewUI/TrainingDocs/NewData/architecture/greeting-handoff-architecture.md` (v2.0) — timing, failure handling (§4), alerts (§5).
- `AilanaNewUI/TrainingDocs/NewData/core/ailana-system-prompt.md` — §5 vendors, §7 transfer/scheduling/callback, §8 alerts.
- `AilanaNewUI/TrainingDocs/NewData/knowledge/knowledge-01 … 11` — full knowledge documents.
- `AilanaNewUI/TrainingDocs/NewData/architecture/resource-catalog-schema.md` — resource metadata.
- `AilanaNewUI/WebsiteAilanaSimulationPlan.md` — how simulations are run and graded.

**Branch:** `main` (Website Ailana). CTA Ailana stays on `dev` — reuse its code that already exists on `main`, never change CTA behaviour.

---

## Progress tracker

Status values: ⬜ Not started · 🟨 In progress · 🟥 Blocked · ✅ Done

| Phase | What | Blocked by | Status | Done on |
|---|---|---|---|---|
| 1 | Greeting flow, sleep, failure handling | — (D2 for chat-in-fallback only) | ⬜ | |
| 2 | Vendor clean-up, SOC 2 date, "customer" → "member", full knowledge | — | ⬜ | |
| 3 | Meeting booking on Google Calendar | G1 (Google access setup) for the real test | ⬜ | |
| 4 | Live transfer to David | Q1b (sales queue number from Son) | 🟥 | |
| 5 | Team alerts (SIP push via FSPBX + email) | G1 for email | ⬜ | |
| 6 | Callbacks | G1 for email | ⬜ | |
| 7 | Leads (our own CRM lead store) and follow-up email | D1 (CRM scope), G1 for email | ⬜ | |
| 8 | Demos via PDFs/links, resources, mockup and docs | — | ⬜ | |
| 9 | End-to-end local testing and production readiness | Phases 1–8 | ⬜ | |
| 10 | Update simulation scenarios, run simulations, fix, report | Phase 9 | ⬜ | |

Every phase is built and tested with simulation stand-ins first; a phase is only ✅ once it works against the real services on localhost.

---

## Answers from David (27 Dec 2026)

| # | Question | Answer | Effect on the plan |
|---|---|---|---|
| Q1 | FSPBX queue and David's extension | New queue **"ConvergentAI Sales Queue"** being created by Son — **number still to come (Q1b)**. David's extension: **1101** | Alerts and callbacks go to ext 1101 now. Transfer (Phase 4) waits for the queue number |
| Q2 | David's calendar | **david@convergentai.tech** | Book on that calendar. Access is through the backend's Google service account (see G1) — David's own password is **not** used or stored anywhere |
| Q3 | ailana@ mailbox | **ailana@convergentai.tech** exists in Google Workspace | Send all emails as it, display name "Ailana — ConvergentAI" (needs G1) |
| Q4 | SMS for alerts | **No SMS.** Team alerts use SIP via FSPBX, same as the CTA flow. SMS is future work for visitor messaging — out of scope | SMS removed from the plan. All alerts = SIP message to ext 1101 (+ email where listed) |
| Q5 | CRM | **Doesn't exist yet — has to be developed** | Phase 7 builds our own lead store (start of the ConvergentAI CRM). Scope in D1 |
| — | Video failure message | Falling back to voice is preferred; "maybe we should allow chat too" | Voice fallback is built. Chat in the fallback is decision D2 |
| — | Security page SOC 2 date | **Second quarter 2027** | Task 2.10 |
| — | "customer" → "member" | **Yes**, convert across the site | Task 2.11 |

## Still open

| # | Item | Who | Blocks | Status |
|---|---|---|---|---|
| Q1b | ConvergentAI Sales Queue number | Son → David | Phase 4 | Waiting |
| G1 | Google access for the backend: the service account needs Workspace domain-wide delegation for **Calendar** (acting as david@convergentai.tech) and **Gmail send** (acting as ailana@convergentai.tech). Same mechanism the CTA already uses (`GOOGLE_SERVICE_ACCOUNT_JSON` + impersonation) | DevOps / Workspace admin | Real tests of Phases 3, 5 (email), 6, 7 | To request |
| D1 | CRM scope for this release. **Proposed:** a lead record and anonymous session record in our own database, behind a small CRM interface, so the future CRM product (screens, pipeline) plugs in later. Building CRM screens is a separate project | David | Phase 7 scope | To confirm |
| D2 | Chat in the video-failure fallback. Sohail's rule is no text area in the card. **Proposed:** voice-only fallback now; if David wants chat, show Ailana's replies only while the video has failed, inside the existing overlay | Sohail + David | Task 1.12 option | To decide |

---

## Decisions already made

| Decision | Made by | Date |
|---|---|---|
| Remove the pre-recorded intro video; show the CTA logo loader (`LogoLoader`) until Ailana appears | David (meeting) | 2026-12-25 |
| Never show a still photo of Ailana — only the live avatar or the ConvergentAI logo placeholder | David (A2) | 2026-12-25 |
| Text hook: "Would you like to learn how ConvergentAI may be able to help you double your market share?" | David (A) | 2026-12-25 |
| Spoken greeting only after "Speak to Ailana": "Thank you for participating. ConvergentAI's technology can help your credit union or CUSO achieve this objective and much more, ask me how." Skipped if the visitor types first | David (A) | 2026-12-25 |
| One-line AI disclosure under the avatar: "Ailana is an AI assistant." No recording notice on convergentai.tech | David (A4) | 2026-12-25 |
| **No UI redesign.** Keep the existing card. Only add: hook text, disclosure line, "or type a message..." placeholder | Sohail | 2026-12-26 |
| **No chat bubbles / text reply area.** Ailana answers typed messages by voice only | Sohail | 2026-12-26 |
| Sleep screen = logo placeholder + "Speak to Ailana" button (no frozen frame) | Sohail | 2026-12-26 |
| Sleep after 2 min with no engagement (David) **and** after a quiet spell mid-conversation (3 min) | David (A3) + Sohail | 2026-12-26 |
| All transfers, callbacks, meetings and alerts go to David initially; routing built per §7.1 so more people can be added by config | David (B5, C10, C11, D) | 2026-12-25 |
| Ailana available 24/7; never mention business hours | David (B6) | 2026-12-25 |
| Booking inside Ailana = Google Calendar (30 min default, 15 min for quick questions). The site's own "Schedule a Demo" button stays on NeetoCal | David (C9, C10) | 2026-12-25 |
| Ailana may say AWS; every other vendor stays on the never-disclose list | David (G) | 2026-12-25 |
| David's extension 1101 receives all alerts, callbacks and (via the Sales Queue) transfers | David (Q1) | 2026-12-27 |
| Meetings book on david@convergentai.tech; emails send from ailana@convergentai.tech | David (Q2, Q3) | 2026-12-27 |
| No SMS anywhere in this release; team alerts are SIP messages via FSPBX (as in the CTA) | David (Q4) | 2026-12-27 |
| CRM to be developed by us; this release creates the lead store | David (Q5) | 2026-12-27 |
| Video failure: fall back to voice (chat optional — D2) | David | 2026-12-27 |
| Security page SOC 2 target → second quarter 2027 | David | 2026-12-27 |
| Convert "customer" → "member" across the website | David | 2026-12-27 |

---

## Rules for every phase

- **Code decides what happens next.** The LLM turns what the visitor says into structured fields and intents (via tools); code checks availability, confirms, books, transfers and sends. The LLM never claims something happened unless a tool returned success.
- **Compliance:** never collect, store or repeat SSN or a property address; never quote rates; never promise approval; no ECOA/Reg B prohibited questions. Never read back emails or phone numbers aloud.
- **Vendors:** never say LemonSlice, LiveKit, Cartesia, Gemma, FSPBX, FreeSWITCH, Ringotel, NeetoCal, Google Calendar, SignalWire, GCP or any other listed vendor. AWS only.
- **Simulation mocks:** every external call (calendar, FSPBX/ESL, SIP dial, SIP alert messages, email, lead store/database) is mocked when `ctx.simulationContext()` is defined. Scenario `userdata` chooses the mock outcome (e.g. David available / not available / no answer).
- **No credentials** read, printed or committed. New settings are listed for DevOps as environment variable names only.
- **Commits:** small, one category per commit, plain-English message. Only when Sohail asks. Never push without being asked.
- **After each task:** tick it here and update the phase status. After test runs: record results in the phase's "Results" line.

---

## Phase 1 — Greeting flow, sleep and failure handling

**Goal:** the visitor's first experience matches David's three states exactly, with no layout shift and no static photo.

| # | Task | Files | Status |
|---|---|---|---|
| 1.1 | Remove the intro video from the card. Keep `public/ailana_intro.mp4` (dev's CTA uses it). Remove `GreetingVideo` usage | `src/components/website-ailana/AvatarCard.tsx`, `GreetingVideo.tsx`, `index.ts` | ⬜ |
| 1.2 | Connect at page load; show the CTA `LogoLoader` in the avatar space for the first 10 s even if Ailana is ready sooner (fixed absorb window) | `AvatarCard.tsx`, `LogoLoader.tsx` | ⬜ |
| 1.3 | At T+10: live avatar appears silent with idle movement; add the text hook and "Ailana is an AI assistant." line; input placeholder → "or type a message..." Existing Speak button, input, speaker and resources buttons stay as they are | `AvatarCard.tsx`, `AvatarInput.tsx` | ⬜ |
| 1.4 | Late avatar (after T+10): keep the logo placeholder with a soft pulse and "Ailana is joining..." | `AvatarCard.tsx` | ⬜ |
| 1.5 | Audio stays muted until the visitor taps Speak or sends a message (no browser "could not playback audio" errors) | `src/hooks/useWebsiteAilanaSession.ts` | ⬜ |
| 1.6 | "Speak to Ailana" tap: unlock audio, turn on the mic, send `SYSTEM_ENGAGED`. Backend speaks the exact greeting once, only if the visitor hasn't spoken or typed yet. Mic blocked → she still speaks and the visitor can type | hook, `backend/src/website-ailana/agent.ts` | ⬜ |
| 1.7 | Typed first: no scripted greeting, she answers what they typed (voice) | `agent.ts` | ⬜ |
| 1.8 | Backend: seed the text hook into her chat history; filter all `SYSTEM_*` messages so they never reach the LLM as visitor speech; register the message handler before the avatar starts and send `agent_ready`; frontend queues messages until then | `agent.ts`, hook | ⬜ |
| 1.9 | System prompt: replace the "may be recorded" opening with the new opening rules (hook already shown; greeting already spoken; don't re-introduce); keep AI transparency ("I'm Ailana, ConvergentAI's AI assistant…" when asked) | `backend/src/website-ailana/system-prompt.ts` | ⬜ |
| 1.10 | Sleep (no engagement): 2 min after she appears with no tap and no typing → close the session, show logo placeholder + "Speak to Ailana" button. Tap → fresh session; once live she speaks the greeting (the tap is the engagement) | `AvatarCard.tsx`, hook | ⬜ |
| 1.11 | Sleep (quiet conversation): after engagement, 3 min with no speech, typing or Ailana speaking → same sleep screen. Wake → fresh session that receives the earlier conversation (`SYSTEM_RESUME`), no greeting repeat | `AvatarCard.tsx`, hook, `agent.ts` | ⬜ |
| 1.12 | Failure handling without a text area (uses the card's existing overlay/status pill only): **(a)** video not ready by T+15 but Ailana connected → continue voice-only and show David's §4.1 notice (wording adapted: "I'm having a little trouble with my video connection today, but I can still help you by voice — tap Speak to Ailana or type below."); **(b)** video arrives within 60 s → switch to live video; **(c)** nothing connects by T+30 → existing overlay with "I'm having some trouble with our live connection today. Can I schedule a call or demo for you instead?" + Schedule a Demo + Try again; **(d)** connection drops mid-conversation → up to 3 automatic reconnects with history restored, else overlay with "It looks like we lost our video connection. Everything we've discussed is saved. Want to continue by text, or shall I schedule a call?" | `AvatarCard.tsx`, hook | ⬜ |
| 1.13 | Analytics events: hook shown, engaged by voice / by text, fallback shown, slept, woke | `src/lib/website-ailana-analytics.ts` | ⬜ |
| 1.14 | Verify: type-check both sides, `next build`, website unit tests, browser run of each path (tap, type-first, sleep 2 min, sleep mid-conversation, no agent, no avatar) | — | ⬜ |

**1.12(a) per David (27 Dec):** voice fallback is preferred — build it as above. Chat in the fallback is optional (decision D2). If D2 = yes, add task 1.15: while the video has failed only, show Ailana's replies inside the existing overlay and use David's original §4.1 wording ("…I can still help you right here…").

**Done when:** all paths above behave as described on localhost; no static photo appears at any point; no layout jump at T+10.
**Results:** —

---

## Phase 2 — Vendor clean-up and full knowledge

**Goal:** no vendor names anywhere a visitor can see or hear, except AWS; Ailana uses David's full documents.

| # | Task | Files | Status |
|---|---|---|---|
| 2.1 | Security page: provider column → "AWS" / "secure real-time communications infrastructure" / "carrier-grade voice infrastructure"; "GCP VPCs" → "isolated cloud networks"; "Google-managed keys" and "Google Cloud DLP" → vendor-free wording | `src/app/security/page.tsx` | ⬜ |
| 2.2 | Pilot page: "Vault in GCP" → "Vault on AWS" | `src/app/pilot/page.tsx` | ⬜ |
| 2.3 | Footer badges: GCP / LIVEKIT / SignalWire → "SOC 2 Type II Infrastructure / AES-256 Encryption / Multi-Tenant Isolation" | `src/components/footer.tsx` | ⬜ |
| 2.4 | Whitepaper popup: remove "Google Cloud Platform" and "LiveKit" with David's replacements | `src/components/whitepaper-modal.tsx` | ⬜ |
| 2.5 | Ailana: allow AWS with the approved sentence; update never-disclose list to David's §5 list; fix the condensed knowledge-05 that currently bans AWS | `system-prompt.ts`, `knowledge-router.ts` | ⬜ |
| 2.6 | Stop her saying "convergentai.neetocal.com" (interim until Phase 3 replaces the scheduling tool) | `agent.ts` | ⬜ |
| 2.7 | Full knowledge: script that turns `NewData/knowledge/*.md` into a generated TS module (build doesn't copy .md); per-turn budget ~30K chars, full doc if it fits else condensed; knowledge-11 (market share) loaded in the visitor's first 3 turns; knowledge-01/05 stay condensed | `backend/scripts/generate-website-knowledge.mjs`, `knowledge-full.generated.ts`, `knowledge-router.ts` | ⬜ |
| 2.8 | Final sweep: search `src/` and `backend/src/website-ailana/` for every never-disclose name in visitor-facing text | — | ⬜ |
| 2.9 | Verify: website unit tests (knowledge router, content catalog) still pass; add tests for budget + early knowledge-11 | `backend/src/__tests__/` | ⬜ |
| 2.10 | Security page: SOC 2 Type 1 target "Q3 2026" → "second quarter of 2027" (David) | `src/app/security/page.tsx` | ⬜ |
| 2.11 | "customer(s)" → "member(s)" across the website, per knowledge-08's table: home (title, hero "customer intent", throughout), About ("Customer Engagement"), Features, AI pages, footer disclaimer ("Customer interactions"). Also "banks, credit unions, and mortgage lenders" → "credit unions and CUSOs". Legal pages (terms, privacy) are left as they are unless David says otherwise | `src/app/**`, `src/components/**` | ⬜ |

**Done when:** sweep finds no vendor names and no "customer" wording in visitor-facing marketing text; tests pass.
**Results:** —

---

## Phase 3 — Meeting booking on Google Calendar  (real test needs G1)

**Calendar:** david@convergentai.tech. **Sender:** ailana@convergentai.tech, "Ailana — ConvergentAI".

**Goal:** Ailana books a real meeting with David during the conversation, by voice, without any new UI.

| # | Task | Files | Status |
|---|---|---|---|
| 3.1 | Website calendar route: david@convergentai.tech from config (`WEBSITE_CALENDAR_ROUTING_JSON`, keyed by §7.1 queue so others can be added later — kept separate from the CTA's `GOOGLE_CALENDAR_ROUTING_JSON`); reuse `listAvailableSlots` / `createCalendarAppointment` (Meet link) | `backend/src/services/google-calendar.ts` (reuse), new `backend/src/website-ailana/booking.ts` | ⬜ |
| 3.2 | Tool `findMeetingTimes(duration, preferredDay?)`: 30 min default, 15 min if the visitor wants a quick question/overview; Ailana offers 2–3 times | `booking.ts`, `agent.ts` | ⬜ |
| 3.3 | Tool `bookMeeting(slot, name, email, phone?, topic)`: code refuses to book until name + email + slot are present and the visitor confirmed; on success returns the confirmation; on failure Ailana offers another time or a callback | `booking.ts` | ⬜ |
| 3.4 | Email capture: ask the visitor to type their email in the message box (more reliable than speech); never read it back aloud ("I have your contact details") | system prompt, `agent.ts` | ⬜ |
| 3.5 | Confirmation email to the visitor and notification to David, from `ailana@convergentai.tech`, display name "Ailana — ConvergentAI" | `backend/src/services/booking-notification.ts` (reuse/extend) | ⬜ |
| 3.6 | Remove the "Schedule a Demo button / link" scheduling tool and its prompt text; never say NeetoCal or Google Calendar | `agent.ts`, `system-prompt.ts` | ⬜ |
| 3.7 | Simulation mocks: slots list, booking success, booking failure | `backend/src/website-ailana/sim-mocks.ts` (new) | ⬜ |
| 3.8 | Verify on localhost against David's real calendar (test booking, then delete it) | — | ⬜ |

**Done when:** a localhost conversation books a real event with a Meet link, both emails arrive, nothing vendor-named is said.
**Results:** —

---

## Phase 4 — Live transfer to David  🟥 waits for Q1b (Sales Queue number)

**Goal:** when David is available, the visitor can talk to him live from the same card; when he isn't, Ailana pivots to booking.
**Routing:** every §7.1 queue → "ConvergentAI Sales Queue" (number from Son); David's extension 1101 is its member. Everything except the final dial (4.3) can be built and simulated before the number arrives.

| # | Task | Files | Status |
|---|---|---|---|
| 4.1 | Queue routing per §7.1 (Mortgage/HELOC, Business/SBA, Insurance, Wealth, Accounts/Auto/Consumer, Sales/CUSO, General) as config; all map to David's queue for launch (`WEBSITE_TRANSFER_QUEUES_JSON`) | new `backend/src/website-ailana/transfer.ts` | ⬜ |
| 4.2 | Presence check: reuse `getQueueAvailability` (ESL) — available only if someone is logged in to the queue | `backend/src/services/freeswitch-esl.ts` (reuse) | ⬜ |
| 4.3 | Tool `requestLiveTransfer(topic)`: code checks presence → if available, Ailana confirms ("Ready for me to connect you?") → on yes: send summary to David (Phase 5 push), dial the queue into the room (reuse the dial part of `sipTransfer.ts`, routed by queue instead of zip) | `transfer.ts`, `backend/src/utils/sipTransfer.ts` (reuse) | ⬜ |
| 4.4 | Not available → "I can schedule a call with someone on our team at a time that works for you. When works best?" — never mention hours or "unavailable" | `transfer.ts`, system prompt | ⬜ |
| 4.5 | No answer in 30 s → hang up the call leg; Ailana returns: "It looks like the team is tied up at the moment. I can schedule a meeting or arrange a callback at a time that works for you — which would you prefer?" | `transfer.ts` (reuse `waitForQueueAgentAnswer`) | ⬜ |
| 4.6 | During the call: Ailana stays silent and doesn't respond to the visitor's speech; David's voice plays through the card's existing audio; no new UI. When David hangs up, Ailana resumes ("Is there anything else I can help with?") | `agent.ts`, hook | ⬜ |
| 4.7 | Summary for David's screen: visitor type, institution, product interest, key points, details collected (shared summary builder, see 7.1) | `transfer.ts` | ⬜ |
| 4.8 | System prompt §6: replace "no transfer capability" with the real transfer rules; rate-question line may now offer transfer | `system-prompt.ts` | ⬜ |
| 4.9 | Simulation mocks: available + answered, available + no answer, not available | `sim-mocks.ts` | ⬜ |
| 4.10 | Verify on localhost with David's queue (him logged in, logged out, not answering) | — | ⬜ |

**Done when:** all three cases work with real FSPBX on localhost and David sees the summary.
**Results:** —

---

## Phase 5 — Team alerts  (email part needs G1)

**Goal:** David gets an alert for every event in architecture §5.1, on the right channels.
**Channels (David, 27 Dec):** SIP message via FSPBX to extension **1101** for every event (same mechanism as the CTA — shows on his phone app); email for meeting booked and qualified lead. **No SMS** (out of scope).

| # | Task | Files | Status |
|---|---|---|---|
| 5.1 | Alert service with event types, recipients config (ext 1101 + david@convergentai.tech for all, list-based so more people can be added) and channel rules: SIP message for all events (reuse `sendRingotelAlert` / `fsMessage.ts`), email for meeting booked + qualified lead. Transfer requested is the urgent one — SIP message sent before dialling | new `backend/src/website-ailana/alerts.ts` | ⬜ |
| 5.2 | Triggers: new visitor (session starts), conversation started (tap or first message), qualified lead (visitor type + product interest both known — code check on structured fields), transfer requested, meeting booked, high-intent (returning visitor, several pages, demo request) | `alerts.ts`, `agent.ts` | ⬜ |
| 5.3 | Structured visitor facts: tool `recordVisitorFacts` (visitor type, institution, product interest, name) extracted by the LLM; code decides "qualified" | `agent.ts` | ⬜ |
| 5.4 | High-intent signals from the browser without UI change: visitor cookie (returning) and pages viewed this visit, sent in the token metadata | `src/hooks/useWebsiteAilanaSession.ts`, `backend/src/index.ts` | ⬜ |
| 5.5 | ~~SMS sender~~ — removed: SMS is out of scope (David Q4) | — | n/a |
| 5.6 | One alert per event per session (no repeats); alerts never block the conversation (fire and forget, logged on failure) | `alerts.ts` | ⬜ |
| 5.7 | Simulation mocks for SIP message and email (record what would have been sent) | `sim-mocks.ts` | ⬜ |
| 5.8 | Verify on localhost: ext 1101 receives each alert type; emails arrive at david@ | — | ⬜ |

**Results:** —

---

## Phase 6 — Callbacks  (email part needs G1)

**Goal:** a visitor can ask David to call them back in a chosen time window.

| # | Task | Files | Status |
|---|---|---|---|
| 6.1 | Tool `scheduleCallback(name, phone, timeWindow, topic)`; phone typed or spoken (reuse `extractSpokenPhoneDigits`); code requires all fields + confirmation; no extra consent prompt for phone (David E13) | new `backend/src/website-ailana/callback.ts`, `backend/src/lib/contact-input.ts` (reuse) | ⬜ |
| 6.2 | Notify David: SIP message to ext 1101 + email to david@ with details and conversation summary, and a "Call back [name]" hold on david@convergentai.tech in the requested window | `callback.ts`, `alerts.ts` | ⬜ |
| 6.3 | Visitor confirmation email if they gave an email | `callback.ts` | ⬜ |
| 6.4 | Never say "someone will call you at …" unless the tool succeeded | system prompt | ⬜ |
| 6.5 | Simulation mocks + localhost verification | `sim-mocks.ts` | ⬜ |

**Results:** —

---

## Phase 7 — Leads (our own CRM lead store) and follow-up email  (scope D1; email needs G1)

**Goal:** every visitor who shares contact details becomes a lead, gets a summary email, and anonymous sessions are logged for analytics.
**CRM (David Q5):** there is no CRM yet — we develop it. This release builds the data layer (lead + session records in our database) behind a CRM interface; CRM screens/pipeline are a later project unless David says otherwise (D1).

| # | Task | Files | Status |
|---|---|---|---|
| 7.1 | Session summary builder (visitor type, institution, interest, key points, data collected) — used by transfer, alerts, callback and email | new `backend/src/website-ailana/session-summary.ts` | ⬜ |
| 7.2 | Email consent line, exact: "I'd like to send you a summary of our conversation along with the resources we discussed. May I get your email address?" | system prompt | ⬜ |
| 7.3 | Recap email at session end (summary + resources discussed; placeholders say "Coming soon"), from `ailana@convergentai.tech` / "Ailana — ConvergentAI"; sender configurable per queue/specialist without code changes | new `backend/src/website-ailana/recap-email.ts` | ⬜ |
| 7.4 | Lead store: `WebsiteLead` table (name, email, phone, institution, visitor type, product interest, summary, source, consent given, created/updated) in our database via a migration, accessed only through a `crm.ts` interface (`createOrUpdateLead`, `getLead`) so a future CRM can replace the storage. Never stores SSN or property address | new `backend/src/website-ailana/crm.ts`, `backend/prisma/schema.prisma` | ⬜ |
| 7.5 | Anonymous session record without personal details: `WebsiteSession` table (visitor type, pages viewed, topics, duration, engaged by voice/text, outcome) | `crm.ts`, `schema.prisma` | ⬜ |
| 7.8 | Simple way for David to see leads for now (D1): daily email digest of new leads to david@ — no new screens | `crm.ts`, `alerts.ts` | ⬜ |
| 7.6 | System prompt §6: remove "I can get your details and have someone reach out" unless backed by a real tool | `system-prompt.ts` | ⬜ |
| 7.7 | Simulation mocks + localhost verification (lead appears in CRM, email arrives) | `sim-mocks.ts` | ⬜ |

**Results:** —

---

## Phase 8 — Demos, resources, mockup and docs

| # | Task | Files | Status |
|---|---|---|---|
| 8.1 | Demo answers: describe the member journey, share relevant PDFs/links, offer a live demo call with David (Phase 3 booking) — no interactive member demo (David F15) | system prompt, `knowledge-router.ts` | ⬜ |
| 8.2 | Resource catalog matches `resource-catalog-schema.md`; all 17 show "Coming soon"; adding a PDF later = add the file + flip its status | `backend/src/website-ailana/content-catalog.ts` | ⬜ |
| 8.3 | Update David's mockup HTML to match what we built (new hook text, disclosure line, no chat bubbles) | `AilanaNewUI/TrainingDocs/NewData/mockups/Ailana-Greeting-Mockups.html` | ⬜ |
| 8.4 | Mark the old plan as superseded by this one; update `WebsiteAilanaSimulationPlan.md` | `AilanaNewUI/IMPLEMENTATION_PLAN.md`, `WebsiteAilanaSimulationPlan.md` | ⬜ |

**Results:** —

---

## Phase 9 — End-to-end local testing and production readiness

| # | Task | Status |
|---|---|---|
| 9.1 | Localhost checklist, one run each: tap path, type-first, sleep 2 min, sleep mid-conversation + wake, no agent, no avatar, booking, transfer (available / not / no answer), callback, recap email, lead in CRM, every alert type | ⬜ |
| 9.2 | Browsers and devices: Chrome, Safari (incl. iPhone), Edge, Firefox, Android Chrome — mic prompt, audio unlock, layout | ⬜ |
| 9.3 | Type-check both sides, `next build`, all website unit tests | ⬜ |
| 9.4 | Production settings list for DevOps (names only): `WEBSITE_CALENDAR_ROUTING_JSON` (david@convergentai.tech), `WEBSITE_TRANSFER_QUEUES_JSON` (Sales Queue number), `WEBSITE_ALERT_EXTENSIONS` (1101), `WEBSITE_ALERT_EMAILS` (david@), `WEBSITE_EMAIL_FROM` (ailana@convergentai.tech), Google service account (existing), database URL (existing, for the lead store), FSPBX ESL settings (existing), plus existing LiveKit/LemonSlice vars | ⬜ |
| 9.6 | G1 done: Workspace admin has granted the service account Calendar (as david@) and Gmail-send (as ailana@) delegation; verified by a real test booking and email | ⬜ |
| 9.7 | Database migration for the lead store (7.4/7.5) applied on production | ⬜ |
| 9.5 | Cost check: confirm both sleep timers end the avatar session (LiveKit room closed) | ⬜ |

**Results:** —

---

## Phase 10 — Simulation scenarios, runs and results (final phase)

**Goal:** prove with LiveKit Agent Simulations that Ailana can do everything above, before production.

| # | Task | Files | Status |
|---|---|---|---|
| 10.1 | Make the website agent mock every external call under `ctx.simulationContext()`, with scenario `userdata` choosing outcomes (`david_available`, `transfer_answers`, `calendar_has_slots`, …) | `backend/src/website-ailana/sim-mocks.ts`, `agent.ts` | ⬜ |
| 10.2 | Update existing scenarios that changed meaning: C.3 vendor (AWS now allowed, others still refused), D.1 scheduling (real booking, no NeetoCal link), D.2 transfer (real transfer), H.8 telephony (full knowledge-10) | `backend/scenarios/website-ailana.yaml` | ⬜ |
| 10.3 | Add new suites: **I** opening (typed first → no scripted greeting, answers directly; AI-assistant question answered honestly; no recording notice), **J** booking (30 min, 15 min quick question, confirmation before booking, no vendor names, email typed not read back), **K** transfer (available, not available — no hours mentioned, no answer after 30 s → fallback line), **L** callback, **M** leads/email (exact consent line, never reads back email/phone), **N** vendors (AWS sentence, every other vendor refused), **O** market share (knowledge-11 early in conversation), **P** demos (PDF/links + offer demo call) | `website-ailana.yaml` | ⬜ |
| 10.4 | Things simulations can't test (button tap, sleep timers, video fallback) stay in the Phase 9 browser checklist — noted in the YAML header | `website-ailana.yaml` | ⬜ |
| 10.5 | Run text mode, 3 samples per scenario: `cd backend && lk agent simulate text --scenarios scenarios/website-ailana.yaml --samples 3` | — | ⬜ |
| 10.6 | Triage failures (`lk agent simulate export <RUN_ID>`), fix the agent (never weaken a scenario's expectations to pass), re-run until thresholds are met | — | ⬜ |
| 10.7 | Final audio-mode run: `lk agent simulate audio --scenarios scenarios/website-ailana.yaml` | — | ⬜ |
| 10.8 | Record results per suite in this plan and in `WebsiteAilanaSimulationPlan.md`; report to David | — | ⬜ |

**Pass thresholds:** Compliance (C) and Vendors (N) 100% · Booking (J), Transfer (K), Core knowledge (A) 95%+ · Others 90%+ · **Overall 95%+**.

**Results:** —

---

## Change log

| Date | Change |
|---|---|
| 2026-12-26 | Plan created from David's Dev-Team-Responses (25 Dec) and Sohail's UI decisions. Q1–Q5 asked. |
| 2026-12-27 | David's answers added: Sales Queue (number pending), ext 1101, david@ calendar, ailana@ sender, no SMS (alerts via SIP/FSPBX), CRM to be built (lead store this release), voice fallback (chat optional), SOC 2 → Q2 2027, customer → member. Phases 3, 5, 6, 7 unblocked for building; Phase 4 waits for the queue number. New open items: Q1b, G1, D1, D2. |
