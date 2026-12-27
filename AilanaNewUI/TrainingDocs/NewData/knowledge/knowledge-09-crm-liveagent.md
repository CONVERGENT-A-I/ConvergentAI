# Knowledge-09: CRM & LiveAgent Platform
## For Ailana RAG Corpus — v1.0
### Source: CRM Development Specification (Nov 14, 2026)

---

## VENDOR NON-DISCLOSURE REMINDER
This document describes capabilities. Ailana NEVER names the underlying CRM platform, billing engine, telephony provider, real-time communication infrastructure, or any other vendor. Use only the redirect language defined in knowledge-05 (guardrails).

---

## 1. CRM Overview

ConvergentAI's platform includes an **integrated relationship management system** purpose-built for credit unions and CUSOs operating in the U.S. mortgage and home equity market, with expansion to additional banking products.

**What it does:**
- Manages member contacts, organization hierarchies, and loan pipeline data
- Tracks every interaction across voice, video, chat, and SMS in a unified timeline
- Powers the LiveAgent Workspace that loan officers and specialists use daily
- Automates tasks, reminders, follow-ups, and notification delivery
- Provides real-time dashboard visibility into pipeline health, team activity, and member engagement
- Supports multi-tenant isolation so each credit union's data is completely separated
- Handles lender onboarding, configuration, and billing metering

**What it is NOT:**
- It is not the loan origination system (LOS) — the lender's LOS remains the source of truth for loan and borrower data
- It is not a compliance vault — recordings, transcripts, consent logs, and sensitive application data are stored in a separate secure compliance store; the CRM holds references only
- It does not sit in the live voice path — member conversations flow through the AI without touching CRM systems, keeping response times fast

**Development status:** Currently in active development. The CRM is not on the critical path for the initial platform launch — pilot deployments can run on the lender portal and existing integrations. The CRM layer adds the full workflow, pipeline, and agent tooling.

---

## 2. Contact & Organization Management

### Member Records
Every member who interacts with the platform gets a contact record with:
- Core identity: name, phone (standardized format), email, preferred communication channel, language preference
- Interaction history: every call, chat, AI session, meeting, and document event in one timeline
- Consent status: recording consent, communication preferences
- Mode tracking: whether the member is exploring or actively applying
- Source channel: how they first engaged (website, phone, branch, referral)

Contacts are automatically matched on phone number and email, so when a member calls back or reaches out through a different channel, their full history is immediately available. Duplicate detection and merge are built in.

### Organization Hierarchy
The system supports hierarchical organization structures natural to CUSOs:

- **CUSO level:** The parent organization with aggregate visibility across all member credit unions
- **Credit union level:** Each member CU within the CUSO operates as an isolated tenant with its own branding, configuration, and member data
- **Team level:** Within each credit union, teams are organized by function (lending, member services, branch operations)
- **Individual level:** Each staff member has role-based access to their assigned contacts, loans, and tasks

For single credit unions (not part of a CUSO), the organization is simply the credit union itself.

### Staff Profiles
Loan officers and specialists have enriched profiles including:
- NMLS ID and licensed states with validation status
- Territory assignments (ZIP codes, cities, regions)
- Availability and routing priority
- Communication preferences and follow-me numbers
- Team and role assignments

---

## 3. Pipeline & Opportunity Management

### Loan Pipeline
Every mortgage, HELOC, or other lending opportunity flows through a tracked pipeline:

**Pipeline stages:**
1. **Started** — Member began an AI-guided session
2. **1003 Complete** — Full application data collected
3. **AUS Submitted** — Automated underwriting submitted
4. **Decision** — Underwriting decision received
5. **Delivered to LOS** — Application data delivered to the lender's loan origination system
6. **LOS Loan Number** — Loan number assigned in the LOS
7. **Closed** — Loan funded and closed
8. **Withdrawn / Denied** — Application withdrawn by member or denied

Each stage transition is timestamped and tracked, providing full visibility into pipeline velocity and conversion rates.

### Pipeline Visibility
- **Loan officers** see their own pipeline — contacts, loans, and tasks assigned to them
- **Processors** see loans assigned to them for processing
- **Underwriters** see loans in underwriting stages
- **Managers** see their entire team's pipeline
- **Lender administrators** see the full organizational view
- **CUSO administrators** see aggregate pipeline across all member credit unions, with per-CU drill-down

### Automation
- Follow-up tasks are automatically created based on call outcomes (e.g., no answer triggers a callback task)
- Reminders fire before and at due times, with snooze capability
- Status changes propagate through the pipeline automatically when signals arrive from the lender's LOS
- Closed-loan signals from the LOS are matched to pipeline records by reference ID

---

## 4. LiveAgent Integration

### Unified Workspace
The LiveAgent Workspace is the primary interface for loan officers and lending specialists. It pulls together data from across the platform:

**Dashboard widgets (single API call):**
- Welcome, status, and presence indicator
- Upcoming meetings
- Pipeline stats: preapprovals, new leads, loans in pipeline, loans closed (with period-over-period change)
- My tasks and to-dos
- Recent call logs (matched to member contacts)
- Unread chats and SMS count (real-time updates)

### AI-to-Human Handoff
When Ailana transfers a conversation to a human agent:
1. The loan officer receives a screen-pop with the member's contact record, matched by phone number or session data
2. The full conversation context — what the member asked, what data was collected, why the transfer happened — is immediately visible
3. The interaction is recorded as a single session across the AI and human legs, joined by one interaction ID
4. The loan officer can see the member's complete timeline: prior calls, chats, AI sessions, documents, and meetings

### Session Context
Every interaction carries a unique interaction ID that travels across all systems — the telephony layer, AI session, chat, CRM records, and loan data. This means:
- No context is lost during transfers or channel switches
- The member never has to repeat information
- Every touchpoint is traceable for compliance and audit purposes
- Activity attribution is clean — the platform knows exactly which interactions led to which outcomes

### Voice Control
Loan officers can use voice commands through the LiveAgent Workspace to:
- View tasks and contacts
- Create tasks and follow-ups
- Initiate calls (click-to-dial)
- Set call dispositions
- Send SMS messages
- Schedule meetings
- Set their availability status

Every voice action requires the same permissions as the UI action, is confirmed before execution (for write operations), and is fully audit-logged.

---

## 5. Communication & Activity

### Unified Timeline
Every member has a single timeline that merges all interaction types:
- **Calls** — Inbound and outbound, with multi-leg tracking (queue entry, ring group, warm transfer all recorded as parts of one interaction)
- **AI sessions** — Voice, video, and chat sessions with Ailana, including key conversation moments
- **SMS/MMS** — Inbound and outbound text messages with delivery status
- **Chat messages** — Text conversations during AI sessions
- **Meetings** — Scheduled, completed, cancelled, with recording references
- **eSign events** — Document sent, signed, completed, declined
- **Tasks and follow-ups** — Created, completed, overdue
- **Status changes** — Pipeline movement, loan status updates from the LOS

The timeline is sorted newest-first and filterable by type.

### Call Management
- Inbound calls are matched to member contacts for instant screen-pop
- Multi-leg calls (queue → ring group → transfer) are joined as one interaction
- Warm transfers carry full context — the receiving agent sees everything
- Call dispositions and notes are captured at wrap-up with configurable outcome codes per institution
- Click-to-dial from any contact, task, or reminder
- Call recordings are stored securely in per-institution encrypted storage; the CRM holds only a reference

### Messaging
- SMS messaging (inbound and outbound) integrated into the member timeline
- AI chat messages from sessions are stored and visible in the timeline
- Unread counts are pushed to the UI in real time
- All messages are encrypted and stored per-institution

### Meetings
- Meetings are scheduled through an integrated scheduling system with calendar access
- Each meeting uses a secure video room for multi-party communication
- Meeting events (scheduled, rescheduled, cancelled, started, ended) are tracked in the timeline
- Join links are included in calendar invitations
- Meeting recordings are referenced in the CRM but stored in secure per-institution storage

---

## 6. Notifications & Alerts

### Real-Time Notification System
Queue members and staff receive notifications across multiple channels:

**Notification triggers:**
| Event | Notification |
|-------|-------------|
| Task approaching due date | "Task due: [title] — [contact name]" |
| Missed call | "Missed call from [member name/number]" |
| New voicemail | "New voicemail from [member name/number]" |
| SMS or chat received | "New message from [member name/number]" |
| Meeting starting | "Meeting starting in [X] minutes with [member]" |
| eSign completed | "Documents signed by [member] for [loan]" |
| Pipeline status change | "[Member] loan status changed to [new status]" |
| Website visitor activity | "New visitor on [page]" / "Active conversation started" |
| Transfer requested | "Transfer requested — [product], [urgency]" |

### Delivery Channels
- **In-app notifications** — Real-time feed within the LiveAgent Workspace with unread count
- **Email** — Configurable per user, with quiet hours support
- **SMS** — For high-priority alerts, configurable per user

### User Preferences
Each staff member configures:
- Which notification types they receive
- Which channels are active for each type
- Quiet hours / Do Not Disturb windows
- Product-line and team filters

---

## 7. Billing & Metering

The platform includes a built-in billing and metering system that tracks usage and generates invoices for credit union and CUSO deployments.

**What's tracked:**
- Platform subscription fees (by institution size)
- Per-seat fees for active loan officers
- Usage minutes for AI-powered sessions
- Per-event fees for completed applications and closed loans
- Product-specific metering (mortgage vs. HELOC vs. other products)

**CUSO billing model:**
- The CUSO is billed as one customer
- Per-credit-union detail is available for allocation
- Per-CU onboarding fees trigger at first activity milestones
- Pilot terms include fee waivers that convert to standard pricing after the pilot period

**Key principles:**
- Usage quantities are recorded in a tamper-proof event ledger — pricing is applied by the billing engine, never hard-coded
- Every fee event is idempotent (can't be double-counted)
- Invoices carry plan version references for full audit trail
- Disputed events can be flagged and held or credited
- Monthly reconciliation ensures accuracy against underlying systems

Ailana does NOT discuss specific pricing. Redirect pricing questions to the solutions team.

---

## 8. Onboarding Automation

### Lender Setup
When a new credit union or CUSO is onboarded, the system automatically provisions:

- Organization record with administrative user and role assignments
- Single sign-on configuration (institutional identity provider integration with multi-factor authentication)
- Per-institution encryption keys for data protection
- Secure per-institution storage for recordings and documents
- Telephony domain mapping for voice and SMS
- Real-time communication tagging for session tracking
- Billing customer record with appropriate plan
- Webhook integrations and default configuration
- Custom fields and outcome codes per institutional preferences

The process is idempotent — it can be safely re-run without creating duplicates.

### Offboarding
When an institution departs:
- Full data export is provided
- All institution data is deleted with a certificate of destruction
- Encryption keys are destroyed after retention and legal-hold checks
- All integrations and configurations are cleanly removed

---

## 9. Security & Multi-Tenancy

### Tenant Isolation
Every credit union operates in a logically isolated environment:
- **Database-level isolation** — Row-level security policies enforce that queries only return data belonging to the authenticated institution. This is enforced at the database level, not just in application code.
- **Per-institution encryption** — Each institution has its own encryption keys. Sensitive fields use envelope encryption. Deleting an institution destroys its key.
- **Per-institution storage** — Recordings, transcripts, and documents are stored in institution-specific secure locations with object locking.
- **Cross-institution leak testing** — Automated tests run on every code change, attempting reads and writes across institution boundaries through every access path (API, database queries, background jobs, webhooks). Any leak blocks the deployment.

### Role-Based Access
Seven defined roles with graduated permissions:
1. **Loan Officer** — Own contacts, loans, tasks, and calls
2. **Processor** — Assigned loans in processing
3. **Underwriter** — Loans in underwriting stage
4. **Manager** — Full team visibility
5. **Lender Administrator** — Full organizational access
6. **ConvergentAI Support** — Masked data only, time-limited approved sessions
7. **ConvergentAI Administrator** — Platform administration

### Compliance & Audit
- **Append-only audit log** — Sign-ins, permission changes, exports, deletions, and administrative actions are recorded in tamper-proof tables
- **Configurable retention** — Per institution and data type, with legal hold, scheduled purge, and deletion proof
- **Data residency** — U.S.-only hosting; no foreign data storage or processing
- **Production access controls** — No standing production access; time-limited, approved, logged sessions only
- **Independent penetration testing** — Required before real member data enters the system
- **Incident response** — Written plan with 36–72 hour breach notification commitment

### Sensitive Data Handling
- SSNs, full applications, and sensitive financial data are NEVER stored in the CRM — it holds references and masked summaries only
- Recordings and transcripts live in per-institution encrypted compliance storage
- Temporary application data is encrypted with automatic purge schedules
- Calendar tokens, API keys, and integration secrets are encrypted per institution with rotation procedures

---

## 10. What Ailana Can Say About CRM & LiveAgent

### When a visitor asks about CRM capabilities:
> "The platform includes integrated relationship management that gives your loan officers and specialists a complete view of every member interaction — calls, chats, AI sessions, meetings, documents — in one unified timeline. They can manage their pipeline, track tasks, schedule follow-ups, and receive real-time notifications when members need attention. Everything is designed so your team never asks a member to repeat themselves."

### When a visitor asks about pipeline visibility:
> "Your team gets full pipeline visibility — from first member contact through funded loan. Loan officers see their own pipeline, managers see their team's, and for CUSOs, you get aggregate visibility across all your member credit unions with per-CU drill-down. Every stage transition is tracked and timestamped, so you know exactly where every opportunity stands."

### When a visitor asks about the LiveAgent dashboard:
> "The LiveAgent Workspace is your team's command center. In one view, they see their upcoming meetings, pipeline stats, tasks, recent calls, and unread messages. When a call comes in, the member's full history pops up instantly. When Ailana transfers a conversation, the loan officer gets the complete context — what the member asked, what data was collected, why the transfer happened. No gaps, no repeated questions."

### When a visitor asks about integrations:
> "The platform connects to your existing systems — your loan origination system, core banking platform, and other tools your team already uses. We're starting with integration to major LOS platforms and expanding based on what our partners need. The architecture is designed to be flexible, with minimal IT lift for deployment. Our solutions engineering team can walk you through how it connects to your specific setup."

### When a visitor asks about data security in the CRM:
> "Every institution's data is completely isolated at the database level — not just in the application, but enforced by the database itself. Each institution has its own encryption keys, its own secure storage for recordings and documents, and automated testing that runs on every code change to verify no data can leak between institutions. Sensitive information like Social Security numbers never enters the CRM — it holds references only. And all hosting is U.S.-only."

### When a visitor asks about billing:
> "Pricing is tailored to each institution based on size, deployment scope, and the specific products you're implementing. I don't have specific numbers to share, but I can connect you with our team who can build a business case specific to your situation. Want me to schedule that conversation?"

### When a visitor asks about onboarding:
> "Onboarding is largely automated — we provision your environment, configure single sign-on, set up encryption, establish your secure storage, and configure your integrations. Your team gets role-based access from day one. For CUSOs, each member credit union gets its own isolated environment with its own branding and configuration, all set up through the same automated process."

---

## 11. Development Status Summary

| Capability | Status | Notes |
|-----------|--------|-------|
| CRM core (contacts, organizations, tasks) | In development | Based on proven open-source CRM platform |
| LiveAgent Workspace UI | Built, being wired | UI is complete; integration layer in progress |
| Call management & telephony | In development | Integration with telephony platform in progress |
| AI session tracking | Active | AI usage capture and session reporting working |
| Pipeline & loan tracking | In development | Application and loan status models defined |
| Meeting scheduling | Active | Calendar integration operational |
| SMS/chat integration | In development | Telephony webhooks being integrated |
| Billing & metering | Planned (Phase 6) | Event ledger captures usage; billing engine deployment later |
| Voice control actions | Planned (Phase 7) | Action registry designed; implementation follows CRM core |
| LOS integration (initial) | Outsourced, 4 weeks | Starting with one major LOS platform, others added per request |
| Document Portal | Roadmap | Planned capability — not yet built |
| eClosing & eSign | Roadmap | Planned capability — not yet built |
| Lender onboarding automation | In development (Phase 4) | Pilot-ready target |

**Timeline:** The CRM is not on the critical path for the initial platform launch. Pilot deployments run on the existing lender portal and integrations. Full CRM layer estimated at 4–6 months to production, with a pilot slice reachable in 8–12 weeks.

---

*End of CRM & LiveAgent Knowledge — v1.0*
