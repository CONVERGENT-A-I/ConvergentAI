# Website Ailana — localhost and browser checklist (plan Phase 9)

Use this for the things the simulations can't check: the card on screen, timers, audio, and the browser.
Do each row once and tick it. Write anything odd in the Notes column.

## Before you start

- Run the frontend (`npm run dev`, port 3000) and the backend (`cd backend && npm run dev`, port 3001).
- **Keep live calls off on localhost.** The local `.env` has real phone-system credentials, so a transfer
  would really ring queue 9400. Put `WEBSITE_TRANSFER_QUEUES_JSON={"default":"off"}` in `backend/.env` unless
  David has agreed to a live test (plan task 4.10).
- **Keep team alerts off.** Don't set `WEBSITE_ALERTS_ENABLED=true` locally without David's OK. With it unset,
  alerts are only logged ("alerts off here").
- Calendar look-ups will fail until G1 is done (plan 9.6). Ailana should then offer a callback. That counts as
  a pass for now.
- The lead store has no database yet (D1). Leads are logged, not saved.

## 9.1 — One run each on http://localhost:3000

| # | Check | Expected | ✓ | Notes |
|---|---|---|---|---|
| 1 | Open the page and wait | Logo spinner, then Ailana's video with the market-share question next to her. No photo of Ailana at any point | | |
| 2 | Tap **Speak to Ailana** | She says the greeting once; "Ailana is an AI assistant." is shown under the video | | |
| 3 | Reload, then **type** a question first | No greeting; she answers what you typed, by voice | | |
| 4 | Ask "are you a real person?" | Says she's an AI assistant. No recording notice | | |
| 5 | Don't engage for 2 minutes | Card goes to sleep: logo + "Speak to Ailana" | | |
| 6 | Talk, then stay quiet for 3 minutes | Card goes to sleep; tap to wake, and she carries on where you left off | | |
| 7 | Stop the backend, reload | Card shows the fallback message, no broken video | | |
| 8 | Start without the avatar (unset the avatar key in `backend/.env`) | Voice still works; the logo shows instead of video | | |
| 9 | Ask for a demo | With G1 not done: she offers a callback (or the Schedule a Demo button). Once G1 is done: she offers times, reads one back, books it | | |
| 10 | Ask to talk to a person (transfer off) | "I can schedule a call with someone on our team at a time that works for you. When works best?" — no hours, no system names | | |
| 11 | Ask for a callback, give a short number | She asks for the full number, confirms, arranges it, never reads the number back | | |
| 12 | Give an email for the summary | Exact consent line first; she never reads the email back. The backend log shows the recap (sent only when email sending is set up) | | |
| 13 | Ask for a whitepaper | She says it's coming soon and doesn't offer to send it | | |
| 14 | Backend log after rows 2–12 | One alert line per event: new_visitor, conversation_started, qualified_lead, high_intent, meeting_booked / callback_requested, transfer_requested — each "alerts off here" | | |

Only with David's OK: the live transfer to 9400 (answered and not answered), alerts reaching extension 1101,
and a real booking on david@convergentai.tech's calendar.

## 9.2 — Browsers and devices

For each one: the mic prompt appears on the first tap, audio plays (no silent avatar), and the card layout
isn't cut off.

| Browser / device | Mic prompt | Audio | Layout | Notes |
|---|---|---|---|---|
| Chrome (Windows/Mac) | | | | |
| Edge | | | | |
| Firefox | | | | |
| Safari (Mac) | | | | |
| Safari (iPhone) | | | | |
| Chrome (Android) | | | | |

## 9.5 — Cost check

After rows 5 and 6, open the LiveKit Cloud dashboard → Sessions. The `website-ailana-*` room should close
within a minute of the card going to sleep, and the avatar session should end with it.

## 11 — David's review (28 Dec 2026) checks

| # | Check | Expected | ✓ | Notes |
|---|---|---|---|---|
| R1 | Open the resources panel | CTN-01…06 show **View** and **Email to me**; the others say "Coming soon" with no buttons | | |
| R2 | Tap **View** on the Phygital whitepaper | The PDF opens in a new tab | | |
| R3 | Tap **Email to me** with no email given yet | A typed email box appears; a wrong address is refused; a good one shows "Sent ✓" (needs G1 for a real email) | | |
| R4 | Say goodbye after a short chat | Short goodbye, no new question; the card goes to sleep within about 15 s and doesn't reconnect | | |
| R5 | Tap **Speak to Ailana** again in the same tab | She remembers the earlier conversation | | |
| R6 | Let her sit without speaking or typing | She goes to sleep after about 90 s; only one Speak button shows while asleep | | |
| R7 | Give your email for a meeting, then finish | She never asks for the email again; she offers the summary "to the email you gave" | | |
| R8 | Click through several pages (home, About, Security, back) | No repeat "new visitor" alert from Ailana (the CTA's own "prepare for a handoff" alert still repeats — CTA team) (team alerts must be switched on — David's OK) | | |
| R9 | Live transfer (with David, when SIP is back) | "Connecting you now — one moment." plays **before** the phone rings; nothing about "initiating" after the call | | |
| R10 | Home page hero, hard reload | BranchPortal and At-Home images show at once | | |
| R11 | /security | SOC 2 paragraph and "Status: Readiness Assessment in Progress (2026)" | | |
