# Ailana Avatar UI — Implementation Plan

> **Status:** Planning complete — ready to implement
> **Last updated:** 2026-12-01
> **Spec source:** `AilanaNewUI/AILANA-AVATAR-UI.md`
> **Mockups:** `AilanaNewUI/ailana-avatar-mockup.html`, `ailana-in-conversation.html`, `ailana-responsive-comparison.html`

---

## What We Are Changing — and What We Are Not

### What stays the same (do not touch)
- All existing marketing pages: `/`, `/about`, `/ai`, `/features`, `/pilot`, `/security`, `/privacy`, `/whitepaper`, `/termsandconditions`
- All backend LiveKit + LemonSlice integration code (`src/components/floating-cta/*.tsx`)
- All existing hooks and business logic (affordability, OTP, transcript, MLO detection, calendar, compliance gate)
- `backend/` agent code — zero changes
- Tailwind CSS setup — the new screens will use Tailwind, not CSS Modules (we adapt David's spec to the existing stack)

### What changes
- A new avatar-first experience replaces the floating CTA's channel-gate flow
- Two new dedicated routes: `/ailana` (Welcome Screen) and `/ailana/conversation` (In-Conversation Screen)
- The existing floating CTA button on the main site will link to `/ailana` instead of opening inline
- Design tokens from David's spec will be added to `globals.css`

### Architecture decision
New pages live at `/ailana` and `/ailana/conversation`. The marketing site links to them. This approach carries **zero risk** to existing pages — rollback is a one-line href change. All existing FloatingCTA sub-components (affordability, OTP, transcript, etc.) will be wired into the new ConversationScreen over phases.

---

## Phase 1 — Foundation: Design Tokens & Shared Components
**Goal:** Shared building blocks that both screens need. No routing, no LiveKit yet.

### Tasks
- [ ] 1.1 Add new CSS tokens to `src/app/globals.css`
  - `--avatar-bg: #0a0a0f` (screen background — different from site bg)
  - `--avatar-surface: rgba(255,255,255,0.04)`
  - `--avatar-accent-blue: #3b82f6`
  - `--avatar-accent-green: #4ade80`
  - `--avatar-accent-red: #ef4444`
  - Keyframes: `pulse`, `micGlow`, `wave`, `blink`, `recPulse`, `audioBar`

- [ ] 1.2 Create `src/components/ailana-ui/TopBar.tsx`
  - `variant="welcome"` → "AILANA" text, left-aligned
  - `variant="conversation"` → ConvergentAI logo + name left, × button right

- [ ] 1.3 Create `src/components/ailana-ui/ChannelSwitcher.tsx`
  - Four pill buttons: Avatar (blue when active), Voice, Text, Loan Officer (green outline)
  - `compact` prop: on mobile (≤480px) shows icons only, no text
  - "SWITCH TO:" label (or "SWITCH:" on mobile)

- [ ] 1.4 Create `src/components/ailana-ui/CCToggle.tsx`
  - Single button, upper-right of video area
  - Toggles closed captions on/off

- [ ] 1.5 Create `src/components/ailana-ui/ComplianceFooter.tsx`
  - `variant="welcome"` → Equal Housing Lender icon + text + AI disclosure + NMLS + Privacy link (two lines)
  - `variant="conversation"` → single compact line
  - `variant="mobile"` → merged single text line

- [ ] 1.6 Create `src/components/ailana-ui/MLOBar.tsx`
  - Hidden by default; shown when `mlo` prop is provided
  - Green left-border, initials badge, name, NMLS, title, phone link

- [ ] 1.7 Create `src/hooks/ailana/useMediaQuery.ts`
  - `useIsMobile()` → breakpoint 480px

---

## Phase 2 — Welcome Screen
**Goal:** Static/interactive Welcome Screen at `/ailana`. No live LiveKit yet — works with placeholder avatar.

### Tasks
- [ ] 2.1 Create `src/components/ailana-ui/welcome/AvatarFrame.tsx`
  - 16:9 dark container
  - LIVE badge (green dot + "LIVE") upper-left
  - CC toggle upper-right
  - Placeholder silhouette in center
  - Captions area at bottom (hidden by default, shown when CC active)

- [ ] 2.2 Create `src/components/ailana-ui/welcome/ConsentBar.tsx`
  - Blue info icon + "This conversation is recorded for quality and compliance." + "Got it" button
  - Hidden until `visible` prop true
  - Animates out on accept (slide down / fade)

- [ ] 2.3 Create `src/components/ailana-ui/welcome/ListeningBar.tsx`
  - Microphone icon + "Speak or type your question..." placeholder + waveform bars
  - Inactive/greyed when `active={false}` (before consent)
  - Blue glow when `active={true}` (after consent)

- [ ] 2.4 Create `src/components/ailana-ui/welcome/WelcomeScreen.tsx`
  - Orchestrates: consent state, CC state, channel state, isMobile
  - Layout top to bottom: TopBar → AvatarFrame → ConsentBar → ListeningBar → ChannelSwitcher → ComplianceFooter
  - Consent flow: consentBar visible after simulated greeting delay → user clicks "Got it" → listeningBar activates

- [ ] 2.5 Create route `src/app/ailana/page.tsx`
  - Renders `<WelcomeScreen />`
  - Full-screen dark background, no site navbar

- [ ] 2.6 Test: Welcome Screen renders correctly on desktop and mobile (375px)

---

## Phase 3 — In-Conversation Screen
**Goal:** Static In-Conversation Screen at `/ailana/conversation`. Matches mockup exactly before any live integration.

### Tasks
- [ ] 3.1 Create `src/components/ailana-ui/conversation/VideoArea.tsx`
  - Full-width dark container
  - REC indicator (red dot + "REC") + elapsed timer, upper-left
  - CC toggle upper-right
  - Placeholder avatar silhouette fills area
  - "Ailana AI" label with green dot, lower-left
  - Self-view PIP (small rounded box), lower-right
  - Captions at bottom when CC active

- [ ] 3.2 Create `src/components/ailana-ui/conversation/CallControls.tsx`
  - Five buttons: Mute (mic icon), Video (camera icon), End (red circle), Share, More (···)
  - Labels below each icon

- [ ] 3.3 Create `src/components/ailana-ui/conversation/ControlsArea.tsx`
  - Stacks: CallControls → ChannelSwitcher → MLOBar (if assigned) → ComplianceFooter

- [ ] 3.4 Create `src/components/ailana-ui/conversation/ConversationScreen.tsx`
  - Orchestrates: MLO state, timer, mobile detection
  - Layout: TopBar → VideoArea → ControlsArea

- [ ] 3.5 Create route `src/app/ailana/conversation/page.tsx`
  - Renders `<ConversationScreen />`
  - Full-screen dark background, no site navbar

- [ ] 3.6 Test: In-Conversation Screen matches mockup on desktop and mobile
  - Desktop: avatar video full-width, PIP lower-right, MLO bar visible (with mock data)
  - Mobile (375px): icon-only channel pills, MLO + footer merged to single line

---

## Phase 4 — LiveKit & Avatar Hooks
**Goal:** Wire up real LiveKit connection and avatar state. The screens become live.

### Tasks
- [ ] 4.1 Create `src/hooks/ailana/useAvatarSession.ts`
  - Creates LiveKit `Room` with `adaptiveStream` and `dynacast`
  - Subscribes to `RoomEvent.TrackSubscribed` → video to avatarVideoRef, audio to avatarAudioRef
  - Listens for `RoomEvent.DataReceived` for LemonSlice avatar state messages
  - Provides `connect()`, `disconnect()`, `toggleMute()`, `toggleVideo()`, elapsed time
  - States: `idle | connecting | connected | error`

- [ ] 4.2 Create `src/hooks/ailana/useConsent.ts`
  - `grantConsent()` → logs `{ type: 'consent_granted', sessionId, timestamp }` to console (TODO: wire to audit API)
  - `revokeConsent()` → logs `{ type: 'consent_revoked', ... }`
  - Returns `{ consented, grantConsent, revokeConsent }`

- [ ] 4.3 Create `src/hooks/ailana/useChannel.ts`
  - Tracks active channel: `'avatar' | 'voice' | 'text' | 'loan_officer'`
  - `setChannel()` with callback for each transition
  - Avatar → no change (default); Voice → stub; Text → stub; Loan Officer → stub

- [ ] 4.4 Create `src/hooks/ailana/useCaptions.ts`
  - `ccEnabled` toggle state
  - `captionText` buffer (empty stub — will be wired to LiveKit data channel later)

- [ ] 4.5 Create `src/app/api/ailana/token/route.ts`
  - Uses existing `livekit-server-sdk` (already in package.json)
  - Reads `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL` from env
  - Generates participant token for LemonSlice avatar session
  - Reuses pattern from existing `src/app/api/get-token/route.ts`

- [ ] 4.6 Wire `useAvatarSession` into `WelcomeScreen`
  - On page load: `connect()` → avatar video appears, greeting plays
  - After greeting completes (~3s): consent bar slides in
  - After consent: `grantConsent()`, mic activates

- [ ] 4.7 Wire `useAvatarSession` into `ConversationScreen`
  - Avatar video plays in VideoArea
  - Self-view PIP uses local camera track
  - Timer ticks from connection time
  - Mute/Video controls call `toggleMute()` / `toggleVideo()`
  - End button calls `disconnect()` → navigates back to `/ailana`

---

## Phase 5 — Carry Over Existing Functionality
**Goal:** Bring affordability panel, OTP, transcript, MLO detection, calendar, and other existing FloatingCTA features into the new screens.

### Tasks
- [ ] 5.1 Wire `AffordabilityPanelNew` into ConversationScreen (shows when stage transitions to affordability)
- [ ] 5.2 Wire `OtpVerificationModal` into ConversationScreen
- [ ] 5.3 Wire `ContactConfirmCard` into ConversationScreen
- [ ] 5.4 Wire `MloDetector` → when MLO assigned, `MLOBar` appears with their data
- [ ] 5.5 Wire `GoogleCalendarScheduler` into ConversationScreen
- [ ] 5.6 Wire `StageListener` to track stage transitions
- [ ] 5.7 Wire `NetworkQualityBanner` and `NetworkStrengthBars`
- [ ] 5.8 Wire `SessionRecoveryBanner` for reconnection
- [ ] 5.9 Wire `TranscriptOverlay` / `InRoomChatPanel` for CC captions
- [ ] 5.10 Loan Officer channel button → triggers existing `LoanOfficerQueueUI` / warm transfer flow
- [ ] 5.11 Text channel button → shows `InRoomChatPanel`

---

## Phase 6 — Entry Point & Link From Main Site
**Goal:** Connect the new screens to the existing marketing site.

### Tasks
- [ ] 6.1 Update existing floating CTA button (or hero CTA) to link/navigate to `/ailana` instead of opening inline widget
  - Keep the existing floating CTA as-is on other pages for rollback safety
  - Only change the entry point, not the existing component

- [ ] 6.2 Add `/ailana` link to the hero "Talk to Ailana" or "Get Started" CTA on the homepage

- [ ] 6.3 Ensure the existing FloatingCTA still works on all pages (no breaking changes)

---

## Phase 7 — Compliance Review & QA
**Goal:** Verify all regulatory requirements are met before shipping.

### Tasks
- [ ] 7.1 Compliance checklist — verify on EVERY screen:
  - [ ] Equal Housing Lender icon + text in footer
  - [ ] "AI-assisted process" text in footer
  - [ ] Institutional NMLS number visible
  - [ ] Individual MLO NMLS visible only after assignment
  - [ ] "Ailana AI" label visible during avatar interaction
  - [ ] Consent bar fires before mic activates
  - [ ] Ailana never claims to be a licensed loan officer

- [ ] 7.2 Replace placeholder NMLS `#12345` with actual company NMLS in `src/lib/ailana-compliance.ts`

- [ ] 7.3 Replace `/privacy` link with actual privacy policy URL

- [ ] 7.4 Cross-browser test: Chrome, Safari, Firefox, Chrome Mobile

- [ ] 7.5 Responsive test: 375px (mobile), 768px (tablet), 1280px (desktop)

- [ ] 7.6 Accessibility: keyboard navigation, focus states, aria labels on icon buttons

---

## Phase 8 — P1 Improvements (after first live test)
**Goal:** Polish items for after Phase 7 passes.

### Tasks
- [ ] 8.1 End session flow — End button → clean disconnect → route to thank-you or back to welcome
- [ ] 8.2 Error / reconnection states — surface error overlay, auto-reconnect
- [ ] 8.3 Loading / connecting state — spinner/skeleton in avatar frame while connecting
- [ ] 8.4 Caption source — wire to STT/data channel for real-time transcription
- [ ] 8.5 Share / More buttons — decide on functionality

---

## Dependency Order

```
Phase 1 (tokens + shared components)
  ↓
Phase 2 (Welcome Screen — static)   Phase 3 (Conversation Screen — static)
  ↓                                       ↓
Phase 4 (LiveKit hooks — wires both screens)
  ↓
Phase 5 (Carry over existing features)
  ↓
Phase 6 (Entry point from main site)
  ↓
Phase 7 (Compliance + QA)
  ↓
Phase 8 (P1 polish)
```

Phases 2 and 3 can be done in parallel. Phase 4 requires both Phase 2 and 3 to be complete.

---

## Key Technical Notes

### Stack differences — David's spec vs existing codebase
| David's spec | Existing codebase | Decision |
|---|---|---|
| Next.js 14 | Next.js 16.2 + React 19 | Use existing (Next.js 16) |
| CSS Modules | Tailwind CSS | Use Tailwind — rewrite spec's CSS as Tailwind utilities |
| livekit-client ^2.6.0 | livekit-client ^2.22.3 | Use existing (newer) |
| @livekit/components-react ^2.6.0 | ^2.9.26 | Use existing |

### New files to create
All new files go under `src/components/ailana-ui/` and `src/hooks/ailana/` to namespace them and avoid any risk of colliding with existing components.

### Existing FloatingCTA — do not modify
The existing `src/components/floating-cta/` files are **not touched** during phases 1–4. In Phase 5 we import their components into the new screens. In Phase 6 we only update the entry point href. The FloatingCTA itself stays intact as a fallback.

---

## Progress Tracking

| Phase | Status | Notes |
|-------|--------|-------|
| Phase 1 — Foundation | ⬜ Not started | |
| Phase 2 — Welcome Screen | ⬜ Not started | |
| Phase 3 — Conversation Screen | ⬜ Not started | |
| Phase 4 — LiveKit Hooks | ⬜ Not started | |
| Phase 5 — Carry Over Features | ⬜ Not started | |
| Phase 6 — Entry Point | ⬜ Not started | |
| Phase 7 — Compliance + QA | ⬜ Not started | |
| Phase 8 — P1 Polish | ⬜ Not started | |
