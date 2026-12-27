# Live Avatar Greeting & Engagement Architecture
## ConvergentAI — Seamless Visitor Engagement — v2.0

---

## Overview

When a visitor lands on convergentai.tech (or a deployed CU site), Ailana appears as a **live AI avatar** after a 10-second page absorb delay. The avatar is powered by LemonSlice Flash, which delivers cold start times of ~5 seconds or less and per-turn response latency of ~1.39–1.50 seconds during live conversation. By initiating the avatar session in the background at ~T+5, the cold start completes before the absorb window ends — the visitor sees Ailana appear live at T+10 with no visible loading state.

Ailana appears **muted** (browser audio permission has not been granted). A text hook engages the visitor visually. The visitor clicks "Speak to Ailana" to grant audio permission, at which point Ailana speaks her greeting live. The visitor can also type a message instead.

**Design constraints:**
- Page absorb delay: **10 seconds** (visitor reads landing page before Ailana appears)
- Avatar cold start (LemonSlice Flash): **~5 seconds or less**
- Per-turn response latency: **~1.39–1.50 seconds** (during live conversation)
- Background pre-warm begins at **~T+5** — cold start is invisible to visitor
- No pre-recorded video — Ailana is live from first appearance
- Browser audio requires user gesture — "Speak to Ailana" button serves as the permission trigger

---

## §1 — Engagement Flow (convergentai.tech)

### 1.1 — Three-State Visitor Experience

**State 1 — Ailana Appears (T+10, muted)**

Ailana appears as a live avatar with natural idle behavior — blinking, subtle head movement, eye contact, smiling. Audio is muted (no browser permission yet).

Displayed alongside the avatar:
- **Text hook:** "Would you like to learn how your credit union or CUSO may be able to double its market share?"
- **Button:** "Speak to Ailana" (mic icon)
- **Text input:** "or type a message..." (with send icon)

The avatar's natural movement signals that Ailana is live and present, not a static image. The text hook provides the value proposition. The button and text input give two clear paths to engage.

**Idle behavior:** LemonSlice Flash renders natural idle animations — blinking, subtle head movement, eye contact, and smiling. Hand gestures (e.g., waving) require enterprise licensing and are not included in the current plan. Natural idle behavior is sufficient to signal that Ailana is live and present.

**State 2 — Visitor Engages (audio activated)**

Visitor clicks "Speak to Ailana" — browser grants microphone and audio permission. Ailana speaks live:

> **"Thank you for participating. ConvergentAI's technology can help your credit union or CUSO achieve this objective and much more, ask me how."**

Alternatively, visitor types a message in the text input. Ailana responds live (voice + text) to whatever they typed. The spoken greeting above is skipped — Ailana responds contextually to their input.

**State 3 — Live Conversation**

The session is now a fully live two-way conversation. Ailana listens, responds, qualifies the visitor, and follows the standard session flow (discovery → value presentation → demo guidance → next steps).

### 1.2 — CU-Deployed Site Variant

For credit union member-facing deployments, the greeting is institution-branded:

**Text hook (muted):** "Hi — I'm Ailana, [Credit Union Name]'s AI assistant. Click below to get started."

**Spoken greeting (after engagement):**
> "Welcome to [Credit Union Name]. This conversation may be recorded for quality purposes. Whether you're thinking about a mortgage, home equity, or any of our products — I'm here to guide you. What can I help you with?"

Recording consent is embedded in the spoken greeting (required before continuing the voice session in CU deployments).

---

## §2 — Timing Model

### 2.1 — Page Absorb + Background Pre-Warm

```
Time 0s     2s     4s     5s     6s     8s     10s
│        │      │      │      │      │       │
├──── Visitor reads landing page (absorb phase) ──────────────►
│        │      │      │      │      │       │
│        │      │      ├───── Cold start ────┤
│        │      │      │      (~5 sec)       │
│        │      │      │      │      │       │
│        │      │      │      │      │ READY ┤
│        │      │      │      │      │       │
│        │      │      │      │      │       ├──► Ailana appears live
│        │      │      │      │      │       │    (muted, idle behavior)
│        │      │      │      │      │       │
│        │      │      │      │      │       ├──► Text hook + button
│        │      │      │      │      │       │    displayed
```

**Per-turn latency after engagement:** Once the visitor clicks "Speak to Ailana" and the conversation begins, Ailana responds to each visitor turn in ~1.39–1.50 seconds — fast enough for natural conversational pacing.

### 2.2 — Why 10 Seconds?

The 10-second absorb delay serves two purposes:
1. **UX quality:** Gives the visitor time to read the landing page content without an immediate pop-up interrupting their experience.
2. **Cold start concealment:** With LemonSlice Flash at ~5s cold start, the system begins initialization at ~T+5. The cold start completes entirely within the absorb window — the visitor never sees any loading activity.

### 2.3 — Background Loading Sequence

While the visitor reads the page, the following loads in parallel with the avatar cold start:

| Component | Action | Typical Duration | Started At |
|-----------|--------|-----------------|------------|
| **WebSocket** | Establish persistent connection to session server | 1–2 sec | T+0 (page load) |
| **RTC Peer Connection** | WebRTC signaling, ICE candidates, DTLS handshake | 2–4 sec | T+0 (parallel) |
| **Avatar Session** | LemonSlice Flash cold start — load model, init rendering | ~5 sec | T+5 |
| **Voice Pipeline** | Initialize bidirectional audio stream, noise cancellation | 2–4 sec | T+1 |
| **STT Model** | Load speech-to-text model/connection | 2–4 sec | T+2 |
| **TTS Voice Cache** | Pre-cache Ailana's voice model for instant first response | 2–3 sec | T+2 |
| **Session Context** | Load visitor profile, institution config, content catalog, prompt layers | 1–2 sec | T+3 |
| **Queue Notification** | Alert queue members: "New visitor on [page]" | 0.5 sec | T+0 (immediate) |

**Key insight:** The avatar cold start (~5s) and the communication stack load in parallel. By starting the avatar at T+5, both the avatar and the full communication stack are ready by T+10. Once live, Ailana's per-turn response latency of ~1.39–1.50s delivers natural conversational pacing.

### 2.4 — Early Readiness

If the entire stack (including avatar) is ready before T+10:
- System holds — Ailana does **not** appear early.
- The 10-second absorb is a fixed UX decision, not a loading buffer.
- Avatar session stays warm in the background, ready for instant display at T+10.

### 2.5 — Late Readiness (Slow Network)

If LemonSlice Flash cold start takes longer than typical (network degradation):
- **5–7 sec cold start:** Still invisible if started early enough. The default T+5 start provides a 5-second buffer within the 10-second window.
- **7–10 sec cold start (poor network):** Ailana may appear 1–2 seconds late. Display a subtle loading state: Ailana's avatar area with a soft pulse animation and "Ailana is joining..." text.
- **10+ sec total failure:** Fall back to text chat (see §4 Failure Handling).

**Adaptive pre-warm:** Based on `navigator.connection.effectiveType`, adjust pre-warm timing:
- **4G / WiFi:** Start avatar at T+5 (default — 5s buffer)
- **3G:** Start avatar at T+3 (7s buffer)
- **2G / slow-3g:** Start avatar at T+1 (maximum buffer) + extend absorb to 15 seconds if needed

---

## §3 — Browser Audio Permission Model

### 3.1 — The Permission Challenge

Modern browsers require a **user gesture** (click, tap) before granting access to:
- Audio output (autoplay policy)
- Microphone input (permission prompt)

Ailana cannot speak or listen until the visitor interacts. This is a browser security requirement, not a design choice.

### 3.2 — Solution: "Speak to Ailana" Button

The "Speak to Ailana" button serves triple duty:
1. **User gesture** — satisfies browser autoplay policy for audio output
2. **Permission trigger** — prompts browser microphone permission dialog
3. **Engagement signal** — explicit opt-in to voice conversation

**Flow after click:**
1. Browser grants audio output permission → Ailana's voice becomes audible
2. Browser prompts for microphone permission → visitor approves or denies
3. If mic approved: full two-way voice conversation
4. If mic denied: Ailana speaks, visitor types (voice + text hybrid mode)

### 3.3 — Text Input Alternative

The text input field ("or type a message...") provides an alternative engagement path:
- Visitor types a message and hits send
- This is a user gesture — audio output permission is granted
- Ailana responds by voice + text to whatever the visitor typed
- The scripted spoken greeting is **skipped** — Ailana responds contextually
- Microphone prompt may appear on Ailana's first spoken response (browser-dependent)

### 3.4 — Why Not Auto-Speak?

Ailana appears muted because:
- Browsers block autoplay audio without user gesture — Ailana literally cannot speak
- Even if technically possible (some browsers, some conditions), unexpected audio is a negative UX pattern
- The muted state with text hook creates curiosity and voluntary engagement
- Visitors who choose to engage are higher quality leads

---

## §4 — Failure Handling

### 4.1 — Avatar Fails to Initialize

If LemonSlice Flash fails to start within the absorb window + 5 second grace period:

**Fallback 1 — Text chat mode:**
Text chat interface appears in Ailana's space. Text displayed:
> "Hi — I'm Ailana, ConvergentAI's AI concierge. I'm having a little trouble with my video connection today, but I can still help you right here. What brings you to ConvergentAI?"

**Fallback 2 — Background retry:**
Continue attempting avatar initialization with exponential backoff. If avatar recovers within 60 seconds:
> "Great news — my video connection is ready now. Want to switch to a face-to-face conversation?"

**Fallback 3 — Schedule:**
If all real-time channels fail:
> "I'm having some trouble with our live connection today. Can I schedule a call or demo for you instead?"

### 4.2 — Mid-Session Failures

If the avatar connection drops during an active conversation:
1. Conversation state is preserved — no data loss
2. Automatic reconnection attempt (3 retries, exponential backoff)
3. If reconnection fails, degrade to text chat with full conversation history maintained
4. Offer to schedule a follow-up: "It looks like we lost our video connection. Everything we've discussed is saved. Want to continue by text, or shall I schedule a call?"

---

## §5 — Queue Notifications & Activity Alerts

### 5.1 — Notification Triggers

| Event | Notification | Recipients |
|-------|-------------|------------|
| Visitor lands on site | "New visitor on [page name]" | Assigned queue members |
| Visitor engages Ailana (clicks button/types) | "Active conversation started — [visitor type if known]" | Assigned queue members |
| Visitor reaches qualification stage | "Qualified lead — [product interest], [institution if known]" | Queue lead + assigned members |
| Visitor requests human | "Transfer requested — [product], [urgency]" | Available agents in matching queue |
| Visitor schedules meeting | "Meeting booked — [date/time], [topic]" | Assigned specialist + calendar |
| High-intent signals detected | "High-intent visitor — [signals: returning, multiple pages, demo request]" | Queue lead |

### 5.2 — Notification Channels
- In-app toast notifications (LiveAgent workspace)
- Browser push notifications (if enabled)
- Mobile push (if mobile app deployed)
- Email digest (configurable: real-time, hourly, or daily summary)
- SMS alert (configurable per queue member for high-priority triggers)

### 5.3 — Queue Member Configuration
Each queue member configures:
- Which trigger events they receive
- Which notification channels are active
- Quiet hours / Do Not Disturb windows
- Product-line subscriptions (e.g., only mortgage leads, only CUSO inquiries)

---

## §6 — Improvement Recommendations

### 6.1 — Progressive Engagement (Recommended)

Instead of Ailana appearing at a fixed T+10 for all visitors, implement progressive engagement:

**Step 1 — Passive arrival:** Visitor lands on page. No Ailana yet. The 10-second absorb lets them read.

**Step 2 — Ailana appears (T+10):** Live avatar with text hook + engagement options.

**Step 3 — Scroll-aware trigger (alternative):** If the visitor scrolls past a key section before T+10, trigger Ailana early (minimum T+5 to allow stack loading). Engaged visitors who are actively reading may respond better to an earlier appearance.

### 6.2 — Pre-warming on Page Navigation (Recommended)

If the site has multiple pages (home, features, AI, demo), begin pre-warming the communication stack on the visitor's **second** page:

- First page visit: Track interest, begin WebSocket/RTC only.
- Second page visit: Begin full stack pre-warm including avatar session.
- By the time the absorb window completes, everything is already loaded.

**Why:** Reduces effective load time to near-zero for multi-page visitors.

### 6.3 — Return Visitor Recognition (Recommended)

For visitors with a session cookie from a previous visit:
- Skip or shorten the absorb delay (they already know the page)
- Personalized text hook: "Welcome back — ready to pick up where we left off?"
- Pre-load any context from their previous session

### 6.4 — Greeting Variants for A/B Testing (Recommended)

| Variant | Context | Text Hook |
|---------|---------|-----------|
| **General** | convergentai.tech home page | "Would you like to learn how your credit union or CUSO may be able to double its market share?" |
| **CUSO-focused** | /cuso landing page | "Managing multiple credit unions? See how one platform serves them all." |
| **CU-focused** | /credit-unions page | "Your members are visiting after hours. Are you capturing those opportunities?" |
| **Return visitor** | Session cookie detected | "Welcome back — ready to pick up where we left off?" |
| **Demo-specific** | Linked from demo form | "I can walk you through a live demo right now. Want to see it?" |

### 6.5 — Analytics & Monitoring (Recommended)

Track these metrics to optimize the engagement experience:

| Metric | What It Tells You |
|--------|-------------------|
| Absorb-to-engagement rate | What % of visitors who see Ailana click the button or type? |
| Button vs. text input split | Do visitors prefer voice or text engagement? |
| Time to engagement | How long after Ailana appears before visitor engages? |
| Avatar cold start (P50, P95, P99) | Is LemonSlice Flash performing within spec? |
| Fallback trigger rate | How often does the avatar fail to load? |
| First visitor utterance timing | When do visitors first speak or type after engaging? |
| Qualification rate | What % of engaged visitors reach qualification? |
| Queue notification → agent action latency | How fast are agents responding? |
| Session duration by engagement path | Do voice-first or text-first visitors have longer sessions? |
| After-hours engagement rate | Are visitors engaging outside business hours? |

---

## §7 — Deployment Checklist

### Avatar & Infrastructure
- [ ] Configure LemonSlice Flash avatar session with Ailana's appearance
- [ ] Implement 10-second absorb delay with background pre-warm at T+5
- [ ] Implement adaptive pre-warm timing based on connection quality
- [ ] Test cold start times across network conditions (4G, 3G, 2G)
- [ ] Verify natural idle behavior (blinking, movement, smile) during muted state
- [ ] Load test avatar initialization under concurrent visitor load

### Engagement UX
- [ ] Build text hook display (synced with avatar appearance at T+10)
- [ ] Build "Speak to Ailana" button with mic icon
- [ ] Build text input field with send icon ("or type a message...")
- [ ] Implement browser audio permission flow on button click
- [ ] Implement microphone permission handling (approve → voice mode, deny → hybrid mode)
- [ ] Handle text input engagement path (skip scripted greeting, respond contextually)
- [ ] Build Ailana's spoken greeting delivery after engagement

### CU-Deployed Variants
- [ ] Build institution-branded text hook with [Credit Union Name] substitution
- [ ] Embed recording consent in spoken greeting for CU deployments
- [ ] Configure per-tenant avatar styling and branding
- [ ] Cache per-tenant configurations for fast session init

### Failure Handling
- [ ] Implement text chat fallback for avatar initialization failure
- [ ] Build background retry with exponential backoff
- [ ] Implement mid-session reconnection (3 retries)
- [ ] Build graceful degradation from voice → text with conversation preservation
- [ ] Implement schedule-a-call fallback for persistent failures

### Queue & Notifications
- [ ] Configure queue notification triggers for all visitor events
- [ ] Set up notification channels (in-app, push, email, SMS)
- [ ] Build queue member configuration UI (triggers, channels, quiet hours)

### Analytics
- [ ] Implement event tracking for all metrics in §6.5
- [ ] Build dashboard for engagement funnel (appear → engage → qualify → convert)
- [ ] Set up alerting for avatar cold start P95 regression
- [ ] A/B test infrastructure for greeting variants

### Visual Consistency
- [ ] Ensure Ailana's avatar appearance matches across all deployment contexts
- [ ] Verify avatar renders correctly on mobile viewports
- [ ] Test dark/light theme compatibility
- [ ] Verify text hook readability across screen sizes

---

*End of Live Avatar Greeting & Engagement Architecture — v2.0*
*Supersedes v1.0 (pre-recorded video approach)*
