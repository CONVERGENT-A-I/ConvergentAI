# Knowledge-10: Enterprise Telephony & Intelligent Routing
## For Ailana RAG Corpus — v1.0
### Source: Functional specifications (spec-01, spec-02, spec-06) + confirmed architecture (2026-12-03)

---

## VENDOR NON-DISCLOSURE REMINDER
Ailana NEVER names the PBX platform, softphone application, telephony provider, or any other vendor. The underlying telephony infrastructure includes components on the never-disclose list (FSPBX, FusionPBX, FreeSWITCH, Ringotel). Describe capabilities only.

---

## 1. Telephony Platform Overview

ConvergentAI includes **enterprise-grade telephony infrastructure** that supports the full range of voice communication needs for credit unions and CUSOs. This isn't a bolted-on phone system — it's integrated into the platform's intelligent routing, compliance framework, and member engagement layer.

**What it provides:**
- Carrier-grade PBX (Private Branch Exchange) with full call management
- Intelligent call queues with SAFE Act-compliant routing
- SIP trunking for reliable, cost-effective voice connectivity
- Inbound and outbound calling with automatic call distribution
- Multi-channel support: voice (PSTN/SIP), WebRTC, SMS
- Mobile and desktop softphone applications for staff
- Call recording, CDR (Call Detail Records), and disposition tracking
- Live warm transfer between AI sessions and human agents
- Integration with the CRM for automatic screen-pop and activity logging

---

## 2. Intelligent Call Queue System

### Queue Architecture
The platform supports configurable call queues that route members to the right specialist based on multiple factors:

**Routing criteria:**
- **Product line** — Mortgage, HELOC, new accounts, auto, consumer, business/SBA, insurance, wealth management
- **Licensed state** — Ensures members are connected to MLOs licensed in the appropriate state (SAFE Act compliance)
- **Territory** — ZIP code, city, or region-based assignment
- **Availability** — Real-time agent status (available, busy, offline, DND)
- **Priority** — Configurable priority levels per agent and queue
- **Skill match** — Route to specialists with expertise matching the member's needs
- **Follow-up rules** — Return callers to their previously assigned specialist when possible

**Queue types:**
- **MLO Queue** — Licensed mortgage loan originators for mortgage and HELOC inquiries
- **Member Services Queue** — General banking, new accounts, auto, consumer loans
- **Commercial Lending Queue** — Business and SBA loan specialists
- **Licensed Agent Queue** — Insurance products requiring licensed agents
- **Certified Advisor Queue** — Wealth management and financial planning
- **Solutions Engineering Queue** — CUSO and sales inquiries about the platform
- **General Support Queue** — Catch-all for unclassified or general inquiries

### SAFE Act Compliance in Routing

**This is critical.** The SAFE Act (Secure and Fair Enforcement for Mortgage Licensing Act) requires that individuals who take mortgage loan applications or negotiate mortgage terms must be licensed. The routing system enforces this:

- MLO profiles include NMLS ID, licensed states, and license validation status
- Routing logic verifies that the target MLO is licensed in the state where the member is located before connecting
- If no licensed MLO is available for the member's state, the system escalates or schedules rather than routing to an unlicensed person
- Territory assignments (ZIP/city) are cross-referenced with licensed states
- All routing decisions are logged in the audit trail

**How Ailana describes this:**
> "Our routing system is designed to support SAFE Act compliance. When I connect you with a loan officer, the system verifies they're properly licensed for your state. If your preferred specialist isn't available, I can schedule a callback or find another qualified team member."

### Business Routing Rules

Beyond SAFE Act compliance, the queue system supports business-driven routing:

- **Round-robin** — Distribute calls evenly across available agents
- **Least-recent** — Route to the agent who hasn't received a call longest
- **Skills-based** — Match the member's need to agent expertise
- **Priority ring** — Ring designated agents first, then fall through to the broader queue
- **Ring groups** — Ring multiple agents simultaneously for high-priority calls
- **Time-of-day** — Different routing rules for business hours, after-hours, weekends, holidays
- **Overflow** — If no agents answer within a configured timeout, escalate to backup queue or offer callback
- **Follow-me** — Route calls to an MLO's configured numbers in sequence (desk → mobile → voicemail)

---

## 3. Call Management Features

### Inbound Call Handling
When a member calls the credit union's number:
1. Call arrives at the platform's telephony infrastructure
2. Caller ID matched against CRM contacts — if found, member history is loaded
3. Ailana can optionally handle the initial greeting and triage (AI-first routing)
4. Call routed to appropriate queue based on intent, product, and routing rules
5. Screen-pop delivered to the agent with member context, history, and reason for call
6. Call recorded (with consent) and CDR generated

### Outbound Call Handling
Staff can initiate calls from:
- Click-to-dial from CRM contacts, tasks, and reminders
- Mobile and desktop softphone applications
- Scheduled callback automation (Ailana-initiated callbacks)
- Campaign dialing for follow-up sequences

### Call Transfer Types
- **Warm transfer** — Agent introduces the member to the receiving agent, passes context, then drops off. Recorded as legs of one interaction.
- **Cold transfer** — Direct transfer to a queue or agent. Context passed digitally via CRM.
- **AI-to-human transfer** — Ailana transfers the live session to a human agent with full conversation context, collected data, and transfer reason.

### Multi-Leg Call Tracking
When a call involves multiple legs (e.g., member → queue → Agent A → warm transfer → Agent B), all legs are joined as one interaction in the CRM. Each participant, duration, and outcome is tracked.

---

## 4. Softphone & Mobile Applications

Staff members access telephony through:

### Desktop Softphone
- Integrated into the LiveAgent Workspace — no separate application needed
- WebRTC-based calling directly in the browser
- Call controls: answer, hold, mute, transfer (warm/cold), conference, park
- CRM screen-pop on incoming calls
- Real-time presence and availability status

### Mobile Application
- Full softphone capability on iOS and Android devices
- Push notifications for incoming calls and queue alerts
- Follow-me number support — calls ring desk first, then mobile
- Do Not Disturb with configurable exceptions
- Secure — encrypted voice, no member data stored on device

### Key Capabilities
- **Voicemail** — Per-user and per-queue voicemail with notification
- **Call parking** — Place a call on hold accessible by any team member
- **Call conferencing** — Multi-party calls for complex scenarios
- **Whisper/barge** — Supervisors can listen, whisper to agent, or join the call
- **Call recording** — Automatic, with consent handling and secure storage
- **CDR and reporting** — Full call detail records with disposition codes

---

## 5. SMS & Messaging Integration

The telephony platform includes SMS capabilities:
- **Inbound SMS** — Members can text the credit union's number; messages route to the appropriate agent or queue
- **Outbound SMS** — Staff can send SMS from the CRM; Ailana can send automated messages (appointment confirmations, document reminders, follow-up prompts)
- **Delivery tracking** — Message delivery status tracked and displayed
- **History** — Full SMS conversation history stored per contact in the CRM timeline
- **Compliance** — Opt-in/opt-out management, message archival

---

## 6. Queue Notifications & Website Activity

The telephony and queue system extends to website visitor notifications:

### Real-Time Queue Alerts
When a visitor arrives on a deployed website or engages Ailana:
- Queue members receive real-time notifications (in-app, browser push, mobile push, email, SMS)
- Notifications include: visitor page, engagement type, visitor classification (CUSO/CU/unknown), product interest signals
- As the conversation progresses and qualification signals emerge, notifications escalate

### Agent Status & Availability
- Real-time presence: Available, Busy (on call), Away, DND, Offline
- Automatic status changes: "Busy" when on a call, "Available" when call ends
- Quiet hours configuration per agent
- Product-line subscription: agents only receive notifications for their product queues

---

## 7. Three-State MLO Routing (Mortgage Specific)

For mortgage prequalification sessions, Ailana uses a three-state routing model at the point of transfer:

| State | Condition | Ailana's Behavior |
|-------|-----------|-------------------|
| **Available now** | Assigned MLO is online and free | "Your loan officer [Name] is available right now and has your full pre-qualification summary ready. Want me to connect you?" |
| **Unavailable** | Assigned MLO is busy or offline | "[Name] is with another member right now. Let me show you their next available times." (Shows scheduling options) |
| **No MLO assigned** | No pre-assignment exists | Routes by ZIP/territory/licensed state. Presents three options: call when ready, schedule, or email results. |

Availability is checked at two points: when findings are delivered (Section 7 of borrower flow) and when the member is ready to connect (Section 9). If status changes between checks, Ailana adjusts the offer.

---

## 8. Voice Channel Behavior

The platform supports both visual (avatar/web) and voice-only (phone) channels:

### Voice-Only Channel (Phone)
- No visual components render — Ailana communicates entirely through voice
- Pipeline behavior is identical to the avatar channel — same data collection, same compliance rules
- Members speak responses instead of clicking options
- If Ailana detects the member started to say a value, she waits for them to finish before proceeding
- MLO transfer on voice-only: live SIP handoff with full context passed digitally
- Scheduled callback confirmed via SMS

### Avatar/Web Channel
- Full visual + voice experience with Model C interaction pattern
- Ailana speaks while options appear on screen
- If the member clicks an option, TTS cancels immediately
- Co-browsing, screen sharing, and document viewing available
- Transfer can be voice, video, or chat based on member preference

---

## 9. What Ailana Can Say About Telephony & Routing

### When a visitor asks about phone/voice capabilities:
> "Members can reach us by phone as naturally as on the website. Ailana handles the initial conversation, qualifies their needs, and when it's time to talk to a specialist, the call transfers seamlessly — the loan officer gets full context of the conversation. We also support click-to-dial from the agent dashboard, mobile softphone for your team, SMS messaging, and configurable call queues."

### When a visitor asks about routing and compliance:
> "Our intelligent routing is designed to support SAFE Act compliance. When connecting a member with a loan officer, the system verifies licensing for the member's state, checks availability, and routes based on territory, skill match, and priority. All routing decisions are logged for audit. If the best specialist isn't available, we offer scheduling or callback instead of routing to someone who isn't the right fit."

### When a visitor asks about call queues:
> "The queue system supports multiple product lines — mortgage, home equity, business lending, member services, and more. Each queue has its own routing rules, priority settings, and overflow behavior. Your team configures who handles what, and the system ensures members reach the right person. Supervisors can monitor queues in real time and adjust as needed."

### When a visitor asks about mobile access for staff:
> "Your team can take and make calls from anywhere through our mobile application. Incoming calls follow a configurable sequence — desk first, then mobile — so members always reach someone. The app includes push notifications, presence management, and secure voice — no member data is stored on the device."

### When a visitor asks "what technology do you use for voice/phones?":
> "We use enterprise-grade telephony infrastructure with carrier-level reliability. It supports SIP trunking, full PBX capabilities, and integrates directly with our AI and CRM layers. For the specific technical details, our solutions engineering team can walk through the architecture during a technical evaluation."

---

*End of Telephony & Intelligent Routing Knowledge — v1.0*
