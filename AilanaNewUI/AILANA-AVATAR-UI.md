# Ailana Avatar UI — Project Context

> **Status:** Scaffold complete, pending integration and QA
> **Stack:** Next.js 14 (App Router) · TypeScript · CSS Modules · LemonSlice avatar · LiveKit real-time
> **Last updated:** 2026-11-30

---

## 1. What This Is

A redesigned avatar-first UI for ConvergentAI's Ailana platform. Ailana is an AI mortgage and HELOC assistant that communicates with borrowers via a real-time avatar powered by LemonSlice (over LiveKit). The UI also supports voice-only, text chat, and warm transfer to a licensed loan officer.

The previous design had a gate screen that forced users to pick a communication channel before seeing the avatar. That added friction and a ~15-second verbal greeting explaining options. The redesign eliminates the gate: the avatar is live on page load, the greeting is ~3 seconds, and channel options are always visible but never blocking.

---

## 2. Design Decisions (Locked)

These decisions are finalized. Do not revisit without product approval.

**Avatar-first, no gate screen.** The avatar connects and begins speaking on page load. Users never choose a channel before seeing value.

**Short greeting.** `"Hi, I'm Ailana, your AI mortgage and HELOC assistant. How can I help you today?"` — that's it. No channel explanation, no compliance disclosures in speech. Target delivery: ~3 seconds.

**"Switch to:" channel bar on every screen.** Four pill buttons: Avatar (blue when active), Voice, Text, Loan Officer (green outline). Appears on welcome screen below the listening bar and on conversation screen below call controls. On mobile (≤480px), pills show icons only (no text labels).

**Consent before recording.** The avatar greeting plays as one-way non-recorded playback. A consent bar appears after the greeting: `"This conversation is recorded for quality and compliance."` with a "Got it" button. The mic and two-way recording activate only after consent. Consent event is audit-logged with sessionId and ISO timestamp.

**CC toggle, not speech bubble.** There is no text overlay on the avatar frame. A CC button in the upper-right of the video area toggles closed captions below the avatar. If the user hasn't enabled CC, they hear but don't see the greeting text.

**MLO attribution bar appears only after assignment.** When a supervising loan officer is assigned mid-session, a green bar appears showing their name, NMLS number, title, and phone. Before assignment, only institutional NMLS is shown in the compliance footer.

**Dark theme.** Background `#0a0a0f`, surface `rgba(255,255,255,0.04)`, accent blue `#3b82f6`, accent green `#4ade80`, accent red `#ef4444`. All values are in CSS custom properties in `app/globals.css`.

---

## 3. Screens

### 3.1 Welcome Screen (`/`)

Top to bottom:

1. **Top bar** — "AILANA" brand text, left-aligned
2. **Avatar frame** — 16:9 dark container, LIVE badge (green dot + "LIVE") upper-left, CC toggle upper-right, captions area at bottom (hidden by default)
3. **Consent bar** — appears after greeting completes; blue info icon, disclosure text, "Got it" button; animates out on accept
4. **Listening bar** — microphone icon + waveform visualization; starts inactive/greyed; activates (blue glow) after consent
5. **Channel switcher** — "SWITCH TO:" label + four pills
6. **Compliance footer** — Equal Housing Lender icon + "Equal Housing Lender · AI-assisted process · NMLS #12345 · Privacy policy"

Component: `components/welcome/WelcomeScreen.tsx`

### 3.2 In-Conversation Screen (`/conversation`)

Top to bottom:

1. **Top bar** — ConvergentAI logo + name left, close (×) button right
2. **Video area** — full-width; REC indicator (red dot + "REC") + elapsed timer upper-left; CC toggle upper-right; avatar video fills area; "Ailana AI" label with green dot lower-left; self-view PIP lower-right; captions at bottom
3. **Call controls** — Mute, Video, End (red circle), Share, More
4. **Channel switcher** — same "SWITCH TO:" pattern
5. **MLO bar** — hidden until assigned; green left-border, initials badge, "Your loan officer: [Name], NMLS #[number]", title, phone link
6. **Compliance footer** — single line: "Equal Housing Lender · AI-assisted process · NMLS #12345 · Privacy policy"

Component: `components/conversation/ConversationScreen.tsx`

### 3.3 Responsive Behavior

At ≤480px (mobile):

- Channel switcher pills → icon-only (no text labels)
- MLO bar and compliance footer merge into a single small text line
- Call controls remain full-width, icons slightly smaller
- Self-view PIP scales down

Hook: `hooks/useMediaQuery.ts` exports `useIsMobile()` (breakpoint: 480px)

---

## 4. Regulatory & Compliance Requirements

These are non-negotiable. Every screen must satisfy them.

**SAFE Act / NMLS:**
- Institutional NMLS number visible on every screen (compliance footer)
- Individual MLO NMLS visible only when a supervising MLO is assigned (MLO bar)
- Both institutional and individual numbers must be actual registered numbers

**AI Transparency (Michigan DIFS Bulletin 2026-03):**
- "Ailana AI" label visible during avatar interaction (on video area)
- "AI-assisted process" text in compliance footer
- Ailana must never represent itself as a licensed loan officer

**Recording Consent:**
- Explicit consent required before mic activation and recording begins
- Consent event logged to audit trail: `{ type: 'consent_granted' | 'consent_revoked', sessionId, timestamp }`
- Avatar greeting plays as non-recorded one-way playback (no consent needed for that)

**Human Contact Option:**
- "Loan Officer" button in channel switcher on every screen (green outline distinguishes it from AI channels)
- Satisfies requirement that users can always reach a human

**Equal Housing Lender:**
- Equal Housing Lender icon and text in compliance footer on every screen
- Privacy policy link in footer

---

## 5. Tech Stack & Architecture

### 5.1 Dependencies

```json
{
  "next": "^14.2.0",
  "react": "^18.3.0",
  "react-dom": "^18.3.0",
  "livekit-client": "^2.6.0",
  "@livekit/components-react": "^2.6.0"
}
```

### 5.2 Project Structure

```
ailana-avatar-ui/
├── app/
│   ├── layout.tsx                     # Root layout, dark theme, global CSS
│   ├── page.tsx                       # Welcome screen route
│   ├── globals.css                    # CSS custom properties, keyframe animations
│   ├── conversation/
│   │   └── page.tsx                   # In-conversation route
│   └── api/avatar/token/
│       └── route.ts                   # LiveKit token endpoint (stub — TODO)
├── components/
│   ├── shared/
│   │   ├── ChannelSwitcher.tsx/.css   # 4-pill channel bar, compact prop for mobile
│   │   ├── TopBar.tsx/.css            # variant='welcome' | 'conversation'
│   │   ├── CCToggle.tsx/.css          # Closed caption toggle button
│   │   ├── ComplianceFooter.tsx/.css  # variant='welcome' | 'conversation' | 'mobile'
│   │   └── MLOBar.tsx/.css            # Loan officer attribution bar
│   ├── welcome/
│   │   ├── WelcomeScreen.tsx/.css     # Orchestrator: consent + CC + channel state
│   │   ├── AvatarFrame.tsx/.css       # Video area with LIVE badge, CC, captions
│   │   ├── ConsentBar.tsx/.css        # Recording consent UI
│   │   └── ListeningBar.tsx/.css      # Mic + waveform, inactive until consent
│   └── conversation/
│       ├── ConversationScreen.tsx/.css # Orchestrator: MLO, timer, mobile detection
│       ├── VideoArea.tsx/.css          # Full video with REC, CC, PIP, captions
│       ├── CallControls.tsx/.css       # Mute / Video / End / Share / More
│       └── ControlsArea.tsx/.css       # Controls + switcher + MLO + compliance
├── hooks/
│   ├── useAvatarSession.ts            # LiveKit Room lifecycle, track subscription
│   ├── useConsent.ts                  # Consent grant/revoke + audit logging
│   ├── useChannel.ts                  # Active channel state + transition callbacks
│   ├── useCaptions.ts                 # CC toggle + caption text buffer
│   └── useMediaQuery.ts              # Responsive breakpoint hook
└── lib/
    ├── types.ts                       # Channel, MLOInfo, ComplianceConfig, ConsentState
    ├── compliance.ts                  # DEFAULT_COMPLIANCE, AVATAR_GREETING, CONSENT_DISCLOSURE
    └── livekit.ts                     # fetchAvatarSessionToken(), formatElapsed()
```

### 5.3 CSS Design Tokens

All theming is via CSS custom properties in `app/globals.css`:

```css
--bg-primary: #0a0a0f;
--bg-surface: rgba(255, 255, 255, 0.04);
--accent-blue: #3b82f6;
--accent-green: #4ade80;
--accent-red: #ef4444;
--text-primary: rgba(255, 255, 255, 0.95);
--text-secondary: rgba(255, 255, 255, 0.6);
--radius-sm: 6px;
--radius-md: 12px;
--radius-lg: 16px;
--radius-pill: 20px;
```

Keyframe animations defined: `pulse`, `micGlow`, `wave`, `blink`, `recPulse`, `audioBar`.

### 5.4 Avatar Integration (LemonSlice + LiveKit)

The avatar provider is **LemonSlice**, which runs over **LiveKit** for real-time audio/video transport.

`hooks/useAvatarSession.ts` manages the full lifecycle:
- Creates a LiveKit `Room` with `adaptiveStream` and `dynacast` enabled
- Subscribes to remote tracks via `RoomEvent.TrackSubscribed` — video goes to avatarVideoRef, audio to avatarAudioRef
- Listens for `RoomEvent.DataReceived` for LemonSlice avatar state messages (`{ type: 'avatar_state', state: 'speaking' | 'listening' }`)
- Provides `connect()`, `disconnect()`, `toggleMute()`, `toggleVideo()` controls
- Tracks elapsed session time

`app/api/avatar/token/route.ts` is a stub that needs to be wired up with `livekit-server-sdk` to generate participant tokens server-side.

---

## 6. User Flow

| Step | What happens | Recording? |
|------|-------------|-----------|
| 1 | Page loads, avatar connects via LiveKit, begins greeting | No — one-way playback |
| 2 | Greeting finishes (~3s), consent bar slides in | No |
| 3 | User taps "Got it" — consent logged, mic activates | Yes — recording begins |
| 4 | Two-way conversation (avatar or voice) | Yes |
| 5 | MLO assigned mid-session → MLO bar appears | Yes |
| 6 | User ends session or switches to loan officer | Depends on channel |

---

## 7. TODOs for Dev Team

These are the items that need implementation work beyond the scaffold:

### Must-do (P0)

- [ ] **Wire up LiveKit token endpoint** — `app/api/avatar/token/route.ts` is a stub. Needs `livekit-server-sdk` to generate tokens with the LemonSlice participant identity. Environment variables: `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL`.
- [ ] **Integrate LemonSlice avatar SDK** — The scaffold uses raw LiveKit track subscription. LemonSlice likely has its own SDK or REST API for creating avatar sessions. Wire this into `useAvatarSession.ts`.
- [ ] **Consent audit logging** — `useConsent.ts` logs to console. Connect to your actual audit service (API endpoint or event bus).
- [ ] **Channel transition handlers** — `useChannel.ts` has an `onChannelChange` callback but no implementation. Each channel needs: Avatar → already handled; Voice → drop video track, keep audio; Text → route to chat UI; Loan Officer → trigger warm transfer flow.
- [ ] **Replace placeholder NMLS numbers** — `lib/compliance.ts` has `institutionalNmls: '12345'`. Replace with actual company NMLS. MLO NMLS comes from your session/assignment service.
- [ ] **Privacy policy URL** — Currently `/privacy`. Point to actual page.

### Should-do (P1)

- [ ] **End session flow** — The red "End" button needs to disconnect LiveKit, clean up tracks, and route somewhere (thank-you screen, survey, or back to welcome).
- [ ] **Share / More buttons** — `CallControls.tsx` renders them but they're no-ops. Decide what "Share" means (screen share? document share?) and what "More" expands to.
- [ ] **Error / reconnection states** — `useAvatarSession.ts` sets an `error` status but the UI doesn't surface it. Add error overlay and auto-reconnect logic.
- [ ] **Loading / connecting state** — Show a skeleton or spinner in the avatar frame while LiveKit connects.
- [ ] **Caption source** — `useCaptions.ts` manages toggle state and a text buffer but doesn't receive actual caption data. Wire to your STT service or LiveKit data channel for real-time transcription.

### Nice-to-have (P2)

- [ ] **Animated avatar idle state** — Placeholder silhouette in the frame. Replace with LemonSlice idle animation or a branded loading visual.
- [ ] **Session persistence** — If the user refreshes mid-conversation, can they rejoin? LiveKit supports reconnection but you need token caching.
- [ ] **Analytics events** — Track: greeting_started, consent_granted, consent_revoked, channel_switched, mlo_assigned, session_ended. Send to your analytics pipeline.

---

## 8. Environment Variables

```env
NEXT_PUBLIC_LIVEKIT_URL=wss://your-livekit-server.example.com
LIVEKIT_API_KEY=your-api-key
LIVEKIT_API_SECRET=your-api-secret
LEMONSLICE_API_KEY=your-lemonslice-key
```

---

## 9. Getting Started

```bash
cd ailana-avatar-ui
npm install
cp .env.example .env.local   # fill in LiveKit + LemonSlice credentials
npm run dev                   # http://localhost:3000
```

The welcome screen renders at `/` and the conversation screen at `/conversation`. Without LiveKit credentials, the avatar frame shows the placeholder silhouette and all UI chrome is functional (consent flow, CC toggle, channel switcher, responsive layout).

---

## 10. Associated Deliverables

| File | Description |
|------|-------------|
| `ailana-avatar-mockup.html` | Interactive welcome screen mockup (consent flow, CC toggle) |
| `ailana-in-conversation.html` | In-conversation screen mockup with MLO bar and call controls |
| `ailana-responsive-comparison.html` | Side-by-side mobile (375px) vs desktop (680px) comparison |
| `Ailana-Avatar-UI-Functional-Spec.docx` | 7-page functional specification (design principles, screen specs, compliance, user flow) |
| `Ailana-Avatar-UI-Mockups.docx` | Visual mockup gallery with screenshots and annotations |
| `ailana-avatar-ui.zip` | Packaged Next.js project (this codebase) |

---

## 11. Rules for AI Assistants Working on This Codebase

When helping developers with this project:

1. **Do not remove or weaken compliance elements.** The Equal Housing Lender footer, AI disclosure, NMLS numbers, and consent flow are regulatory requirements. They must remain on every screen.
2. **Do not add a gate screen.** The avatar-first design is intentional. Never require the user to pick a channel before seeing the avatar.
3. **Do not make the greeting longer.** The greeting is exactly: `"Hi, I'm Ailana, your AI mortgage and HELOC assistant. How can I help you today?"` — no channel explanations, no compliance text, no upsells.
4. **Keep the "Switch to:" pattern consistent.** Both screens use the same four-pill channel bar with the same labels. Do not rename channels, reorder them, or move the bar into the top nav.
5. **Consent must precede recording.** Never activate the microphone or begin recording before the user acknowledges the consent bar.
6. **Use CSS custom properties for all colors and radii.** Do not hard-code hex values in component CSS. The dark theme tokens are in `globals.css`.
7. **CSS Modules only** — no Tailwind, no styled-components, no CSS-in-JS. Each component has a co-located `.module.css` file.
8. **LemonSlice is the avatar provider. LiveKit is the transport layer.** Do not swap in a different avatar SDK or WebRTC provider without product approval.
9. **Responsive breakpoint is 480px.** Mobile adaptations use the `useIsMobile()` hook. Do not add additional breakpoints without design review.
10. **Ailana must never claim to be a licensed loan officer.** The "Ailana AI" label and "AI-assisted process" disclosure must remain visible during all avatar interactions.
