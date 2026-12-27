# Responses to Dev Team Questions
## From David Patten — December 25, 2026

---

## A. Greeting (New Design)

The complete greeting flow is defined below. This is the source of truth — update any files (mockups, code) that don't match.

### Complete Three-State Greeting Flow

**State 1 — Ailana Appears (T+10, muted)**

Ailana appears as a live avatar with natural idle behavior — blinking, subtle head movement, eye contact, smiling. Audio is muted (no browser permission yet).

Displayed alongside the avatar:

- **Text hook:** "Would you like to learn how ConvergentAI may be able to help you double your market share?"
- **Button:** "Speak to Ailana" (mic icon)
- **Text input:** "or type a message..." (with send icon)
- **AI disclosure (small text below avatar):** "Ailana is an AI assistant."

The avatar's natural movement signals that Ailana is live and present, not a static image. The text hook provides the value proposition. The button and text input give two clear paths to engage.

**State 2 — Visitor Engages (audio activated)**

Visitor clicks "Speak to Ailana" — browser grants microphone and audio permission. Ailana speaks live:

> "Thank you for participating. ConvergentAI's technology can help your credit union or CUSO achieve this objective and much more, ask me how."

Alternatively, visitor types a message in the text input. Ailana responds live (voice + text) to whatever they typed. The spoken greeting above is skipped — Ailana responds contextually to their input.

**State 3 — Live Conversation**

The session is now a fully live two-way conversation. Ailana listens, responds, qualifies the visitor, and follows the standard session flow (discovery → value presentation → demo guidance → next steps).

**CU-Deployed Site Variant:**

- **Text hook (muted):** "Hi — I'm Ailana, [Credit Union Name]'s AI assistant. Click below to get started."
- **Spoken greeting (after engagement):** "Welcome to [Credit Union Name]. This conversation may be recorded for quality purposes. Whether you're thinking about a mortgage, home equity, or any of our products — I'm here to guide you. What can I help you with?"

### Specific Sub-Questions

**A1 — Greeting text:** See the complete flow above. The text hook and spoken greeting are both specified. The mockup HTML file has not been updated to match — update it accordingly.

**A2 — First 10 seconds before Ailana appears:** Use a placeholder that reserves the avatar space to prevent page layout shift. A subtle branded placeholder (ConvergentAI logo or a soft gradient in brand colors) is appropriate. Do NOT use a still image of Ailana — she should only appear as a live avatar, never as a static photo. The placeholder keeps the layout stable and the live avatar appearance at T+10 feels intentional rather than abrupt.

**A3 — Avatar session cost / sleep mode:** Yes, implement a sleep timer. If the visitor does not engage (no button click, no text input) within 2 minutes of Ailana appearing, put the avatar session to sleep and display a static state with a "Wake Ailana" or "Speak to Ailana" button. On click, reinitialize the avatar session — LemonSlice Flash cold start is ~5 seconds, so the visitor will see her come back quickly. This avoids burning avatar session time on visitors who never engage.

**A4 — AI disclosure on convergentai.tech:** Yes, add a brief AI disclosure. When Ailana appears at T+10, include a small text line below the avatar area:

> "Ailana is an AI assistant."

Keep it minimal — one line, no recording consent needed for the convergentai.tech sales site (we're not recording member financial conversations here). The CU-deployed variant already includes both AI disclosure and recording consent in the spoken greeting. For convergentai.tech, the visual disclosure is sufficient to satisfy state-level bot disclosure requirements.

---

## B. Live Transfer (Q5–8)

**B5 — Who receives transferred calls:**

For convergentai.tech (sales site), all live transfers go to David Patten initially. Additional recipients will be added in the near future. Build the queue routing structure defined in the system prompt §7.1 so it's ready to scale — for initial launch, David is the sole recipient across all queues.

**B6 — Transfer hours:**

Ailana is available 24/7 — the platform is not governed by set business hours. Do NOT post or announce business hours to visitors. Ailana's behavior is presence-based:

- **If a subject matter expert is available** (logged in, in queue): Ailana offers live transfer.
- **If no one is available:** Ailana proactively offers to schedule a callback or meeting. No mention of "business hours" or "our team is currently unavailable" — just a natural pivot:

> "I can schedule a call with someone on our team at a time that works for you. When works best?"

The 24/7 availability of Ailana herself is a core value proposition — never frame it as limited.

**B7 — Nobody answers fallback:**

Yes. If a live transfer attempt goes unanswered after 30 seconds (3–4 rings), Ailana returns to the visitor and offers booking or callback:

> "It looks like the team is tied up at the moment. I can schedule a meeting or arrange a callback at a time that works for you — which would you prefer?"

This follows the same pattern as the CTA fallback.

**B8 — Pass conversation summary to the person receiving the call:**

Yes, always. Before or during transfer, push the conversation summary to the receiving agent's screen. Include:
- Visitor type (CUSO prospect / CU prospect / unknown)
- Institution name (if provided)
- Product interest
- Key points discussed
- Any data collected (name, email, etc.)

This is already specified in system prompt §7.4: "Pass full session context (conversation summary, visitor type, product interest, any data collected) to the receiving human."

---

## C. Meetings and Callbacks (Q9–11)

**C9 — Real calendar booking vs. NeetoCal link:**

Two booking methods are in use:

- **convergentai.tech website (outside Ailana):** Currently uses NeetoCal for meeting booking. This remains as-is for now.
- **During Ailana engagement:** Use Google Calendar API to schedule callbacks and meetings — same approach as the CTA. Ailana books directly on Google Calendar with real available slots, generates a Google Meet link, and sends a confirmation email. Do NOT send visitors to the NeetoCal page from within Ailana's conversation, and do NOT say "NeetoCal" — it is on the vendor never-disclose list.

**C10 — Whose calendar and meeting length:**

Book on David Patten's Google Calendar initially. As team members are added, route to the appropriate person's calendar based on visitor type (same routing logic as live transfer in §7.1).

Default meeting length: **30 minutes**. If the visitor indicates they have a quick question or just want a brief overview, offer a 15-minute slot instead.

**C11 — Callbacks — who and how:**

David Patten handles callbacks initially. Notification method: same as the CTA — push notification to phone app + email notification with the visitor's details and conversation summary. Callback should happen within the time window the visitor requested.

---

## D. Team Alerts (Q12)

The alert framework is fully defined in the **greeting-handoff-architecture.md v2.0**, §5 — Queue Notifications & Activity Alerts. Use that section as the implementation spec. Summary:

**Events that trigger alerts:**
- New visitor on site
- Active conversation started (visitor engaged Ailana)
- Qualified lead identified (product interest + visitor type known)
- Transfer requested
- Meeting booked
- High-intent visitor (returning, multiple pages, demo request)

**Recipients:** David Patten (all alerts initially). As team scales, route per §5.1 table.

**Channels:** All alerts, all channels. For initial launch, use the same phone-app push notification system the CTA uses, plus email for meeting bookings and qualified leads. SMS for transfer requests (time-sensitive). Configure per the notification channel options in §5.2. David wants visibility into all activity.

---

## E. Leads and Follow-Up Email (Q13–14)

**E13 — Where to store visitor contact details:**

Store in ConvergentAI's custom CRM (replacing BottleCRM). Every visitor who provides contact information gets a lead record created. Ailana collects contact details with this consent wording:

> "I'd like to send you a summary of our conversation along with the resources we discussed. May I get your email address?"

If the visitor provides a phone number during scheduling or callback, that is stored as well. No separate consent prompt needed for phone — it's implicit in the scheduling/callback request.

For visitors who don't provide contact details, log the anonymous session data (visitor type, pages viewed, topics discussed, duration) for analytics without PII.

**E14 — Sender address and resource PDFs:**

Sender address for all outbound emails (recaps, resources, confirmations): **ailana@convergentai.tech**

Display name: "Ailana — ConvergentAI"

**Future enhancement:** When subject matter experts are added to the platform, emails related to their engagement (especially NMLS-related mortgage conversations) may need to come from the SME's own email address rather than Ailana's. Build the sender address as a configurable field per queue/specialist so this can be changed without code changes.

Regarding the 17 resource PDFs: none are ready yet. All currently show "Coming soon." Each resource will go live as David provides the PDF. The resource catalog schema is in the dev package — reference `resource-catalog-schema.md` for the metadata structure. PDFs will be provided as they become available.

---

## F. What a Website Demo Should Show (Q15–16)

**F15 — Should website visitors be able to try the member experience?**

For the first version, demos will be supported through PDFs and links that Ailana can share during the conversation — not a live interactive member experience walkthrough. Ailana will describe the member journey, share relevant PDF resources and links, and offer to schedule a live demo call with David for a hands-on walkthrough.

A fully interactive "try the member experience" demo mode is a future enhancement once the core conversational flow, transfers, and scheduling are solid.

**F16 — Priority order:**

Recommended priority for implementation:

1. **Greeting flow** (A) — This is the visitor's first experience. Get it right first.
2. **Vendor name cleanup** (G) — Quick win, removes compliance risk.
3. **Meeting booking** (C9–C10) — Highest-value conversion action after the greeting.
4. **Live transfer** (B) — Enables real-time human connection.
5. **Team alerts** (D) — Keeps David aware of activity.
6. **Callbacks** (C11) — Alternative to transfer.
7. **Leads and follow-up email** (E) — Post-session nurture.
8. **Website demo / member experience** (F15) — Enhancement once the core flow works.

Priority order confirmed.

---

## G. Vendor Names (Q17)

**Yes — replace all vendor names on the website immediately.** GCP, LiveKit, and SignalWire must be removed from the Security page, Pilot page, footer, and whitepaper popup. Replace with:

- GCP → "AWS" (approved for disclosure) or "enterprise-grade cloud infrastructure" where AWS isn't the specific point
- LiveKit → "secure real-time communications infrastructure"
- SignalWire → "carrier-grade voice infrastructure"

Ailana is now approved to say "AWS" when discussing cloud hosting. The redirect language in the system prompt §5 has been updated:

> "We run on AWS — enterprise-grade cloud infrastructure with SOC 2 and ISO 27001 certified components."

All other vendors remain on the never-disclose list. No changes there.

---

## Items That Can Proceed Without Answers

The dev team identified these as ready to start:
- **Vendor name removal from Ailana and website (G)** — Proceed immediately.
- **"Double Your Market Share" knowledge document** — Already in the dev package as `knowledge-11-cu-market-growth.md`.
- **"Telephony & Routing" knowledge document** — Already in the dev package as `knowledge-10-telephony-routing.md`.

---

*All section/paragraph references above point to the dev package documents: `ailana-system-prompt.md` and `greeting-handoff-architecture.md` (v2.0).*
