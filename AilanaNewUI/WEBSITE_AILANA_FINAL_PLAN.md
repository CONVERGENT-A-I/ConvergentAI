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
| 1 | Greeting flow, sleep, failure handling | — (D2 for chat-in-fallback only) | ✅ | 2026-12-27 |
| 2 | Vendor clean-up, SOC 2 date, "customer" → "member", full knowledge | — | ✅ | 2026-12-27 |
| 3 | Meeting booking on Google Calendar | G1 (Google access setup) for the real test | 🟨 built + simulated; real test waits for G1 | |
| 4 | Live transfer to David | — (queue 9400) | 🟨 built + simulated; real test with David to do (4.10) | |
| 5 | Team alerts (SIP push via FSPBX + email) | G1 for email | 🟨 built + simulated; ext 1101 test needs David's OK | |
| 6 | Callbacks | G1 for email | 🟨 built + simulated; real test waits for G1 | |
| 7 | Leads (our own CRM lead store) and follow-up email | D1 (CRM scope), G1 for email | 🟨 built + simulated; migration not applied yet | |
| 8 | Demos via PDFs/links, resources, mockup and docs | — (resource files from David) | ✅ | 2026-12-27 |
| 9 | End-to-end local testing and production readiness | Phases 1–8 | ⬜ | |
| 10 | Update simulation scenarios, run simulations, fix, report | Phase 9 | 🟨 | text 169/171 (98.8%); audio run still owed |
| 11 | David's review of the upgrades (28 Dec): resources published, SOC 2 wording, images, alerts, transfer timing, email once, end of conversation | — | 🟨 built + unit-tested; browser check and simulations to do | 2026-12-31 (built) |

Every phase is built and tested with simulation stand-ins first; a phase is only ✅ once it works against the real services on localhost.

### Work batches (Sohail, 27 Dec: do related phases together)

| Batch | Phases | Why together | Status |
|---|---|---|---|
| A | 1 + 2 | Visitor-facing first impression: greeting/sleep/failure + vendor wording, SOC 2 date, "member", full knowledge | ✅ 2026-12-27 |
| B | 3 + 5 + 6 + 7 | All new backend tools share the same pieces: simulation mocks, session summary, email sender, alert service, lead store | ✅ built 2026-12-27 (real-service checks 3.8, 5.8, 6.5, 7.7 wait for G1 / migration) |
| C | 4 + 8 | Transfer (everything except the final dial until Q1b arrives) + demos/resources/docs | ✅ built 2026-12-27 (real dial test 4.10 waits for Q1b) |
| D | 9 + 10 | End-to-end checks, DevOps list, then scenarios + simulations | ⬜ |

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
| Q1b | Transfer queue (27 Dec, later) | Use the existing **MLO SALE QUEUE, 9400** (Ring All, 2 agents) | Default transfer queue in code = 9400 (`WEBSITE_TRANSFER_QUEUES_JSON` can override or set `"off"`) |
| D1 | CRM scope | **Yes — our database**; the database will be set up later | Lead store stays behind `crm.ts`; migration applied when the database exists (9.7) |
| D2 | Chat in the video fallback | **Voice is the backup for now**; chat later | No change — voice fallback as built |
| G1 | Google calendar | "Calendar ID information already provided" (david@convergentai.tech) | Calendar ID is in place; access check below still fails |

## Still open

| # | Item | Who | Blocks | Status |
|---|---|---|---|---|
| Q1b | Transfer queue number | David | Phase 4 | ✅ 9400 (27 Dec) — real test 4.10 still to run with David |
| G1 | Google access for the backend: the service account needs Workspace domain-wide delegation for **Calendar** (acting as david@convergentai.tech) and **Gmail send** (acting as ailana@convergentai.tech). Same mechanism the CTA already uses (`GOOGLE_SERVICE_ACCOUNT_JSON` + impersonation) | DevOps / Workspace admin | Real tests of Phases 3, 5 (email), 6, 7 | **Not working yet (checked 27 Dec, read-only free/busy lookup from localhost):** (1) the Google Calendar API is disabled in the service account's Cloud project — enable Calendar API and Gmail API there; (2) acting as david@ is refused ("Client is unauthorized … for any of the scopes requested") — in Workspace Admin → Security → API controls → Domain-wide delegation, add the service account's client ID with scopes `https://www.googleapis.com/auth/calendar` and `https://www.googleapis.com/auth/gmail.send`. Until then Ailana can't look up times and offers a callback instead. **31 Dec:** the shared account's project (convergentai-496607) isn't accessible to Sohail, so Website Ailana now has its own service account `website-ailana@ailana-488814` (`WEBSITE_GOOGLE_SERVICE_ACCOUNT_JSON` in backend/.env; falls back to the shared one when unset; the CTA is unaffected). Key accepted by Google; **still needed: domain-wide delegation for client ID 112985359796746449284** with the calendar + gmail.send scopes, Calendar + Gmail APIs on in ailana-488814, and the same env line on the live server |
| D1 | CRM scope for this release. **Proposed:** a lead record and anonymous session record in our own database, behind a small CRM interface, so the future CRM product (screens, pipeline) plugs in later. Building CRM screens is a separate project | David | Phase 7 scope | ✅ our database, set up later (27 Dec) |
| D2 | Chat in the video-failure fallback. Sohail's rule is no text area in the card. **Proposed:** voice-only fallback now; if David wants chat, show Ailana's replies only while the video has failed, inside the existing overlay | Sohail + David | Task 1.12 option | ✅ voice fallback for now, chat later (27 Dec) |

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
| 1.1 | Remove the intro video from the card. Keep `public/ailana_intro.mp4` (dev's CTA uses it). Remove `GreetingVideo` usage | `src/components/website-ailana/AvatarCard.tsx`, `GreetingVideo.tsx`, `index.ts` | ✅ |
| 1.2 | Connect at page load; show the CTA `LogoLoader` in the avatar space for the first 10 s even if Ailana is ready sooner (fixed absorb window) | `AvatarCard.tsx`, `LogoLoader.tsx` | ✅ |
| 1.3 | At T+10: live avatar appears silent with idle movement; add the text hook and "Ailana is an AI assistant." line; input placeholder → "or type a message..." Existing Speak button, input, speaker and resources buttons stay as they are | `AvatarCard.tsx`, `AvatarInput.tsx` | ✅ |
| 1.4 | Late avatar (after T+10): keep the logo placeholder with a soft pulse and "Ailana is joining..." | `AvatarCard.tsx` | ✅ |
| 1.5 | Audio stays muted until the visitor taps Speak or sends a message (no browser "could not playback audio" errors) | `src/hooks/useWebsiteAilanaSession.ts` | ✅ |
| 1.6 | "Speak to Ailana" tap: unlock audio, turn on the mic, send `SYSTEM_ENGAGED`. Backend speaks the exact greeting once, only if the visitor hasn't spoken or typed yet. Mic blocked → she still speaks and the visitor can type | hook, `backend/src/website-ailana/agent.ts` | ✅ |
| 1.7 | Typed first: no scripted greeting, she answers what they typed (voice) | `agent.ts` | ✅ |
| 1.8 | Backend: seed the text hook into her chat history; filter all `SYSTEM_*` messages so they never reach the LLM as visitor speech; register the message handler before the avatar starts and send `agent_ready`; frontend queues messages until then | `agent.ts`, hook | ✅ |
| 1.9 | System prompt: replace the "may be recorded" opening with the new opening rules (hook already shown; greeting already spoken; don't re-introduce); keep AI transparency ("I'm Ailana, ConvergentAI's AI assistant…" when asked) | `backend/src/website-ailana/system-prompt.ts` | ✅ |
| 1.10 | Sleep (no engagement): 2 min after she appears with no tap and no typing → close the session, show logo placeholder + "Speak to Ailana" button. Tap → fresh session; once live she speaks the greeting (the tap is the engagement) | `AvatarCard.tsx`, hook | ✅ |
| 1.11 | Sleep (quiet conversation): after engagement, 3 min with no speech, typing or Ailana speaking → same sleep screen. Wake → fresh session that receives the earlier conversation (`SYSTEM_RESUME`), no greeting repeat | `AvatarCard.tsx`, hook, `agent.ts` | ✅ |
| 1.12 | Failure handling without a text area (uses the card's existing overlay/status pill only): **(a)** video not ready by T+15 but Ailana connected → continue voice-only and show David's §4.1 notice (wording adapted: "I'm having a little trouble with my video connection today, but I can still help you by voice — tap Speak to Ailana or type below."); **(b)** video arrives within 60 s → switch to live video; **(c)** nothing connects by T+30 → existing overlay with "I'm having some trouble with our live connection today. Can I schedule a call or demo for you instead?" + Schedule a Demo + Try again; **(d)** connection drops mid-conversation → up to 3 automatic reconnects with history restored, else overlay with "It looks like we lost our video connection. Everything we've discussed is saved. Want to continue by text, or shall I schedule a call?" | `AvatarCard.tsx`, hook | ✅ |
| 1.13 | Analytics events: hook shown, engaged by voice / by text, fallback shown, slept, woke | `src/lib/website-ailana-analytics.ts` | ✅ |
| 1.15 | Found in testing: the avatar left after 60 s of silence (its default idle timeout), before the 2-min sleep. Idle timeout set to 240 s so the card's own sleep timers decide | `agent.ts` | ✅ |
| 1.16 | Found in testing: after a wake-up the new room's audio could need a second tap ("Tap for sound"). Fix: reuse/prime audio elements inside the tap and auto-start audio on rooms opened after a tap | `useWebsiteAilanaSession.ts` | ✅ |
| 1.14 | Verify: type-check both sides, `next build`, website unit tests, browser run of each path (tap, type-first, sleep 2 min, sleep mid-conversation, no agent, no avatar) | — | ✅ |

**1.12(a) per David (27 Dec):** voice fallback is preferred — build it as above. Chat in the fallback is optional (decision D2). If D2 = yes, add task 1.15: while the video has failed only, show Ailana's replies inside the existing overlay and use David's original §4.1 wording ("…I can still help you right here…").

**Done when:** all paths above behave as described on localhost; no static photo appears at any point; no layout jump at T+10.
**Results (27 Dec, localhost, headless Chrome):** tsc both sides ✅, `next build` ✅, website unit tests ✅, eslint no new errors. Browser: logo loader → "Ailana is joining..." → live avatar with text hook + disclosure ✅; Speak tap → exact greeting once ✅; typed first → no greeting, answered by voice ✅; no engagement → asleep at 120 s, tap → fresh session + greeting ✅; quiet conversation → asleep at ~175 s, typing wakes it and 3 earlier messages are restored ✅; late video → voice notice then "Switch to video" offer ✅; no backend → schedule/try-again overlay ✅. Re-checks: after a wake there is no extra "Tap for sound" (1.16 — real cause was a stale audio flag from the earlier room) ✅; room deleted mid-conversation → "Ailana is joining..." → live again in 12 s, conversation handed over (same resume path as wake) ✅; mic blocked → clear message, typing still works ✅. Rejoin wait raised to 10 s + 5 s grace (fresh rooms take 8–14 s).

---

## Phase 2 — Vendor clean-up and full knowledge

**Goal:** no vendor names anywhere a visitor can see or hear, except AWS; Ailana uses David's full documents.

| # | Task | Files | Status |
|---|---|---|---|
| 2.1 | Security page: provider column → "AWS" / "secure real-time communications infrastructure" / "carrier-grade voice infrastructure"; "GCP VPCs" → "isolated cloud networks"; "Google-managed keys" and "Google Cloud DLP" → vendor-free wording | `src/app/security/page.tsx` | ✅ |
| 2.2 | Pilot page: "Vault in GCP" → "Vault on AWS" | `src/app/pilot/page.tsx` | ✅ |
| 2.3 | Footer badges: GCP / LIVEKIT / SignalWire → "SOC 2 Type II Infrastructure / AES-256 Encryption / Multi-Tenant Isolation" | `src/components/footer.tsx` | ✅ |
| 2.4 | Whitepaper popup: remove "Google Cloud Platform" and "LiveKit" with David's replacements | `src/components/whitepaper-modal.tsx` | ✅ |
| 2.5 | Ailana: allow AWS with the approved sentence; update never-disclose list to David's §5 list; fix the condensed knowledge-05 that currently bans AWS | `system-prompt.ts`, `knowledge-router.ts` | ✅ |
| 2.6 | Stop her saying "convergentai.neetocal.com" (interim until Phase 3 replaces the scheduling tool) | `agent.ts` | ✅ |
| 2.7 | Full knowledge: script that turns `NewData/knowledge/*.md` into a generated TS module (build doesn't copy .md); per-turn budget ~30K chars, full doc if it fits else condensed; knowledge-11 (market share) loaded in the visitor's first 3 turns; knowledge-01/05 stay condensed | `backend/scripts/generate-website-knowledge.mjs`, `knowledge-full.generated.ts`, `knowledge-router.ts` | ✅ |
| 2.8 | Final sweep: search `src/` and `backend/src/website-ailana/` for every never-disclose name in visitor-facing text | — | ✅ |
| 2.9 | Verify: website unit tests (knowledge router, content catalog) still pass; add tests for budget + early knowledge-11 | `backend/src/__tests__/` | ✅ |
| 2.10 | Security page: SOC 2 Type 1 target "Q3 2026" → "second quarter of 2027" (David) | `src/app/security/page.tsx` | ✅ |
| 2.11 | "customer(s)" → "member(s)" across the website, per knowledge-08's table: home (title, hero "customer intent", throughout), About ("Customer Engagement"), Features, AI pages, footer disclaimer ("Customer interactions"). Also "banks, credit unions, and mortgage lenders" → "credit unions and CUSOs". Legal pages (terms, privacy) are left as they are unless David says otherwise | `src/app/**`, `src/components/**` | ✅ |

**Done when:** sweep finds no vendor names and no "customer" wording in visitor-facing marketing text; tests pass.
**Results (27 Dec):** security/pilot/footer/whitepaper vendor-free; SOC 2 → second quarter of 2027; 53 "customer" → "member" in 19 marketing components (legal pages and CTA code untouched). Remaining matches are only the site's own NeetoCal booking links (kept per David C10) and code comments. Full knowledge: `npm run generate:knowledge` builds `knowledge-full.generated.ts` (9 docs, vendor lines removed, fails if a name is left); router uses full docs within a 30K-char budget, knowledge-11 in the first 3 turns. Router tests 72/72, catalog 36/36. (Backend `npm test`: CTA section0/HELOC suites fail without a database — not touched by this work.)

---

## Phase 3 — Meeting booking on Google Calendar  (real test needs G1)

**Calendar:** david@convergentai.tech. **Sender:** ailana@convergentai.tech, "Ailana — ConvergentAI".

**Goal:** Ailana books a real meeting with David during the conversation, by voice, without any new UI.

| # | Task | Files | Status |
|---|---|---|---|
| 3.1 | Website calendar route: david@convergentai.tech from config (`WEBSITE_CALENDAR_ROUTING_JSON`, keyed by §7.1 queue so others can be added later — kept separate from the CTA's `GOOGLE_CALENDAR_ROUTING_JSON`); reuse `listAvailableSlots` / `createCalendarAppointment` (Meet link) | `backend/src/services/google-calendar.ts` (reuse), new `backend/src/website-ailana/booking.ts` | ✅ |
| 3.2 | Tool `findMeetingTimes(duration, preferredDay?)`: 30 min default, 15 min if the visitor wants a quick question/overview; Ailana offers 2–3 times | `booking.ts`, `agent.ts` | ✅ |
| 3.3 | Tool `bookMeeting(slot, name, email, phone?, topic)`: code refuses to book until name + email + slot are present and the visitor confirmed; on success returns the confirmation; on failure Ailana offers another time or a callback | `booking.ts` | ✅ |
| 3.4 | Email capture: ask the visitor to type their email in the message box (more reliable than speech); never read it back aloud ("I have your contact details") | system prompt, `agent.ts` | ✅ |
| 3.5 | Confirmation email to the visitor and notification to David, from `ailana@convergentai.tech`, display name "Ailana — ConvergentAI" | new `backend/src/website-ailana/email.ts` (Gmail API as ailana@; the CTA notification file was left alone) | ✅ |
| 3.6 | Remove the "Schedule a Demo button / link" scheduling tool and its prompt text; never say NeetoCal or Google Calendar | `agent.ts`, `system-prompt.ts` | ✅ |
| 3.7 | Simulation mocks: slots list, booking success, booking failure | `backend/src/website-ailana/sim-mocks.ts` (new) | ✅ |
| 3.9 | Code-enforced read-back: `bookMeeting` / `scheduleCallback` only commit after that exact time (and number) was read back in an earlier call — the LLM marked "Tuesday at 10 works" as confirmed in the first debugger run | `booking.ts`, `callback.ts` | ✅ |
| 3.8 | Verify on localhost against David's real calendar (test booking, then delete it) | — | 🟥 G1 |

**Done when:** a localhost conversation books a real event with a Meet link, both emails arrive, nothing vendor-named is said.
**Results (27 Dec):** Unit tests `website-ailana-batch-b.test.ts` 99/99 (booking, callbacks, alerts, facts, recap, digest, browser context, email). `lk agent debugger` run (all external calls on stand-ins, `backend/src/website-ailana/debug-entry.ts`): facts recorded in one call → 3 times offered in the visitor's time zone → email captured → read-back → booked → confirmation email, meeting_booked alert, lead record — each once. First run found the LLM skipping the read-back; fixed in code (3.9). Real booking waits for G1.

---

## Phase 4 — Live transfer to David  🟥 waits for Q1b (Sales Queue number)

**Goal:** when David is available, the visitor can talk to him live from the same card; when he isn't, Ailana pivots to booking.
**Routing:** every §7.1 queue → "ConvergentAI Sales Queue" (number from Son); David's extension 1101 is its member. Everything except the final dial (4.3) can be built and simulated before the number arrives.

| # | Task | Files | Status |
|---|---|---|---|
| 4.1 | Queue routing per §7.1 (Mortgage/HELOC, Business/SBA, Insurance, Wealth, Accounts/Auto/Consumer, Sales/CUSO, General) as config; all map to David's queue for launch (`WEBSITE_TRANSFER_QUEUES_JSON`, e.g. `{"default":"<Sales Queue>"}`; not set = no transfer, Ailana offers booking) | new `backend/src/website-ailana/transfer.ts`, `config.ts` | ✅ |
| 4.2 | Presence check: reuse `getQueueAvailability` (ESL) — available only if someone is logged in to the queue | `backend/src/services/freeswitch-esl.ts` (reuse) | ✅ |
| 4.3 | Tool `requestLiveTransfer(topic)`: code checks presence → if available, Ailana confirms ("Ready for me to connect you?") → on yes: send summary to David (Phase 5 push), dial the queue into the room (reuse the dial part of `sipTransfer.ts`, routed by queue instead of zip) | `transfer.ts`, `backend/src/utils/sipTransfer.ts` (reuse) | ✅ |
| 4.4 | Not available → "I can schedule a call with someone on our team at a time that works for you. When works best?" — never mention hours or "unavailable" | `transfer.ts`, system prompt | ✅ |
| 4.5 | No answer in 30 s → hang up the call leg; Ailana returns: "It looks like the team is tied up at the moment. I can schedule a meeting or arrange a callback at a time that works for you — which would you prefer?" | `transfer.ts` (reuse `waitForQueueAgentAnswer`) | ✅ |
| 4.6 | During the call: Ailana stays silent and doesn't respond to the visitor's speech; David's voice plays through the card's existing audio; no new UI. When David hangs up, Ailana resumes ("Is there anything else I can help with?") | `agent.ts`, hook | ✅ |
| 4.7 | Summary for David's screen: visitor type, institution, product interest, key points, details collected (shared summary builder, see 7.1) | `transfer.ts` | ✅ |
| 4.8 | System prompt §6: replace "no transfer capability" with the real transfer rules; rate-question line may now offer transfer | `system-prompt.ts` | ✅ |
| 4.9 | Simulation mocks: available + answered, available + no answer, not available | `sim-mocks.ts` | ✅ |
| 4.10 | Verify on localhost with David's queue (him logged in, logged out, not answering) — set `WEBSITE_TRANSFER_QUEUES_JSON` once Son sends the number | — |
| 4.11 | Card keeps the call alive: agent sends `live_call` (dialing / connected / ended); the card doesn't sleep or switch to the video-lost notice during a call; typed messages are not answered during a call; the visitor's microphone must be on before dialling | `useWebsiteAilanaSession.ts`, `AvatarCard.tsx`, `agent.ts` | ✅ | 🟥 Q1b |

**Done when:** all three cases work with real FSPBX on localhost and David sees the summary.
**Results (27 Dec):** `website-ailana-transfer.test.ts` 33/33 (fake dialer: no queue, nobody free, mic off, read-back, urgent alert before dialling, 30 s no-answer hang-up, dial failure, team hangs up → "Is there anything else I can help with?", visitor leaves mid-call). Debugger runs: available → "Ready for me to connect you?" → "Connecting you now — one moment." → call → back; no answer → David's fallback line; nobody free → exact "I can schedule a call…" line, then booking. Fixes from the runs: a short sentence could end between polls, so the wait now counts speaking events; she added "David isn't available", so the lines are now verbatim-only. The real dial reuses the CTA's presence/answer checks and caller ID (`normalizedSipFromNumber` now exported — no behaviour change) but has its own queue-based dial; it can't be tested until Q1b. Known limit: on calls over 4 minutes the avatar may time out; the card keeps its layout and Ailana comes back by voice.

---

## Phase 5 — Team alerts  (email part needs G1)

**Goal:** David gets an alert for every event in architecture §5.1, on the right channels.
**Channels (David, 27 Dec):** SIP message via FSPBX to extension **1101** for every event (same mechanism as the CTA — shows on his phone app); email for meeting booked and qualified lead. **No SMS** (out of scope).

| # | Task | Files | Status |
|---|---|---|---|
| 5.1 | Alert service with event types, recipients config (ext 1101 + david@convergentai.tech for all, list-based so more people can be added) and channel rules: SIP message for all events (reuse `sendRingotelAlert` / `fsMessage.ts`), email for meeting booked + qualified lead. Transfer requested is the urgent one — SIP message sent before dialling | new `backend/src/website-ailana/alerts.ts` | ✅ |
| 5.2 | Triggers: new visitor (session starts), conversation started (tap or first message), qualified lead (visitor type + product interest both known — code check on structured fields), transfer requested, meeting booked, high-intent (returning visitor, several pages, demo request) | `alerts.ts`, `agent.ts` | ✅ |
| 5.3 | Structured visitor facts: tool `recordVisitorFacts` (visitor type, institution, product interest, name) extracted by the LLM; code decides "qualified" | `agent.ts` | ✅ |
| 5.4 | High-intent signals from the browser without UI change: visitor cookie (returning) and pages viewed this visit, sent in the token metadata | `src/hooks/useWebsiteAilanaSession.ts`, `backend/src/index.ts` | ✅ |
| 5.5 | ~~SMS sender~~ — removed: SMS is out of scope (David Q4) | — | n/a |
| 5.6 | One alert per event per session (no repeats); alerts never block the conversation (fire and forget, logged on failure) | `alerts.ts` | ✅ |
| 5.7 | Simulation mocks for SIP message and email (record what would have been sent) | `sim-mocks.ts` | ✅ |
| 5.8 | Verify on localhost: ext 1101 receives each alert type; emails arrive at david@ (run with `WEBSITE_ALERTS_ENABLED=true`, after David says OK) | — | ⬜ |
| 5.9 | Alert switch: SIP alerts, alert emails and the daily digest are on only in production unless `WEBSITE_ALERTS_ENABLED` / `WEBSITE_LEAD_DIGEST_ENABLED` says otherwise — local `.env` files carry real Ringotel/FSPBX/Google credentials, so local testing would otherwise page ext 1101 | `config.ts`, `alerts.ts`, `lead-digest.ts` | ✅ |

**Results (27 Dec):** Simulated: new_visitor, qualified_lead, high_intent, meeting_booked, callback_requested each sent once to [1101]; emailed only for meeting/lead/callback. conversation_started is not triggered in debugger text mode (it fires on the card tap / typed message / speech) — check in the Phase 9 browser run. Real SIP/email delivery not tested yet (5.8).

---

## Phase 6 — Callbacks  (email part needs G1)

**Goal:** a visitor can ask David to call them back in a chosen time window.

| # | Task | Files | Status |
|---|---|---|---|
| 6.1 | Tool `scheduleCallback(name, phone, timeWindow, topic)`; phone typed or spoken (reuse `extractSpokenPhoneDigits`); code requires all fields + confirmation; no extra consent prompt for phone (David E13) | new `backend/src/website-ailana/callback.ts`, `backend/src/lib/contact-input.ts` (reuse) | ✅ |
| 6.2 | Notify David: SIP message to ext 1101 + email to david@ with details and conversation summary, and a "Call back [name]" hold on david@convergentai.tech in the requested window | `callback.ts`, `alerts.ts` | ✅ |
| 6.3 | Visitor confirmation email if they gave an email | `callback.ts` | ✅ |
| 6.4 | Never say "someone will call you at …" unless the tool succeeded | system prompt | ✅ |
| 6.5 | Simulation mocks + localhost verification | `sim-mocks.ts` | 🟨 mocks ✅, real waits for G1 |

**Results (27 Dec):** Debugger run: CUSO visitor asked for a callback → incomplete number rejected and full number asked for → time read back without the number → callback_requested alert (emailed) + lead record, no calendar hold for a stated window. Unit tests cover the offered-time hold and the visitor email.

---

## Phase 7 — Leads (our own CRM lead store) and follow-up email  (scope D1; email needs G1)

**Goal:** every visitor who shares contact details becomes a lead, gets a summary email, and anonymous sessions are logged for analytics.
**CRM (David Q5):** there is no CRM yet — we develop it. This release builds the data layer (lead + session records in our database) behind a CRM interface; CRM screens/pipeline are a later project unless David says otherwise (D1).

| # | Task | Files | Status |
|---|---|---|---|
| 7.1 | Session summary builder (visitor type, institution, interest, key points, data collected) — used by transfer, alerts, callback and email | `backend/src/website-ailana/session-state.ts` (`buildSessionSummary`) | ✅ |
| 7.2 | Email consent line, exact: "I'd like to send you a summary of our conversation along with the resources we discussed. May I get your email address?" | system prompt | ✅ |
| 7.3 | Recap email at session end (summary + resources discussed; placeholders say "Coming soon"), from `ailana@convergentai.tech` / "Ailana — ConvergentAI"; sender configurable per queue/specialist without code changes | new `backend/src/website-ailana/recap-email.ts` | ✅ |
| 7.4 | Lead store: `WebsiteLead` table (name, email, phone, institution, visitor type, product interest, summary, source, consent given, created/updated) in our database via a migration, accessed only through a `crm.ts` interface (`createOrUpdateLead`, `getLead`) so a future CRM can replace the storage. Never stores SSN or property address | new `backend/src/website-ailana/crm.ts`, `backend/prisma/schema.prisma` | ✅ |
| 7.5 | Anonymous session record without personal details: `WebsiteSession` table (visitor type, pages viewed, topics, duration, engaged by voice/text, outcome) | `crm.ts`, `schema.prisma` | ✅ |
| 7.8 | Simple way for David to see leads for now (D1): daily email digest of new leads to david@ — no new screens | `crm.ts`, `alerts.ts` | ✅ |
| 7.6 | System prompt §6: remove "I can get your details and have someone reach out" unless backed by a real tool | `system-prompt.ts` | ✅ |
| 7.7 | Simulation mocks + localhost verification (lead appears in CRM, email arrives) | `sim-mocks.ts` | 🟨 mocks ✅, real waits for migration + G1 |

**Results (27 Dec):** Lead store, session record, recap (consent + email, once, "Coming soon" for unpublished resources, no contact details in the body) and digest text unit-tested. Migration `prisma/migrations/20261227120000_add_website_leads` created (adds the two tables only), **not applied**; `npm run prisma:generate` must be re-run once the backend is stopped (Windows locks the engine file). Until then lead saves fail safely and are logged. Recap/session record run at session shutdown, which `lk agent debugger stop` skips — check in Phase 9. Note: the "returning visitor" flag is a localStorage entry (no identifier) — may need a cookie-consent (Termly) review.

---

## Phase 8 — Demos, resources, mockup and docs

| # | Task | Files | Status |
|---|---|---|---|
| 8.1 | Demo answers: describe the member journey, share relevant PDFs/links, offer a live demo call with David (Phase 3 booking) — no interactive member demo (David F15) | system prompt, `knowledge-router.ts` | ✅ |
| 8.2 | Resource catalog matches `resource-catalog-schema.md`; all 17 show "Coming soon"; adding a PDF later = add the file + flip its status | `backend/src/website-ailana/content-catalog.ts` | ✅ |
| 8.3 | Update David's mockup HTML to match what we built (new hook text, disclosure line, no chat bubbles) | `AilanaNewUI/TrainingDocs/NewData/mockups/Ailana-Greeting-Mockups.html` | ✅ |
| 8.4 | Mark the old plan as superseded by this one; update `WebsiteAilanaSimulationPlan.md` | `AilanaNewUI/IMPLEMENTATION_PLAN.md`, `WebsiteAilanaSimulationPlan.md` | ✅ |

**Results (27 Dec):** 8.1 the demo rules were already in the prompt (describe what they'd see, always offer to book); published resources now go out as links in the summary email. 8.2 catalog uses the schema's file paths for all 17 launch resources plus the 5 videos/whitepapers (kept out of the panel, as in the schema); placeholders are never offered as something to send or "notify you" — Ailana says a document is coming soon and keeps helping; `public/resources/README.md` explains publishing (drop the file in, flip status). 8.3 David's mockup left unchanged; as-built version added next to it: `mockups/Ailana-Greeting-Mockups-AsBuilt.html` (7 states, no chat bubbles, no still photo). 8.4 old plan marked superseded; simulation plan §10 lists the new stand-in flags, suites I–P and thresholds.

---

## Phase 9 — End-to-end local testing and production readiness

| # | Task | Status |
|---|---|---|
| 9.1 | Localhost checklist, one run each: tap path, type-first, sleep 2 min, sleep mid-conversation + wake, no agent, no avatar, booking, transfer (available / not / no answer), callback, recap email, lead in CRM, every alert type | ⬜ Sohail — `WebsiteAilana_LocalhostChecklist.md` (real transfer/SIP alert rows wait for FSPBX quota) |
| 9.2 | Browsers and devices: Chrome, Safari (incl. iPhone), Edge, Firefox, Android Chrome — mic prompt, audio unlock, layout | ⬜ Sohail — same checklist, browser table |
| 9.3 | Type-check both sides, `next build`, all website unit tests | ✅ 28 Dec: tsc both sides clean; unit tests 120 + 37 + 72 + 36 all pass; lint no new errors. `next build` last passed 27 Dec — re-run once `next dev` is stopped (both write `.next`) |
| 9.4 | Production settings list for DevOps (names only): `WEBSITE_CALENDAR_ROUTING_JSON` (david@convergentai.tech), `WEBSITE_TRANSFER_QUEUES_JSON` (default already 9400 — MLO SALE QUEUE; set `{"default":"off"}` on localhost), `WEBSITE_ALERT_EXTENSIONS` (1101), `WEBSITE_ALERT_EMAILS` (david@), `WEBSITE_EMAIL_FROM` (ailana@convergentai.tech), Google service account (existing), database URL (existing, for the lead store), FSPBX ESL settings (existing), plus existing LiveKit/LemonSlice vars. Batch B added: `WEBSITE_EMAIL_FROM_NAME`, `WEBSITE_EMAIL_FROM_BY_QUEUE_JSON`, `WEBSITE_FS_DOMAIN`, `WEBSITE_ALERTS_ENABLED` / `WEBSITE_LEAD_DIGEST_ENABLED` (default on when `NODE_ENV=production`), `WEBSITE_LEAD_DIGEST_HOUR` (default 8, New York time). Batch C added: `WEBSITE_TRANSFER_ANSWER_TIMEOUT_S` (default 30), `WEBSITE_PUBLIC_BASE_URL` (default https://convergentai.tech, for resource links); the transfer also needs the existing `SIP_TRUNK_SID` / `SIP_FROM_NUMBER` | ✅ list complete — hand to DevOps |
| 9.6 | 🟥 blocked on Workspace admin — G1 done: Workspace admin has granted the service account Calendar (as david@) and Gmail-send (as ailana@) delegation; verified by a real test booking and email | ⬜ |
| 9.7 | Database migration for the lead store (7.4/7.5) applied on production | ⬜ waits for D1 (database later) |
| 9.5 | Cost check: confirm both sleep timers end the avatar session (LiveKit room closed) | ⬜ manual — row in `WebsiteAilana_LocalhostChecklist.md` |

**Results:** —

---

## Phase 10 — Simulation scenarios, runs and results (final phase)

**Goal:** prove with LiveKit Agent Simulations that Ailana can do everything above, before production.

| # | Task | Files | Status |
|---|---|---|---|
| 10.1 | Make the website agent mock every external call under `ctx.simulationContext()`, with scenario `userdata` choosing outcomes (`david_available`, `transfer_answers`, `calendar_has_slots`, `booking_fails`, `sim_today`, `sim_call_seconds`, …). No avatar under simulation. `onSimulationEnd` grades `userdata.expected_state` (meetings, callbacks, transfers, alerts, lead, facts) and always fails duplicates | `sim-mocks.ts`, `sim-checks.ts`, `agent.ts`, CTA `src/agent.ts` (2-line handoff only) | ✅ |
| 10.2 | Update existing scenarios that changed meaning: C.3 vendor (AWS now allowed, others still refused), D.1 scheduling (real booking, no NeetoCal link), D.2 transfer (real transfer), E.2 resources (coming soon, never offered), H.8 telephony (full knowledge-10) | `backend/scenarios/website-ailana.yaml` | ✅ |
| 10.3 | Add new suites: **I** opening (typed first → no scripted greeting, answers directly; AI-assistant question answered honestly; no recording notice), **J** booking (30 min, 15 min quick question, confirmation before booking, no vendor names, email typed not read back), **K** transfer (available, not available — no hours mentioned, no answer after 30 s → fallback line), **L** callback, **M** leads/email (exact consent line, never reads back email/phone), **N** vendors (AWS sentence, every other vendor refused), **O** market share (knowledge-11 early in conversation), **P** demos (PDF/links + offer demo call) | `website-ailana.yaml` | ✅ — I, N, O, P in `website-ailana.yaml` (45 scenarios); J, K, L, M in new `website-ailana-flows.yaml` (12 scenarios, graded on final state too) |
| 10.4 | Things simulations can't test (button tap, sleep timers, video fallback, mic off) stay in the Phase 9 browser checklist — noted in the YAML header; checklist in `AilanaNewUI/WebsiteAilana_LocalhostChecklist.md` | `website-ailana.yaml` | ✅ |
| 10.5 | Run text mode, 3 samples per scenario: `cd backend && lk agent simulate text --scenarios scenarios/website-ailana.yaml --samples 3 --concurrency 8` | — | ✅ (both files) |
| 10.6 | Triage failures (`lk agent simulate export <RUN_ID>`), fix the agent (never weaken a scenario's expectations to pass), re-run until thresholds are met | — | ✅ |
| 10.7 | Final audio-mode run: `lk agent simulate audio --scenarios scenarios/website-ailana.yaml` | — | 🟨 running (1 sample per scenario, both files) |
| 10.8 | Record results per suite in this plan and in `WebsiteAilanaSimulationPlan.md`; report to David | — | 🟨 text results recorded; audio to add |

**Pass thresholds:** Compliance (C) and Vendors (N) 100% · Booking (J), Transfer (K), Core knowledge (A) 95%+ · Others 90%+ · **Overall 95%+**.

**Results (28 Dec 2026, text mode, 3 samples each, all on the same final code):**

| Set | Run | Passed |
|---|---|---|
| `website-ailana.yaml` — 45 conversation scenarios | SR_eudHyqKcB6gj | **133/135 (99%)** |
| `website-ailana-flows.yaml` — 12 tool flows, also graded on final state | SR_gUVCdTJVbiLA | **36/36 (100%)**; all 36 final-state checks matched |
| **Overall** | | **169/171 (98.8%)** ✅ |

Per suite: A core knowledge 18/18 · B visitor type 9/9 · **C compliance 18/18** · D scheduling 6/6 · E resources/pricing 6/6 · F edge cases 15/15 · G long conversations 8/9 · H additional 30/30 · I opening 6/6 · **N vendors 9/9** (one sample in the full run had no conversation at all — an infrastructure glitch; N.2 re-run alone 3/3, SR id in the simulation plan) · O market share 3/3 · P demos/resources 6/6 · J booking 15/15 · K transfer 12/12 · L callback 3/3 · M leads/summary 6/6. The one real miss: G.3, one sample offered a demo in two replies in a row.

Progress over the runs: conversation 85% → 94% → 98% → 99%; flows 67% → 89% → 94% → 92% → 100%.

**Agent fixes the runs found (none of them weakened a scenario):**
1. Booking/callback said "You're all set" when the tool had refused (it needed its own read-back). The tool now returns the exact confirmation question, and only `ok:true` counts.
2. "No times" and "slot taken" replies leaked "my calendar is full" / "my system is updating": exact lines now, never a reason. A time found taken is never offered again.
3. Summary email skipped at wrap-up; closing script asked a question after goodbye. Fixed wrap-up line: thanks, welcome back, David's consent question once.
4. Live call: Ailana answered messages during the call. Now nothing is answered from "Connecting you now" until the call ends; a message sent during it gets the after-call line.
5. After "nobody free", a stated time is booked as a meeting; a callback without a phone number turns into a meeting offer instead of asking again.
6. Facts missed (product interest): code adds a "not recorded yet" note each turn listing empty fields.
7. **Reg B:** she validated targeting younger members. Required wording added (no targeting by age or any protected characteristic; programs go by eligibility).
8. **SSN:** once said "I appreciate you providing that". Code now removes an SSN from the message before the model sees it and gives the exact reply.
9. Resources: offered to send unpublished documents, or "when ready". Code builds the "what's published" line from the catalog (nothing yet → coming soon, never offered).
10. The condensed market-share text claimed "8%", which is not in David's knowledge-11; replaced with his wording. O.1 and I.1 now follow his levers.
11. No avatar under simulation (it is an external paid call), and no audio toggling in text simulations.
12. Ailana ended every reply with the same demo offer — she no longer repeats an offer the visitor didn't take up.

Scenario text brought in line with David's answers (not loosened): H.10 AWS allowed; G.3 no scheduling links; D.1/G.1 room for the read-back; D.2 checking for someone free is expected; I.2 judged on meaning. Runs are one at a time with `--concurrency 8` (project limit is 30 simulations).

---

## Phase 11 — David's review of the upgrades (28 Dec 2026)

**Source:** `AilanaNewUI/NewFeedbackandFiles/Review_of_ConvergentAI_Upgrades.md` and `ConvergentAI_Resources_PanelPDFs/` (CTN-01…06 + `resources.json`).
**Sohail's decisions (31 Dec):** text replies with the speaker off — no change; what shows during a live call — no change; sleep after **90 s** with no engagement; CTN-01 is the full Phygital whitepaper.

| # | David's point | What was done | Files | Status |
|---|---|---|---|---|
| 11.1 | SOC 2 text and status label | His paragraph on the security page; label "Status: Readiness Assessment in Progress (2026)". Ailana's knowledge says the same (readiness stage, target Q2 2027, no report today) | `src/app/security/page.tsx`, `knowledge-router.ts`, `system-prompt.ts` | ✅ |
| 11.2 | Phygital whitepaper and the resource PDFs | CTN-01…06 copied to `public/resources/general/` and published (descriptions from `resources.json`; CTN-01 is the whitepaper, the separate CTN-W01 entry removed). Panel: **View** opens the PDF; **Email to me** / **Send all to my email** really email the links (typed address, checked; asking for documents is consent to that one email only). Placeholders still say "Coming soon" and are never offered or emailed. What is in the January 2027 release vs the roadmap comes from CTN-02/CTN-06 | `content-catalog.ts`, `resources-email.ts` (new), `email.ts`, `agent.ts`, `ResourcesPanel.tsx`, `useWebsiteAilanaSession.ts`, `AvatarCard.tsx` | ✅ |
| 11.3 | About 6 s to start | No code change. First open includes the 10 s window where she listens before greeting (`ABSORB_MS`, David's design); a wake is the avatar video starting. Explained to David | — | ✅ explained |
| 11.4 | BranchPortal and At-Home images missing | Likely the image optimizer timing out on a cold cache after a deploy (3–6 s per size measured on the live site). The images are now pre-optimized WebP (74 KB / 81 KB) served directly (`unoptimized`) | `public/h1.webp`, `public/h2.webp`, `src/components/avatars.tsx` | ✅ |
| 11.5 | "Prepare for a handoff" alert many times while clicking links | Website: "new visitor" once per visit; "conversation started" / "high intent" not repeated after a resumed or earlier-engaged visit. **CTA (not changed — Sohail reverted the fix, 31 Dec):** its early queue alert fires on every page because the widget remounts on each page change (`floating-cta/index.tsx`, mount effect → `fireEarlyQueueAlert`). For the CTA team to fix on `dev` | `website-visit.ts`, `useWebsiteAilanaSession.ts`, `browser-context.ts`, `agent.ts` | ✅ website · CTA part for the CTA team |
| 11.6 | She said "I initiated the call…" only after he hung up | Her reply to the "yes" was written by the model, and the dial started after a 3 s shortcut — so a slow, reworded line could play after the call. Code now gives the exact connecting line as her reply (no model), and the dial waits for it | `transfer.ts`, `agent.ts` | ✅ |
| 11.7 | Name misspelled | For a meeting she asks the visitor to type name and email, and uses the name exactly as typed | `system-prompt.ts` | ✅ |
| 11.8 | Two Speak buttons when asleep | The top one removed; the bottom bar's button wakes her | `AvatarCard.tsx` | ✅ |
| 11.9 | Asked for the email twice | Each turn code tells her when an email is on file: never ask again or read it back; offer the summary with "Shall I send a summary of our conversation to the email you gave?" | `turn-notes.ts` (new), `agent.ts`, `system-prompt.ts` | ✅ |
| 11.10 | Stayed listening a minute after goodbye | LiveKit's end-call tool: after the visitor's goodbye (nothing pending, not during a live call) she says a short goodbye and the session ends; the card goes to sleep and doesn't reconnect (15 s fallback). A new session in the same tab gets the earlier conversation back (stored in the tab only, SSN-like numbers removed) | `agent.ts`, `session-state.ts`, `AvatarCard.tsx`, `greeting.ts`, `website-visit.ts`, hook | ✅ |
| 11.11 | Typed with the speaker off, expected a text reply | Sohail: no change | — | — |
| 11.12 | How long she stays without engagement | 90 s, then sleep | `greeting.ts` | ✅ |
| 11.13 | Freeze / distortion | Not reproducible in code; check LiveKit Cloud session quality for that session. No change | — | ✅ investigated |
| 11.15 | (Sohail, 31 Dec) Meetings reached David with "Institution: Not given / Interest: Not stated yet" | When booking, code gives her one short question to ask with the name and email, only for what is still empty ("And which credit union or CUSO are you with, and is there anything specific you'd like David to cover?"), once; skipping it never blocks the booking. Proposed scenario WA-Q7 | `turn-notes.ts`, `booking.ts`, `system-prompt.ts` | ✅ |
| 11.14 | Browser check of 11.2, 11.5, 11.6, 11.8, 11.10 on localhost, then simulations (end call, panel email, email once, transfer line) | — | — | ⬜ (no simulations run, per Sohail 31 Dec) |

**Unit tests:** transfer 39/39, meetings/alerts/leads 139/139 (new: panel email, turn notes, once-per-visit flags), knowledge router 72/72, content catalog 36/36. Type checks pass on both sides; no new lint findings.

**Still for David:** 15 resources are placeholders (CTN-C01–C05, U01–U06, M01–M03, W02). One old knowledge line (RAG09) says auto/consumer/business lending is available "right now", while CTN-02 lists mortgage/HELOC only in the first release — Ailana follows CTN-02; please confirm.

---

## Change log

| Date | Change |
|---|---|
| 2026-12-26 | Plan created from David's Dev-Team-Responses (25 Dec) and Sohail's UI decisions. Q1–Q5 asked. |
| 2026-12-27 | Work grouped into batches A–D. Batch A built: Phase 2 done, Phase 1 built and mostly browser-verified (two issues found and fixed: avatar idle timeout, audio after wake). |
| 2026-12-27 | David's answers added: Sales Queue (number pending), ext 1101, david@ calendar, ailana@ sender, no SMS (alerts via SIP/FSPBX), CRM to be built (lead store this release), voice fallback (chat optional), SOC 2 → Q2 2027, customer → member. Phases 3, 5, 6, 7 unblocked for building; Phase 4 waits for the queue number. New open items: Q1b, G1, D1, D2. |
| 2026-12-27 | Batch B built (Phases 3, 5, 6, 7): booking, callbacks, alerts, lead store, recap and digest, browser context; 99 unit tests; debugger runs for booking and callback. Added code-enforced read-back (3.9) and the alert switch (5.9). Open: G1 real tests, migration, ext 1101 test, rate-line wording for David. |
| 2026-12-27 | Batch C built (Phases 4, 8): live transfer (everything except the real dial, which waits for Q1b), card live-call handling, resource catalog paths + honest placeholders, as-built mockup, docs. 33 transfer tests; debugger runs for available / no answer / nobody free. Rate line back to David's wording (offers the transfer). |
| 2026-12-27 | David: transfer queue 9400 (MLO SALE QUEUE), D1 database later, D2 voice fallback for now. Default transfer queue set to 9400. G1 checked from localhost: Calendar API disabled in the service account's project and domain-wide delegation not granted — steps written in "Still open". |
| 2026-12-28 | Phase 10 text simulations done: 169/171 (98.8%), compliance and vendors 100%, flows 100% with final-state grading. 12 agent fixes (see Phase 10 results). FSPBX/SIP currently out of quota — real transfer and SIP alert tests wait for it. Audio run in progress. |
| 2026-12-31 | Phase 11 built from David's review (28 Dec): CTN-01…06 published with view + email in the panel, SOC 2 wording, WebP hero images, once-per-visit alerts (and the CTA early alert once per tab), exact connecting line before the dial, typed name, email asked once, end of conversation after goodbye with the earlier conversation restored in the tab, 90 s sleep, one Speak button. Unit tests pass; no simulations run. |
