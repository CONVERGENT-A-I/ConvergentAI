# Ailana Avatar UI — Visual Mockups

**ConvergentAI · Ailana Platform**
**Draft — November 2026**

---

## 1. Welcome Screen

The avatar-first welcome experience. Ailana appears live on page load with a short greeting. The consent bar requests recording permission before activating the microphone. The "Switch to:" channel bar provides visible, non-blocking access to Voice, Text, and Loan Officer channels. Compliance footer shows Equal Housing Lender, AI disclosure, and institutional NMLS.

**Layout (top to bottom):**
- Top bar — "AILANA" brand text, left-aligned
- Avatar frame — 16:9 dark container, LIVE badge upper-left, CC toggle upper-right, placeholder silhouette, captions at bottom (hidden by default)
- Consent bar — "This conversation is recorded for quality and compliance." + "Got it" button; slides in after greeting
- Listening bar — microphone icon + waveform; inactive (greyed) before consent, active (blue glow) after
- Channel switcher — "SWITCH TO:" + four pills: **Avatar** (blue, active), Voice, Text, **Loan Officer** (green outline)
- Compliance footer — Equal Housing Lender icon · AI-assisted process · NMLS #[institutional] · Privacy policy · "Ailana is an AI assistant, not a licensed loan officer"

![Welcome Screen Mockup](ailana-avatar-mockup.png)

---

## 2. In-Conversation Screen

Active conversation view with ConvergentAI brand header, REC indicator, elapsed timer, call controls (Mute, Video, End, Share, More), and consistent "Switch to:" channel bar. The MLO attribution bar appears once a supervising loan officer is assigned, showing name, NMLS number, title, and contact. Compliance footer consolidates Equal Housing Lender, AI disclosure, and institutional NMLS.

**Layout (top to bottom):**
- Top bar — ConvergentAI logo + name left, × close button right
- Video area (full-width):
  - REC indicator (red dot + "REC") + elapsed timer — upper-left
  - CC toggle — upper-right
  - Avatar video fills area
  - "Ailana AI" label with green dot — lower-left
  - Self-view PIP (small rounded box) — lower-right
  - Captions at bottom when CC active
- Call controls — Mute · Video · **End** (red circle) · Share · More
- Channel switcher — same "SWITCH TO:" four-pill pattern
- MLO bar — hidden until assigned; green left-border, initials badge, "Your loan officer: [Name], NMLS #[number]", title, phone link
- Compliance footer — single line: Equal Housing Lender · AI-assisted process · NMLS #[institutional] · Privacy policy

![In-Conversation Screen Mockup](ailana-in-conversation.png)

---

## 3. Responsive Comparison — Mobile vs Desktop

Side-by-side comparison of mobile (375px) and desktop (680px) layouts. Mobile adaptations include: icon-only channel switcher pills, merged MLO and compliance into a single text line, and compact call controls. Desktop retains full labels, separate MLO bar, and expanded compliance footer.

**Mobile (≤480px) differences:**
- Channel switcher pills → icon only, no text labels (except active pill which keeps its label)
- MLO bar + compliance footer → merged into a single compact text line
- Call controls → remain full-width, icons slightly smaller
- Self-view PIP → scales down

![Responsive Comparison — Mobile vs Desktop](ailana-responsive-comparison.png)

---

## 4. Associated Files

| File | Description |
|------|-------------|
| `ailana-avatar-mockup.html` | Welcome screen interactive mockup (consent flow, CC toggle) |
| `ailana-in-conversation.html` | In-conversation screen with MLO bar and call controls |
| `ailana-responsive-comparison.html` | Mobile vs desktop responsive comparison |
| `AILANA-AVATAR-UI.md` | Full functional specification and implementation rules |
