# ConvergentAI (Ailana backend) — R1 Implementation Plan
**Version 3 · Target: January 1, 2027**

This document is self-contained: you can implement this project from it alone. WarpMeUI (the LiveAgent UI) has its own plan. The **API and event contract in §4 is the agreement between the two projects**: it is copied into the WarpMeUI plan, and changes must be made in both.

Contents
1. Scope
2. Ground rules
3. What already exists (reuse)
4. API and event contract (shared with WarpMeUI)
5. Phase 1 — Core code (PostgreSQL only)
6. Phase 2 — External services (FS PBX, Ringotel, NMLS, email)
7. Testing and acceptance
8. Decisions and open items
9. File index

---

## 1. Scope

R1 = the "Yes" rows of spec §3. "Target" rows (meetings; leads/loan tasks/application file) are R2.

| R1 capability | Spec requirements | Phase |
|---|---|---|
| Identity, tenant context, presence service | LA-101, 102, 103, 104, 105, 106 | 1: login, tenant, presence intent · 2: FS PBX write-through + live state |
| Stage 6 queue, transfer card, callback fallback, logging | LA-201 – LA-214 | 1: card, appended statements, logging, callback ownership, customer states · 2: queue settings, ESL events, spoken segments |
| Inbound calls from outside phones, incoming card, screen pop | LA-305, 306, 307, 308 | 2 |
| Mobile options 1 and 2 | LA-310, 311 | 2 |
| Contacts directory as master; FS PBX sync | LA-401 – LA-412 | 1: directory, validation, sync queue · 2: sync worker, import, drift, NMLS |
| Notifications (transfer, booking, pre-qualification) | LA-605, 606 | 1 |

**Not in R1:** softphone controls (LA-301–304, LA-309 removal), meetings (LA-501–523), leads/loan tasks/application file/outcomes (LA-601–604, 701–707), eSign (LA-801–804), co-browse (LA-901–905), guidelines search and staff assistant (LA-1001–1003), Ailana sessions recorded in BottleCRM.

**BottleCRM is not ready.** For R1 the shared PostgreSQL database (this repo's Prisma schema) *is* the contacts directory and the store for notifications and transfer records.

---

## 2. Ground rules

1. **CLAUDE.md conflict (decision D0).** This repo's CLAUDE.md says: finish Section 0 (95% simulation pass rate) before adding features. Get David's written OK to run the integration in parallel. Until then, keep `agent.ts` changes on a branch (`feature/liveagent-r1`).
2. **Feature flag.** Every new agent-side behaviour sits behind `LIVEAGENT_INTEGRATION_ENABLED` (default `false`). With the flag off the agent must behave exactly as today; existing tests must stay green.
3. **Simulation.** `isDatabaseEnabled()` already returns `false` under simulation. Every new DB write and event publish goes through it. Any new external call (FS PBX, Ringotel, email) needs a mock in `backend/src/section0/sim-mocks.ts`.
4. **Database helper.** `backend/src/services/database.ts` exports `prisma` (typed `any`, may be `null`), `isDatabaseEnabled()` and `withDatabase()`. Never assume the client exists.
5. **Two processes.** `backend/src/index.ts` (Express API, port 3001) and `backend/src/agent.ts` (LiveKit agent) are separate processes. They share only PostgreSQL. Live events go between them through Postgres `LISTEN/NOTIFY` (§5.6). No in-memory state shared between them.
6. **One schema owner.** This repo's Prisma schema owns every table. WarpMeUI's `db/migrations/*.sql` is legacy and must not be applied.
7. **Live phone state belongs to FS PBX (LA-404).** We store what a user *asked for* (presence intent) and directory data. We never cache "registered / available / on a call".
8. **Compliance (spec §2.2, CLAUDE.md).** Nothing sent to staff or customers may contain a rate, payment, credit score, SSN or subject-property street address. Recaps are built from an allow-list and filtered (§5.8.1).
9. **TypeScript settings.** The backend uses strict options (`verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`): use `import type`, and don't assign `undefined` to optional properties (spread conditionally instead).
10. **Express 5.** Async handler rejections reach the error middleware automatically. Follow the existing handler style (`res.status(..).json(..); return;` inside `Promise<void>` handlers).
11. Small commits, one concern per commit, plain-English messages.

---

## 3. What already exists (reuse, don't rebuild)

| Capability | Where | Notes |
|---|---|---|
| ZIP → state → queue | `backend/src/lib/zipResolver.ts` `resolveQueueForZip(zip)` → `{ queueExtension, queueName, stateCode }` | Reads FS PBX DB tables `routing.zip_state`, `routing.state_queue` |
| Pre-ring availability (LA-201) | `services/freeswitch-esl.ts` `getStableQueueAvailability(queue)` | ESL `callcenter_config agent get status/state` |
| Queue membership (authoritative) | `freeswitch-esl.ts` `getQueueMembers(queue)` → `{ agent (uuid), extension, name, contact }[]` | FS PBX DB `v_call_center_tiers/queues/agents` |
| Ring-all transfer (LA-202) | `utils/sipTransfer.ts` `transferRoomToMloQueue({ roomName, zip, userIdentity })` | LiveKit `createSipParticipant` → FS PBX queue; `waitUntilAnswered: true` returns when the **queue** answers |
| Human answer / 15 s timeout (LA-207, 209) | `freeswitch-esl.ts` `waitForQueueAgentAnswer(queue, timeoutSeconds = MLO_AGENT_ANSWER_TIMEOUT_SECONDS ?? 15)` → `QueueAgentState \| null` | Polls every 350 ms |
| Stage 6 orchestration | `agent.ts` `performMloTransfer()` (≈ L1992–2185) | Availability → dial → wait for answer → connected **or** callback via `startConversationalScheduling()` |
| Customer messages | `agent.ts` publishes `SYSTEM_MLO_AGENT_CONNECTED`, `SYSTEM_MLO_UNSUPPORTED {reason}` on topic `lk-chat` | Read in `src/components/floating-cta/mlo-detector.tsx`, `mlo-failure-listener.tsx`, `loan-officer-queue.tsx` |
| Ringotel message alerts | `utils/sipTransfer.ts` `sendRingotelAlert(ext, body)`, `alertMappedQueueAgents()` (fires at transfer time) | Reused for mobile option 2 |
| SIP MESSAGE alerts | `utils/fsMessage.ts` `sendSipMessage()` | |
| Booking (callback) | `services/conversational-scheduling.ts` `bookConversationalAppointment()` and `routes/scheduling.ts` | Both `INSERT INTO appointments` (raw SQL). Calendar chosen by `calendarsForRoute()` in `services/google-calendar.ts` from `GOOGLE_CALENDAR_ROUTING_JSON`; each calendar can carry `loanOfficerName` / `loanOfficerEmail` |
| Pre-qualification letter | `utils/email-sender.ts` `sendPrequalLetterEmail()` (delivery currently **mocked**); called from `agent.ts` and `context/session-context-manager.ts` (≈ L4446, L4473) | |
| Borrower facts | `contextManager.getProfile()` → `BorrowerProfile` (`prompts/layer3-context.ts`) | `borrower_name`, `legal_name`, `transaction_type`, `mortgage_goal`, `timeline`, `target_price`, `down_payment`, `co_borrower`, `veteran_flagged`, `property_type`, `pre_stated_location`, `contact_mobile`, `zip_code` |
| Application id | `contextManager.getApplicationId()` | May be `null` |
| Rate limiting | `utils/security.ts` `allowRequest(key, limit, windowMs?)`, `requestKey(req, scope)`, `safeErrorMessage()` | |
| Unused tables | `MloTransfer`, `Escalation`, `ScheduledCallback` (Prisma) — never written today | R1 uses `MloTransfer`; `ScheduledCallback` stays unused (bookings live in `appointments`) |

> **Schema drift warning.** The `appointments` table was created by hand-written migrations (`20260830113000_add_scheduler_appointments`, `20260830123000_add_booking_notification_audit`) but has **no model** in `schema.prisma`. Running `prisma migrate dev` without adding the model generates a migration that **drops `appointments`**. §5.1 adds the model; always create migrations with `--create-only` and read the SQL before applying.

---

## 4. API and event contract (shared with WarpMeUI)

### 4.1 Conventions
- Base path: `/api/la`. The browser never calls it directly; WarpMeUI's Next.js server proxies and adds `Authorization: Bearer <staff JWT>`.
- JSON everywhere. Dates are ISO-8601 UTC strings.
- Errors: `{ "error": string, "fields"?: { [field]: string } }` with status 400 (bad input), 401 (no/invalid token), 403 (role), 404, 409 (conflict, e.g. duplicate NMLS/extension), 422 (business rule, e.g. cannot be routable), 429, 500, 503 (DB disabled).
- Tenant comes from the token, never from the request body or query.

### 4.2 Auth
| Method & path | Auth | Request | Response 200 |
|---|---|---|---|
| `POST /api/la/auth/login` | none | `{ email, password }` | `{ token, user: StaffUserDTO }` |
| `GET /api/la/auth/me` | staff | — | `{ user: StaffUserDTO }` |
| `POST /api/la/auth/livekit-token` | staff | `{ room?: string }` | `{ token, url, expiresAt }` (10-minute token; not used by R1 screens) |

```ts
type StaffRole = 'LOAN_OFFICER' | 'PROCESSOR' | 'UNDERWRITER' | 'SME' | 'MANAGER' | 'ADMIN'
interface StaffUserDTO {
  id: string; email: string; role: StaffRole; tenantId: string; tenantName: string
  contactId: string | null; firstName: string | null; lastName: string | null
  nmlsId: string | null; extension: string | null
}
```

### 4.3 Presence
| Method & path | Request | Response 200 |
|---|---|---|
| `GET /api/la/presence` | — | `PresenceDTO` |
| `PATCH /api/la/presence` | `{ status: 'AVAILABLE' \| 'AWAY' \| 'OFFLINE' }` | `PresenceDTO` |

```ts
interface PresenceDTO {
  requested: 'AVAILABLE' | 'AWAY' | 'OFFLINE'
  live: null | { fsStatus: string; fsState: string; available: boolean; checkedAt: string }  // null until Phase 2
  mismatch: boolean          // Phase 2: requested AVAILABLE but FS PBX not available (or vice versa)
  mismatchReason: string | null
}
```

### 4.4 Contacts directory
| Method & path | Role | Request | Response |
|---|---|---|---|
| `GET /api/la/contacts?type=&q=&routable=&limit=&offset=` | any | `type` ∈ `LOAN_OFFICER,PROCESSOR,UNDERWRITER,SME,BRANCH,COMPANY,INTERNAL` (comma list ok); `limit` ≤ 500 | `{ items: ContactDTO[], total }` |
| `GET /api/la/contacts/:id` | any | — | `ContactDTO` (with `licenses`) |
| `POST /api/la/contacts` | MANAGER, ADMIN | `ContactInput` | 201 `ContactDTO` |
| `PATCH /api/la/contacts/:id` | MANAGER, ADMIN | `Partial<ContactInput>` (minus `type`) | `ContactDTO` |
| `DELETE /api/la/contacts/:id` | ADMIN | — | 204 (soft: `status='inactive'`, `routable=false`) |
| `POST /api/la/contacts/:id/licenses` | MANAGER, ADMIN | `LicenseInput` | 201 `LicenseDTO` |
| `PATCH /api/la/contacts/:id/licenses/:licenseId` | MANAGER, ADMIN | `Partial<LicenseInput>` | `LicenseDTO` |
| `DELETE /api/la/contacts/:id/licenses/:licenseId` | MANAGER, ADMIN | — | 204 |
| `GET /api/la/contacts/lookup?phone=` | any | E.164 or 10 digits | `{ match: null \| { contactId, type, displayName } , prospect: null \| { applicationId, displayName } }` |

```ts
type ContactType = 'LOAN_OFFICER'|'PROCESSOR'|'UNDERWRITER'|'SME'|'BRANCH'|'COMPANY'|'INTERNAL'

interface RoutingDTO {
  routable: boolean
  extension: string | null           // FS PBX extension, digits
  serviceZips: string[]              // "37402"
  serviceCities: { city: string; state: string }[]
  specialtyTags: string[]            // "Non-QM", "VA", "Jumbo" ...
  nmlsStatus: 'unchecked' | 'verified' | 'failed' | 'expired'
  nmlsVerifiedOn: string | null
  routableBlockers: string[]         // human-readable reasons it can't be routable right now
}

// `data` is the object WarpMeUI already uses for that type:
//   LOAN_OFFICER/PROCESSOR/UNDERWRITER/SME/INTERNAL → MLO-shaped (src/types/mlo.ts)
//   BRANCH → Branch-shaped (src/types/branch.ts) · COMPANY → Company-shaped (src/types/company.ts)
interface ContactDTO {
  id: string
  type: ContactType
  data: Record<string, unknown>      // includes id, createdAt, updatedAt
  routing: RoutingDTO
  licenses?: LicenseDTO[]
  derived: {                         // replaces WarpMeUI's mock helper functions
    statesLicensed: string[]
    licenseCount: number
    hasActiveLicenses: boolean
    companyName: string | null
    branchName: string | null
    mloCount?: number                // BRANCH, COMPANY
    branchCount?: number             // COMPANY
  }
  staffUserId: string | null         // set when this contact can log in
}

interface ContactInput {
  type: ContactType
  data: Record<string, unknown>
  routing?: Partial<Omit<RoutingDTO, 'nmlsStatus' | 'nmlsVerifiedOn' | 'routableBlockers'>>
}

// Mirrors WarpMeUI StateLicense (src/types/license.ts); extra fields round-trip in `details`
interface LicenseDTO {
  id: string; contactId: string
  state: string                      // "TN"
  nmlsLicenseNumber: string | null
  licenseType: string | null
  licenseStatus: 'approved'|'approved_inactive'|'pending'|'denied'|'revoked'|'suspended'|'expired'|'surrendered'
  licenseEffectiveDate: string | null
  licenseExpirationDate: string | null
  lastVerifiedDate: string | null
  verificationSource: 'nmls'|'state_regulator'|'user_supplied'|'automated_sync'|'other' | null
  [extra: string]: unknown
}
type LicenseInput = Omit<LicenseDTO, 'id' | 'contactId'>
```
A licence counts for routing only when `licenseStatus === 'approved'` and it is not past `licenseExpirationDate`.

### 4.5 Notifications
| Method & path | Request | Response |
|---|---|---|
| `GET /api/la/notifications?unread=true&before=<iso>&limit=50` | — | `{ items: NotificationDTO[], nextBefore: string \| null }` |
| `GET /api/la/notifications/unread-count` | — | `{ count }` |
| `PATCH /api/la/notifications/:id/read` | — | `{ ok: true }` |
| `PATCH /api/la/notifications/read-all` | — | `{ ok: true, updated }` |

```ts
type NotificationType = 'TRANSFER_CONNECTED'|'TRANSFER_MISSED'|'CALLBACK_BOOKED'|'PREQUAL_COMPLETED'|'MISSED_CALL'|'SYSTEM_ALERT'
interface NotificationDTO {
  id: string; type: NotificationType
  category: 'transfer' | 'scheduling' | 'calls' | 'other'   // for WarpMeUI tabs
  title: string; message: string; isRead: boolean; createdAt: string
  related: { type: 'transfer' | 'appointment' | 'application' | 'call' | 'contact'; id: string } | null
}
```

### 4.6 Transfers (log view)
| Method & path | Role | Response |
|---|---|---|
| `GET /api/la/transfers?limit=50&before=` | MANAGER, ADMIN | `{ items: TransferDTO[] }` |
| `GET /api/la/transfers/active` | any | `{ items: { transferId, card, appended, expiresAt }[] }`: rings currently offered to *me* (so a page reload mid-ring re-shows the card) |

```ts
interface TransferCard {
  transferId: string
  firstName: string
  product: string                 // "Purchase" | "Refinance" | "HELOC" | "Home equity" | "Mortgage"
  cityState: string               // "Chattanooga, TN" or "TN"
  recap: string                   // ≤ 600 chars, compliance-filtered
  callbackLastFour: string | null
  queueName: string | null
  specialistTitle: string         // "loan officer" or SME title (LA-214)
}
interface TransferDTO {
  id: string; roomName: string | null; queueExtension: string | null; queueName: string | null; stateCode: string | null
  outcome: 'no_agents'|'ringing'|'connected'|'timeout'|'error'|'callback_booked'|'abandoned'
  agentsRung: string[]; answeredExtension: string | null; agentName: string | null; agentNmls: string | null
  transferredAt: string; ringingAt: string | null; answeredAt: string | null; endedAt: string | null
  secondsToAnswer: number | null; failureReason: string | null; card: TransferCard | null
}
```

### 4.7 Live events (Server-Sent Events)
`GET /api/la/events` → `text/event-stream`. The server sends `: ping` every 25 s. Each message is `event: <type>` + `data: <json>`.

| `event:` | `data` | Who receives it |
|---|---|---|
| `hello` | `{ staffUserId, serverTime }` | the connecting user, once |
| `transfer.ringing` | `{ transferId, card: TransferCard, expiresAt: number /* epoch ms */ }` | staff whose extension is being rung **and** who are AVAILABLE |
| `transfer.appended` | `{ transferId, text }` | same audience (LA-208) |
| `transfer.cleared` | `{ transferId, reason: 'answered'\|'timeout'\|'error'\|'abandoned', answeredByStaffUserId: string \| null }` | same audience |
| `notification.created` | `{ notification: NotificationDTO }` | the notification owner |
| `presence.changed` | `PresenceDTO` | the user (all their tabs) |
| `call.incoming` *(Phase 2)* | `IncomingCallDTO` (§6.5) | the staff user being offered the call |
| `call.ended` *(Phase 2)* | `{ callId, outcome: 'answered'\|'missed'\|'abandoned', answeredByStaffUserId }` | same |

### 4.8 Public (no staff login) — Phase 2
| Method & path | Response |
|---|---|
| `GET /api/la/public/recap/:token` | `{ firstName, product, state, recap, createdAt }` or 404/410 (expired) |

---

# 5. Phase 1 — Core code (PostgreSQL only)

Order: 5.1 → 5.2 → 5.3 → 5.4 → 5.5 → 5.6 → 5.7 → 5.8 → 5.9. Each step is independently testable.

## 5.1 Database schema

### 5.1.1 Add to `prisma/schema.prisma`

```prisma
// ============================================================================
// LIVEAGENT UI — TENANCY, STAFF, DIRECTORY, NOTIFICATIONS (R1)
// ============================================================================

model Tenant {
  id        String   @id @default(uuid())
  name      String
  slug      String   @unique
  createdAt DateTime @default(now()) @map("created_at")

  staffUsers   StaffUser[]
  contacts     Contact[]
  applications Application[]

  @@map("tenants")
}

// Login account. Person data (name, NMLS, extension) lives on the linked Contact (LA-401).
model StaffUser {
  id                String         @id @default(uuid())
  tenantId          String         @map("tenant_id")
  contactId         String?        @unique @map("contact_id")
  email             String         @unique                 // stored lowercase
  passwordHash      String         @map("password_hash")
  role              StaffRole
  active            Boolean        @default(true)
  presence          PresenceStatus @default(OFFLINE)       // what the user ASKED for (LA-404)
  presenceUpdatedAt DateTime?      @map("presence_updated_at")
  lastLoginAt       DateTime?      @map("last_login_at")
  createdAt         DateTime       @default(now()) @map("created_at")
  updatedAt         DateTime       @updatedAt @map("updated_at")

  tenant        Tenant         @relation(fields: [tenantId], references: [id])
  contact       Contact?       @relation(fields: [contactId], references: [id])
  notifications Notification[]

  @@index([tenantId, role])
  @@map("staff_users")
}

enum StaffRole {
  LOAN_OFFICER
  PROCESSOR
  UNDERWRITER
  SME
  MANAGER
  ADMIN

  @@map("staff_role")
}

enum PresenceStatus {
  AVAILABLE
  AWAY
  OFFLINE

  @@map("presence_status")
}

// Master directory of people and organisations (LA-401, LA-402)
model Contact {
  id        String      @id @default(uuid())
  tenantId  String      @map("tenant_id")
  type      ContactType
  companyId String?     @map("company_id")   // officer/branch -> company
  branchId  String?     @map("branch_id")    // officer -> branch

  // Core searchable fields (everything else WarpMeUI models goes to `details`)
  firstName   String? @map("first_name")
  lastName    String? @map("last_name")
  orgName     String? @map("org_name")       // branch name / company legal name
  title       String?                        // job title
  email       String?                        // stored lowercase
  phone       String?                        // digits only, 10 or 11
  mobilePhone String? @map("mobile_phone")   // digits only
  status      String  @default("active")     // active | inactive | suspended | pending

  // Routing (LA-402)
  routable      Boolean  @default(false)
  serviceZips   String[] @default([]) @map("service_zips")
  serviceCities String[] @default([]) @map("service_cities")   // "chattanooga|TN"
  specialtyTags String[] @default([]) @map("specialty_tags")
  extension     String?                                         // FS PBX extension; null => never in ring-all (LA-412)
  fspbxAgentId  String?  @map("fspbx_agent_id")                 // v_call_center_agents.call_center_agent_uuid

  // NMLS (LA-409)
  nmlsId         String?   @map("nmls_id")
  nmlsStatus     String    @default("unchecked") @map("nmls_status")   // unchecked | verified | failed | expired
  nmlsVerifiedOn DateTime? @map("nmls_verified_on")

  details Json @default("{}")

  createdAt DateTime @default(now()) @map("created_at")
  updatedAt DateTime @updatedAt @map("updated_at")

  tenant          Tenant           @relation(fields: [tenantId], references: [id])
  company         Contact?         @relation("ContactCompany", fields: [companyId], references: [id])
  companyMembers  Contact[]        @relation("ContactCompany")
  branch          Contact?         @relation("ContactBranch", fields: [branchId], references: [id])
  branchMembers   Contact[]        @relation("ContactBranch")
  licenses        ContactLicense[]
  staffUser       StaffUser?

  @@unique([tenantId, extension])
  @@unique([tenantId, type, nmlsId])
  @@index([tenantId, type])
  @@index([tenantId, routable])
  @@index([tenantId, phone])
  @@index([tenantId, mobilePhone])
  @@map("contacts")
}

enum ContactType {
  LOAN_OFFICER
  PROCESSOR
  UNDERWRITER
  SME
  BRANCH
  COMPANY
  INTERNAL

  @@map("contact_type")
}

model ContactLicense {
  id                 String    @id @default(uuid())
  contactId          String    @map("contact_id")
  stateCode          String    @map("state_code")
  licenseNumber      String?   @map("license_number")
  licenseType        String?   @map("license_type")
  status             String    @default("pending")   // WarpMeUI LicenseStatus vocabulary
  effectiveOn        DateTime? @map("effective_on")
  expiresOn          DateTime? @map("expires_on")
  lastVerifiedOn     DateTime? @map("last_verified_on")
  verificationSource String?   @map("verification_source")
  details            Json      @default("{}")
  createdAt          DateTime  @default(now()) @map("created_at")
  updatedAt          DateTime  @updatedAt @map("updated_at")

  contact Contact @relation(fields: [contactId], references: [id], onDelete: Cascade)

  @@unique([contactId, stateCode])
  @@index([stateCode, status])
  @@map("contact_licenses")
}

// Outbox: every routing-relevant directory change queues a job (LA-405). Phase 2 worker pushes to FS PBX.
model DirectorySyncJob {
  id          String        @id @default(uuid())
  tenantId    String        @map("tenant_id")
  contactId   String        @map("contact_id")
  reason      String        // created | updated | deactivated | license_changed | nmls_failed
  status      SyncJobStatus @default(PENDING)
  attempts    Int           @default(0)
  lastError   String?       @map("last_error") @db.Text
  createdAt   DateTime      @default(now()) @map("created_at")
  processedAt DateTime?     @map("processed_at")

  @@index([status, createdAt])
  @@index([contactId])
  @@map("directory_sync_jobs")
}

enum SyncJobStatus {
  PENDING
  RUNNING
  DONE
  FAILED

  @@map("sync_job_status")
}

// Audit trail for directory changes (NF-4)
model DirectoryAudit {
  id          String   @id @default(uuid())
  tenantId    String   @map("tenant_id")
  contactId   String   @map("contact_id")
  actorUserId String?  @map("actor_user_id")   // null = system job
  action      String   // create | update | delete | license_add | license_update | license_delete | nmls_check
  changes     Json     @default("{}")          // { field: { from, to } }
  createdAt   DateTime @default(now()) @map("created_at")

  @@index([tenantId, createdAt])
  @@index([contactId])
  @@map("directory_audit")
}

model Notification {
  id                String           @id @default(uuid())
  tenantId          String           @map("tenant_id")
  staffUserId       String           @map("staff_user_id")
  type              NotificationType
  title             String
  message           String           @db.Text
  isRead            Boolean          @default(false) @map("is_read")
  relatedEntityType String?          @map("related_entity_type")
  relatedEntityId   String?          @map("related_entity_id")
  createdAt         DateTime         @default(now()) @map("created_at")

  staffUser StaffUser @relation(fields: [staffUserId], references: [id], onDelete: Cascade)

  @@index([staffUserId, isRead, createdAt])
  @@map("notifications")
}

enum NotificationType {
  TRANSFER_CONNECTED
  TRANSFER_MISSED
  CALLBACK_BOOKED
  PREQUAL_COMPLETED
  MISSED_CALL
  SYSTEM_ALERT

  @@map("notification_type")
}

// Existing hand-made table (see drift warning, §3). Modelled so Prisma stops trying to drop it.
model Appointment {
  id                    BigInt    @id @default(autoincrement())
  confirmationNumber    String    @unique @map("confirmation_number")
  bookingKey            String    @unique @map("booking_key")
  googleEventId         String    @unique @map("google_event_id")
  calendarId            String    @map("calendar_id")
  applicationId         String?   @map("application_id")
  sessionId             String?   @map("session_id")
  customerName          String    @map("customer_name")
  customerEmail         String    @map("customer_email")
  customerPhone         String?   @map("customer_phone")
  customerNotes         String?   @map("customer_notes")
  zipCode               String    @map("zip_code")
  stateCode             String    @map("state_code")
  queueName             String?   @map("queue_name")
  queueNumber           String    @map("queue_number")
  loanOfficerName       String?   @map("loan_officer_name")
  startTimeUtc          DateTime  @map("start_time_utc") @db.Timestamptz(6)
  endTimeUtc            DateTime  @map("end_time_utc") @db.Timestamptz(6)
  customerTimezone      String    @map("customer_timezone")
  status                String    @default("CONFIRMED")
  consentTimestamp      DateTime  @default(now()) @map("consent_timestamp") @db.Timestamptz(6)
  createdAt             DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt             DateTime  @default(now()) @map("updated_at") @db.Timestamptz(6)
  notificationEmail     String?   @map("notification_email")
  notificationStatus    String?   @map("notification_status")
  notificationMessageId String?   @map("notification_message_id")
  notificationError     String?   @map("notification_error")
  notificationSentAt    DateTime? @map("notification_sent_at") @db.Timestamptz(6)

  // R1 additions
  tenantId            String? @map("tenant_id")
  assignedStaffUserId String? @map("assigned_staff_user_id")   // LA-606
  mloTransferId       String? @map("mlo_transfer_id")

  @@index([customerEmail])
  @@index([queueNumber])
  @@index([startTimeUtc])
  @@index([status])
  @@index([notificationStatus])
  @@index([assignedStaffUserId, startTimeUtc])
  @@map("appointments")
}
```

### 5.1.2 Change existing models

```prisma
model Application {
  // ...all existing fields unchanged...
  tenantId String? @map("tenant_id")
  tenant   Tenant? @relation(fields: [tenantId], references: [id])

  @@index([tenantId])
  // ...existing indexes...
}

model MloTransfer {
  id            String   @id @default(uuid())
  applicationId String?  @map("application_id")              // CHANGED: was required; transfers can happen before an application row exists
  sessionId     String?  @map("session_id")
  transferredAt DateTime @default(now()) @map("transferred_at")
  summary       String   @db.Text
  fspbxCallId   String?  @map("fspbx_call_id")
  outcome       String?  // no_agents | ringing | connected | timeout | error | callback_booked | abandoned
  agentName     String?  @map("agent_name")
  agentExtension String? @map("agent_extension")

  // R1 additions (LA-213)
  tenantId            String?   @map("tenant_id")
  roomName            String?   @map("room_name")
  queueExtension      String?   @map("queue_extension")
  queueName           String?   @map("queue_name")
  stateCode           String?   @map("state_code")
  agentsRung          String[]  @default([]) @map("agents_rung")        // extensions offered the call
  audienceStaffIds    String[]  @default([]) @map("audience_staff_ids") // staff shown the card
  answeredStaffUserId String?   @map("answered_staff_user_id")
  agentNmls           String?   @map("agent_nmls")
  ringingAt           DateTime? @map("ringing_at")
  answeredAt          DateTime? @map("answered_at")
  endedAt             DateTime? @map("ended_at")
  card                Json?
  appended            String[]  @default([])                            // LA-208 statements
  segmentsPlayed      String[]  @default([]) @map("segments_played")    // Phase 2 (6-S1..6-S7)
  failedOffers        Json      @default("[]") @map("failed_offers")    // Phase 2: [{ extension, cause, at }]
  failureReason       String?   @map("failure_reason")

  application Application? @relation(fields: [applicationId], references: [id], onDelete: Cascade)  // CHANGED: optional

  @@index([applicationId])
  @@index([transferredAt])
  @@index([tenantId, transferredAt])
  @@index([roomName])
  @@index([outcome])
  @@map("mlo_transfers")
}
```

### 5.1.3 Create and apply the migration

```bash
# repo root (ConvergentAI/)
npx prisma migrate dev --create-only --name r1_liveagent_core
```
Open the generated `prisma/migrations/<timestamp>_r1_liveagent_core/migration.sql` and check:
- **No `DROP TABLE "appointments"`** and no drop of any existing column. If the Appointment model differs from the live table, Prisma emits `ALTER`s; fix the model until the only `appointments` changes are the three new columns and one new index.
- The `vector` column on `guideline_chunks` is untouched.

Then:
```bash
npx prisma migrate dev          # applies it
cd backend && npm run prisma:generate
```

### 5.1.4 Scripts

**`backend/src/scripts/seed-tenant.ts`** — `npx tsx src/scripts/seed-tenant.ts --tenant "ConvergentAI" --slug convergentai --admin-email you@company.com --admin-password '<strong>'`
```ts
import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { prisma } from '../services/database.js';

function arg(name: string): string {
  const i = process.argv.indexOf(`--${name}`);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  if (!v) throw new Error(`Missing --${name}`);
  return v;
}

async function main() {
  if (!prisma) throw new Error('DATABASE_URL not configured');
  const password = arg('admin-password');
  if (password.length < 12) throw new Error('Admin password must be at least 12 characters');
  const tenant = await prisma.tenant.upsert({
    where: { slug: arg('slug') },
    update: {},
    create: { name: arg('tenant'), slug: arg('slug') },
  });
  const email = arg('admin-email').toLowerCase();
  const contact = await prisma.contact.create({
    data: { tenantId: tenant.id, type: 'INTERNAL', firstName: 'Admin', lastName: 'User', email },
  });
  await prisma.staffUser.upsert({
    where: { email },
    update: { role: 'ADMIN', active: true },
    create: {
      tenantId: tenant.id, email, role: 'ADMIN', contactId: contact.id,
      passwordHash: await bcrypt.hash(password, 12),
    },
  });
  console.log(`Tenant ${tenant.slug} (${tenant.id}) and admin ${email} ready.`);
}
main().finally(() => prisma?.$disconnect());
```
**`backend/src/scripts/create-staff-user.ts`** — same pattern: `--email --password --role --contact-id` (links an existing directory contact). R1 has no self-signup; admins create accounts this way. A UI for it is optional (§5.4.6).

**`backend/src/scripts/backfill-tenant.ts`** — sets `tenant_id` on existing `applications`, `mlo_transfers` and `appointments` rows to the default tenant:
```ts
await prisma.$executeRaw`UPDATE applications  SET tenant_id = ${tenantId} WHERE tenant_id IS NULL`;
await prisma.$executeRaw`UPDATE mlo_transfers SET tenant_id = ${tenantId} WHERE tenant_id IS NULL`;
await prisma.$executeRaw`UPDATE appointments  SET tenant_id = ${tenantId} WHERE tenant_id IS NULL`;
```

### 5.1.5 Tenant helper — `backend/src/liveagent/tenant.ts`
R1 = one lender per deployment (LA-411 holds because every staff, contact and record carries `tenantId`, and every query filters by it). Multi-lender routing of *Ailana sessions* (deciding tenant from site/queue) is R2.
```ts
import { prisma, isDatabaseEnabled } from '../services/database.js';

let cached: string | null = null;

export async function getDefaultTenantId(): Promise<string | null> {
  if (cached) return cached;
  if (!isDatabaseEnabled()) return null;
  const slug = process.env.DEFAULT_TENANT_SLUG;
  if (!slug) return null;
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  cached = tenant?.id ?? null;
  return cached;
}
```
Stamp `tenantId` wherever the agent creates an `Application` (`services/application-service.ts`, the create call): `...(tenantId ? { tenantId } : {})`.

### Tasks
- [x] Schema additions + edits
- [x] `--create-only` migration reviewed (no drops), applied, client regenerated — `20261227000000_r1_liveagent_core`, made with `prisma migrate diff` (no DB needed); applied to a scratch DB, not yet to dev
- [x] `seed-tenant.ts`, `create-staff-user.ts`, `backfill-tenant.ts`
- [x] `liveagent/tenant.ts` + stamp on new applications

---

## 5.2 Dependencies and environment

```bash
cd backend
npm i jsonwebtoken bcryptjs
npm i -D @types/jsonwebtoken @types/bcryptjs
```
`bcryptjs` is pure JS (no native build on Windows). `pg`, `zod` (v4), `livekit-server-sdk` are already installed.

**zod v4 note:** use `z.email()` (not `z.string().email()`), and read errors from `result.error.issues`.

`backend/.env` additions (never commit):
```
LIVEAGENT_INTEGRATION_ENABLED=false     # true to turn on agent hooks + event listener
DEFAULT_TENANT_SLUG=convergentai
STAFF_JWT_SECRET=<at least 64 random characters>
STAFF_JWT_TTL_SECONDS=43200             # 12 h
RECAP_TOKEN_SECRET=<at least 32 random characters>   # Phase 2, mobile option 2
LIVEAGENT_UI_URL=http://localhost:3002  # WarpMeUI origin (used in Phase 2 links)
```
`backend/.env.example`: add the same keys with empty values.

`backend/src/liveagent/config.ts`:
```ts
export const liveAgentEnabled = (): boolean => process.env.LIVEAGENT_INTEGRATION_ENABLED === 'true';

export function staffJwtSecret(): string {
  const s = process.env.STAFF_JWT_SECRET;
  if (!s || s.length < 64) throw new Error('STAFF_JWT_SECRET missing or shorter than 64 characters');
  return s;
}
export const staffJwtTtlSeconds = (): number =>
  Math.max(900, Math.min(Number(process.env.STAFF_JWT_TTL_SECONDS || 43_200), 86_400));
```

---

## 5.3 Staff authentication (LA-101, LA-102, NF-1)

### 5.3.1 `backend/src/liveagent/auth.ts`
```ts
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { staffJwtSecret, staffJwtTtlSeconds } from './config.js';

export type StaffRole = 'LOAN_OFFICER' | 'PROCESSOR' | 'UNDERWRITER' | 'SME' | 'MANAGER' | 'ADMIN';

export interface StaffContext {
  id: string;
  tenantId: string;
  role: StaffRole;
  contactId: string | null;
  email: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request { staff?: StaffContext }
  }
}

interface TokenClaims { sub: string; tid: string; role: StaffRole }

export function signStaffToken(user: { id: string; tenantId: string; role: StaffRole }): string {
  const claims: TokenClaims = { sub: user.id, tid: user.tenantId, role: user.role };
  return jwt.sign(claims, staffJwtSecret(), {
    algorithm: 'HS256', expiresIn: staffJwtTtlSeconds(), issuer: 'convergentai-liveagent',
  });
}

export async function requireStaff(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!isDatabaseEnabled()) { res.status(503).json({ error: 'Service unavailable' }); return; }
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) { res.status(401).json({ error: 'Unauthorized' }); return; }
  let claims: TokenClaims;
  try {
    claims = jwt.verify(header.slice(7), staffJwtSecret(), {
      algorithms: ['HS256'], issuer: 'convergentai-liveagent',
    }) as TokenClaims;
  } catch {
    res.status(401).json({ error: 'Unauthorized' }); return;
  }
  // Re-read the user so deactivation and role changes apply immediately.
  const user = await prisma.staffUser.findUnique({
    where: { id: claims.sub },
    select: { id: true, tenantId: true, role: true, contactId: true, email: true, active: true },
  });
  if (!user || !user.active || user.tenantId !== claims.tid) {
    res.status(401).json({ error: 'Unauthorized' }); return;
  }
  req.staff = { id: user.id, tenantId: user.tenantId, role: user.role, contactId: user.contactId, email: user.email };
  next();
}

export function requireRole(...roles: StaffRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.staff || !roles.includes(req.staff.role)) { res.status(403).json({ error: 'Forbidden' }); return; }
    next();
  };
}

export const MANAGE_DIRECTORY: StaffRole[] = ['MANAGER', 'ADMIN'];
```

### 5.3.2 `backend/src/liveagent/dto.ts` (staff part)
```ts
export function toStaffUserDTO(u: any) {
  return {
    id: u.id, email: u.email, role: u.role, tenantId: u.tenantId,
    tenantName: u.tenant?.name ?? '',
    contactId: u.contactId ?? null,
    firstName: u.contact?.firstName ?? null,
    lastName: u.contact?.lastName ?? null,
    nmlsId: u.contact?.nmlsId ?? null,
    extension: u.contact?.extension ?? null,
  };
}
```

### 5.3.3 `backend/src/routes/liveagent/auth.ts`
```ts
import { Router } from 'express';
import type { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { AccessToken } from 'livekit-server-sdk';
import { prisma, isDatabaseEnabled } from '../../services/database.js';
import { allowRequest, requestKey } from '../../utils/security.js';
import { signStaffToken, requireStaff } from '../../liveagent/auth.js';
import { toStaffUserDTO } from '../../liveagent/dto.js';

const router = Router();
const DUMMY_HASH = bcrypt.hashSync('timing-equaliser-not-a-password', 12);
const LoginBody = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) });

router.post('/login', async (req: Request, res: Response): Promise<void> => {
  if (!allowRequest(requestKey(req, 'la-login'), 10)) {
    res.status(429).json({ error: 'Too many sign-in attempts. Try again in a minute.' }); return;
  }
  if (!isDatabaseEnabled()) { res.status(503).json({ error: 'Service unavailable' }); return; }
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) { res.status(400).json({ error: 'Email and password are required.' }); return; }

  const email = parsed.data.email.toLowerCase();
  const user = await prisma.staffUser.findUnique({ where: { email }, include: { contact: true, tenant: true } });
  const ok = await bcrypt.compare(parsed.data.password, user?.passwordHash ?? DUMMY_HASH);
  if (!user || !user.active || !ok) {
    res.status(401).json({ error: 'Incorrect email or password.' }); return;
  }
  await prisma.staffUser.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  res.json({ token: signStaffToken(user), user: toStaffUserDTO(user) });
});

router.get('/me', requireStaff, async (req: Request, res: Response): Promise<void> => {
  const user = await prisma.staffUser.findUnique({
    where: { id: req.staff!.id }, include: { contact: true, tenant: true },
  });
  res.json({ user: toStaffUserDTO(user) });
});

router.post('/livekit-token', requireStaff, async (req: Request, res: Response): Promise<void> => {
  const room = typeof req.body?.room === 'string' && /^[A-Za-z0-9_-]{3,80}$/.test(req.body.room) ? req.body.room : undefined;
  const at = new AccessToken(process.env.LIVEKIT_API_KEY!, process.env.LIVEKIT_API_SECRET!, {
    identity: `staff_${req.staff!.id}`, ttl: 600,
  });
  at.addGrant({ roomJoin: Boolean(room), ...(room ? { room } : {}), canPublish: true, canSubscribe: true });
  res.json({ token: await at.toJwt(), url: process.env.LIVEKIT_URL, expiresAt: new Date(Date.now() + 600_000).toISOString() });
});

export default router;
```

### 5.3.4 Error handler — `backend/src/liveagent/errors.ts`
```ts
import type { Request, Response, NextFunction } from 'express';
import { safeErrorMessage } from '../utils/security.js';

export class HttpError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) { super(message); }
}

export function liveAgentErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message, ...(err.fields ? { fields: err.fields } : {}) }); return;
  }
  const code = (err as any)?.code;
  if (code === 'P2002') { res.status(409).json({ error: 'A record with the same unique value already exists.' }); return; }
  if (code === 'P2025') { res.status(404).json({ error: 'Not found' }); return; }
  console.error('[liveagent]', safeErrorMessage(err));
  res.status(500).json({ error: 'Something went wrong' });
}

export function zodFields(issues: { path: PropertyKey[]; message: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const i of issues) out[i.path.map(String).join('.') || '_'] = i.message;
  return out;
}
```

### 5.3.5 Mount in `backend/src/index.ts`
Add after the existing `app.use('/api', schedulingRoutes);`:
```ts
import laAuthRouter from './routes/liveagent/auth.js';
import laRouter from './routes/liveagent/index.js';
import { requireStaff } from './liveagent/auth.js';
import { liveAgentErrorHandler } from './liveagent/errors.js';

app.use('/api/la/auth', laAuthRouter);
// Phase 2: app.use('/api/la/public', laPublicRouter);   // must stay above requireStaff
app.use('/api/la', requireStaff, laRouter);
app.use('/api/la', liveAgentErrorHandler);
```
**`backend/src/routes/liveagent/index.ts`**
```ts
import { Router } from 'express';
import contacts from './contacts.js';
import presence from './presence.js';
import notifications from './notifications.js';
import transfers from './transfers.js';
import events from './events.js';

const router = Router();
router.use('/contacts', contacts);
router.use('/presence', presence);
router.use('/notifications', notifications);
router.use('/transfers', transfers);
router.use('/events', events);
export default router;
```
CORS is unchanged: only WarpMeUI's *server* calls these routes.

### Tasks
- [x] `liveagent/config.ts`, `auth.ts`, `dto.ts`, `errors.ts`
- [x] `routes/liveagent/auth.ts`, `routes/liveagent/index.ts`, mount
- [x] Tests: wrong password and unknown email return the same 401; inactive user → 401; token from tenant A with tampered `tid` → 401; MANAGER-only route as LOAN_OFFICER → 403; 11th login in a minute → 429

---

## 5.4 Contacts directory (LA-401 – LA-403, LA-409, LA-411, LA-412)

### 5.4.1 Normalisation helpers — `backend/src/liveagent/normalize.ts`
```ts
export const digitsOnly = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

export function normPhone(v: unknown): string | null {
  const d = digitsOnly(v);
  if (d.length === 10) return d;
  if (d.length === 11 && d.startsWith('1')) return d.slice(1);
  return d.length ? d : null;
}

export const cityKey = (city: string, state: string): string =>
  `${city.trim().toLowerCase().replace(/\s+/g, ' ')}|${state.trim().toUpperCase()}`;

export function parseCityKey(key: string): { city: string; state: string } {
  const [city = '', state = ''] = key.split('|');
  return { city: city.replace(/\b\w/g, (c) => c.toUpperCase()), state };
}

export const US_STATES = new Set([
  'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD',
  'MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC',
  'SD','TN','TX','UT','VT','VA','WA','WV','WI','WY','DC','PR','VI','GU',
]);
```

### 5.4.2 DTO mapping — `backend/src/liveagent/contact-dto.ts`
WarpMeUI sends and receives its own object shapes. We store a few core fields as columns (for search, uniqueness and routing) and the rest in `details`.

```ts
import { normPhone, parseCityKey } from './normalize.js';

export const PERSON_TYPES = ['LOAN_OFFICER', 'PROCESSOR', 'UNDERWRITER', 'SME', 'INTERNAL'] as const;
const READ_ONLY_KEYS = new Set(['id', 'tenantId', 'createdAt', 'updatedAt']);
const MAX_DETAILS_BYTES = 16_000;

type Columns = Record<string, unknown>;

// WarpMeUI field -> Contact column, per type
const PERSON_MAP: Record<string, string> = {
  firstName: 'firstName', lastName: 'lastName', jobTitle: 'title', mloStatus: 'status',
  businessEmail: 'email', businessPhone: 'phone', mobilePhone: 'mobilePhone', nmlsId: 'nmlsId',
  currentCompanyId: 'companyId', currentBranchId: 'branchId',
};
const BRANCH_MAP: Record<string, string> = {
  branchName: 'orgName', nmlsBranchId: 'nmlsId', companyId: 'companyId', phone: 'phone',
};
const COMPANY_MAP: Record<string, string> = {
  legalName: 'orgName', nmlsCompanyId: 'nmlsId', mainPhone: 'phone', mainEmail: 'email',
};

function mapFor(type: string): Record<string, string> {
  if (type === 'BRANCH') return BRANCH_MAP;
  if (type === 'COMPANY') return COMPANY_MAP;
  return PERSON_MAP;
}

/** Split an incoming WarpMeUI object into columns + details. */
export function fromDto(type: string, data: Record<string, unknown>, existingDetails: Record<string, unknown> = {}) {
  const map = mapFor(type);
  const columns: Columns = {};
  const details: Record<string, unknown> = { ...existingDetails };
  for (const [key, value] of Object.entries(data)) {
    if (READ_ONLY_KEYS.has(key)) continue;
    const column = map[key];
    if (column) columns[column] = value === '' ? null : value;
    else details[key] = value;
  }
  if ('email' in columns && typeof columns.email === 'string') columns.email = columns.email.toLowerCase();
  if ('phone' in columns) columns.phone = normPhone(columns.phone);
  if ('mobilePhone' in columns) columns.mobilePhone = normPhone(columns.mobilePhone);
  if (type === 'BRANCH' && typeof (data.address as any)?.state === 'string') {
    details.address = data.address;          // keep as-is; branch address is NOT a subject property
  }
  if (Buffer.byteLength(JSON.stringify(details)) > MAX_DETAILS_BYTES) {
    throw Object.assign(new Error('Contact details too large'), { status: 413 });
  }
  return { columns, details };
}

/** Rebuild the WarpMeUI object from a Contact row. */
export function toData(c: any): Record<string, unknown> {
  const map = mapFor(c.type);
  const data: Record<string, unknown> = { ...(c.details ?? {}) };
  for (const [field, column] of Object.entries(map)) {
    const v = c[column];
    if (v !== null && v !== undefined) data[field] = v;
  }
  data.id = c.id;
  data.createdAt = c.createdAt.toISOString();
  data.updatedAt = c.updatedAt.toISOString();
  return data;
}

export function isLicenseActive(l: { status: string; expiresOn: Date | null }, now = new Date()): boolean {
  return l.status === 'approved' && (!l.expiresOn || l.expiresOn > now);
}

export function routableBlockers(c: any, licenses: any[]): string[] {
  const out: string[] = [];
  if (!(PERSON_TYPES as readonly string[]).includes(c.type)) out.push('Only people can receive transfers');
  if (c.status !== 'active') out.push('Contact is not active');
  if (!c.extension) out.push('No FS PBX extension');
  if (!licenses.some((l) => isLicenseActive(l))) out.push('No active (approved, unexpired) state licence');
  if (!c.serviceZips.length && !c.serviceCities.length) out.push('No service ZIP codes or cities');
  if (c.nmlsStatus === 'failed' || c.nmlsStatus === 'expired') out.push(`NMLS check ${c.nmlsStatus}`);
  return out;
}

export function toContactDTO(c: any, extra: { mloCount?: number; branchCount?: number } = {}) {
  const licenses = c.licenses ?? [];
  const active = licenses.filter((l: any) => isLicenseActive(l));
  return {
    id: c.id,
    type: c.type,
    data: toData(c),
    routing: {
      routable: c.routable,
      extension: c.extension,
      serviceZips: c.serviceZips,
      serviceCities: c.serviceCities.map(parseCityKey),
      specialtyTags: c.specialtyTags,
      nmlsStatus: c.nmlsStatus,
      nmlsVerifiedOn: c.nmlsVerifiedOn ? c.nmlsVerifiedOn.toISOString() : null,
      routableBlockers: routableBlockers(c, licenses),
    },
    ...(c.licenses ? { licenses: licenses.map(toLicenseDTO) } : {}),
    derived: {
      statesLicensed: [...new Set<string>(active.map((l: any) => l.stateCode))].sort(),
      licenseCount: licenses.length,
      hasActiveLicenses: active.length > 0,
      companyName: c.company?.orgName ?? null,
      branchName: c.branch?.orgName ?? null,
      ...(extra.mloCount !== undefined ? { mloCount: extra.mloCount } : {}),
      ...(extra.branchCount !== undefined ? { branchCount: extra.branchCount } : {}),
    },
    staffUserId: c.staffUser?.id ?? null,
  };
}

const LICENSE_MAP: Record<string, string> = {
  state: 'stateCode', nmlsLicenseNumber: 'licenseNumber', licenseType: 'licenseType',
  licenseStatus: 'status', licenseEffectiveDate: 'effectiveOn', licenseExpirationDate: 'expiresOn',
  lastVerifiedDate: 'lastVerifiedOn', verificationSource: 'verificationSource',
};
const DATE_COLUMNS = new Set(['effectiveOn', 'expiresOn', 'lastVerifiedOn']);

export function licenseFromDto(input: Record<string, unknown>, existingDetails: Record<string, unknown> = {}) {
  const columns: Columns = {};
  const details: Record<string, unknown> = { ...existingDetails };
  for (const [key, value] of Object.entries(input)) {
    if (READ_ONLY_KEYS.has(key) || key === 'contactId' || key === 'mloId' || key === 'companyId') continue;
    const column = LICENSE_MAP[key];
    if (!column) { details[key] = value; continue; }
    columns[column] = DATE_COLUMNS.has(column) ? (value ? new Date(String(value)) : null) : (value === '' ? null : value);
  }
  if (typeof columns.stateCode === 'string') columns.stateCode = columns.stateCode.toUpperCase();
  return { columns, details };
}

export function toLicenseDTO(l: any) {
  return {
    ...(l.details ?? {}),
    id: l.id,
    contactId: l.contactId,
    state: l.stateCode,
    nmlsLicenseNumber: l.licenseNumber,
    licenseType: l.licenseType,
    licenseStatus: l.status,
    licenseEffectiveDate: l.effectiveOn?.toISOString() ?? null,
    licenseExpirationDate: l.expiresOn?.toISOString() ?? null,
    lastVerifiedDate: l.lastVerifiedOn?.toISOString() ?? null,
    verificationSource: l.verificationSource,
  };
}
```

### 5.4.3 Routing rules — `backend/src/liveagent/routing.ts`
Pure eligibility logic (LA-403) plus one DB query. Phase 1 uses it to pick callback owners (§5.9). Phase 2 uses it to decide FS PBX queue membership.
```ts
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { cityKey } from './normalize.js';
import { PERSON_TYPES } from './contact-dto.js';

export interface PropertyLocation { zip: string; stateCode: string; city?: string | null; specialty?: string | null }

export async function eligibleContacts(tenantId: string, loc: PropertyLocation, now = new Date()) {
  if (!isDatabaseEnabled()) return [];
  const areaMatch: any[] = [{ serviceZips: { has: loc.zip } }];
  if (loc.city) areaMatch.push({ serviceCities: { has: cityKey(loc.city, loc.stateCode) } });

  return prisma.contact.findMany({
    where: {
      tenantId,
      type: { in: [...PERSON_TYPES] },
      routable: true,
      status: 'active',
      extension: { not: null },
      ...(loc.specialty ? { specialtyTags: { has: loc.specialty } } : {}),
      licenses: {
        some: {
          stateCode: loc.stateCode,
          status: 'approved',
          OR: [{ expiresOn: null }, { expiresOn: { gt: now } }],
        },
      },
      AND: [
        { OR: areaMatch },
        { nmlsStatus: { notIn: ['failed', 'expired'] } },   // column is NOT NULL, so notIn is safe
      ],
    },
    include: { staffUser: { select: { id: true, active: true, presence: true } } },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
  });
}
```

### 5.4.4 Directory service — `backend/src/liveagent/directory.ts`
Wraps writes so validation, the sync outbox (LA-405) and the audit (NF-4) always happen together.
```ts
import { prisma } from '../services/database.js';
import { HttpError } from './errors.js';
import { fromDto, licenseFromDto, routableBlockers } from './contact-dto.js';
import { cityKey, US_STATES } from './normalize.js';

const ROUTING_COLUMNS = ['routable', 'extension', 'status', 'serviceZips', 'serviceCities', 'specialtyTags', 'type'];

export interface RoutingInput {
  routable?: boolean; extension?: string | null; serviceZips?: string[];
  serviceCities?: { city: string; state: string }[]; specialtyTags?: string[];
}

function routingColumns(r: RoutingInput | undefined) {
  if (!r) return {};
  const out: Record<string, unknown> = {};
  if (r.routable !== undefined) out.routable = r.routable;
  if (r.extension !== undefined) out.extension = r.extension || null;
  if (r.serviceZips) out.serviceZips = [...new Set(r.serviceZips)].sort();
  if (r.serviceCities) {
    for (const c of r.serviceCities) if (!US_STATES.has(c.state.toUpperCase())) throw new HttpError(400, `Unknown state ${c.state}`);
    out.serviceCities = [...new Set(r.serviceCities.map((c) => cityKey(c.city, c.state)))].sort();
  }
  if (r.specialtyTags) out.specialtyTags = [...new Set(r.specialtyTags.map((t) => t.trim()).filter(Boolean))];
  return out;
}

function diff(before: any, after: any, keys: string[]) {
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const k of keys) {
    if (JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k])) changes[k] = { from: before?.[k] ?? null, to: after?.[k] ?? null };
  }
  return changes;
}

async function assertRoutable(tx: any, contactId: string) {
  const c = await tx.contact.findUnique({ where: { id: contactId }, include: { licenses: true } });
  if (c?.routable) {
    const blockers = routableBlockers(c, c.licenses);
    if (blockers.length) throw new HttpError(422, `Cannot make this contact routable: ${blockers.join('; ')}`, { routable: blockers.join('; ') });
  }
  return c;
}

async function assertParents(tx: any, tenantId: string, columns: Record<string, unknown>) {
  for (const [col, type] of [['companyId', 'COMPANY'], ['branchId', 'BRANCH']] as const) {
    const id = columns[col];
    if (!id) continue;
    const parent = await tx.contact.findFirst({ where: { id: String(id), tenantId, type }, select: { id: true } });
    if (!parent) throw new HttpError(400, `${col} does not refer to a ${type.toLowerCase()} in this directory`, { [col]: 'Not found' });
  }
}

export async function createContact(tenantId: string, actorUserId: string, input: { type: string; data: Record<string, unknown>; routing?: RoutingInput }) {
  const { columns, details } = fromDto(input.type, input.data);
  return prisma.$transaction(async (tx: any) => {
    await assertParents(tx, tenantId, columns);
    const created = await tx.contact.create({
      data: { tenantId, type: input.type, ...columns, ...routingColumns(input.routing), details },
    });
    const checked = await assertRoutable(tx, created.id);
    await tx.directoryAudit.create({ data: { tenantId, contactId: created.id, actorUserId, action: 'create', changes: { created: true } } });
    if (checked?.routable || checked?.extension) {
      await tx.directorySyncJob.create({ data: { tenantId, contactId: created.id, reason: 'created' } });
    }
    return created.id;
  });
}

export async function updateContact(tenantId: string, actorUserId: string, id: string, input: { data?: Record<string, unknown>; routing?: RoutingInput }) {
  return prisma.$transaction(async (tx: any) => {
    const before = await tx.contact.findFirst({ where: { id, tenantId } });
    if (!before) throw new HttpError(404, 'Not found');
    const { columns, details } = input.data ? fromDto(before.type, input.data, before.details) : { columns: {}, details: before.details };
    await assertParents(tx, tenantId, columns);
    const after = await tx.contact.update({ where: { id }, data: { ...columns, ...routingColumns(input.routing), details } });
    await assertRoutable(tx, id);
    const changes = diff(before, after, [...Object.keys(columns), ...ROUTING_COLUMNS]);
    if (Object.keys(changes).length) {
      await tx.directoryAudit.create({ data: { tenantId, contactId: id, actorUserId, action: 'update', changes } });
    }
    if (ROUTING_COLUMNS.some((k) => k in changes) || 'nmlsId' in changes) {
      await tx.directorySyncJob.create({ data: { tenantId, contactId: id, reason: after.routable ? 'updated' : 'deactivated' } });
    }
    return id;
  });
}

export async function deactivateContact(tenantId: string, actorUserId: string, id: string) {
  return prisma.$transaction(async (tx: any) => {
    const before = await tx.contact.findFirst({ where: { id, tenantId } });
    if (!before) throw new HttpError(404, 'Not found');
    await tx.contact.update({ where: { id }, data: { status: 'inactive', routable: false } });
    await tx.staffUser.updateMany({ where: { contactId: id }, data: { active: false } });
    await tx.directoryAudit.create({ data: { tenantId, contactId: id, actorUserId, action: 'delete', changes: { status: { from: before.status, to: 'inactive' } } } });
    await tx.directorySyncJob.create({ data: { tenantId, contactId: id, reason: 'deactivated' } });
  });
}

export async function upsertLicense(tenantId: string, actorUserId: string, contactId: string, licenseId: string | null, input: Record<string, unknown>) {
  return prisma.$transaction(async (tx: any) => {
    const contact = await tx.contact.findFirst({ where: { id: contactId, tenantId }, select: { id: true } });
    if (!contact) throw new HttpError(404, 'Not found');
    let license;
    if (licenseId) {
      const existing = await tx.contactLicense.findFirst({ where: { id: licenseId, contactId } });
      if (!existing) throw new HttpError(404, 'Not found');
      const { columns, details } = licenseFromDto(input, existing.details);
      license = await tx.contactLicense.update({ where: { id: licenseId }, data: { ...columns, details } });
    } else {
      const { columns, details } = licenseFromDto(input);
      if (typeof columns.stateCode !== 'string' || !US_STATES.has(columns.stateCode)) throw new HttpError(400, 'A valid state is required', { state: 'Required' });
      license = await tx.contactLicense.create({ data: { contactId, ...columns, details } });
    }
    // A licence change can make a routable contact ineligible -> drop routable instead of failing (LA-409 spirit)
    const c = await tx.contact.findUnique({ where: { id: contactId }, include: { licenses: true } });
    if (c.routable && routableBlockers(c, c.licenses).length) {
      await tx.contact.update({ where: { id: contactId }, data: { routable: false } });
    }
    await tx.directoryAudit.create({ data: { tenantId, contactId, actorUserId, action: licenseId ? 'license_update' : 'license_add', changes: { licenseId: license.id, state: license.stateCode } } });
    await tx.directorySyncJob.create({ data: { tenantId, contactId, reason: 'license_changed' } });
    return license;
  });
}

export async function deleteLicense(tenantId: string, actorUserId: string, contactId: string, licenseId: string) {
  return prisma.$transaction(async (tx: any) => {
    const l = await tx.contactLicense.findFirst({ where: { id: licenseId, contact: { id: contactId, tenantId } } });
    if (!l) throw new HttpError(404, 'Not found');
    await tx.contactLicense.delete({ where: { id: licenseId } });
    const c = await tx.contact.findUnique({ where: { id: contactId }, include: { licenses: true } });
    if (c.routable && routableBlockers(c, c.licenses).length) await tx.contact.update({ where: { id: contactId }, data: { routable: false } });
    await tx.directoryAudit.create({ data: { tenantId, contactId, actorUserId, action: 'license_delete', changes: { state: l.stateCode } } });
    await tx.directorySyncJob.create({ data: { tenantId, contactId, reason: 'license_changed' } });
  });
}
```

### 5.4.5 Routes — `backend/src/routes/liveagent/contacts.ts`
```ts
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../services/database.js';
import { requireRole, MANAGE_DIRECTORY } from '../../liveagent/auth.js';
import { HttpError, zodFields } from '../../liveagent/errors.js';
import { toContactDTO, toLicenseDTO } from '../../liveagent/contact-dto.js';
import { createContact, updateContact, deactivateContact, upsertLicense, deleteLicense } from '../../liveagent/directory.js';
import { normPhone } from '../../liveagent/normalize.js';

const router = Router();
const TYPES = ['LOAN_OFFICER', 'PROCESSOR', 'UNDERWRITER', 'SME', 'BRANCH', 'COMPANY', 'INTERNAL'] as const;

const Routing = z.object({
  routable: z.boolean().optional(),
  extension: z.string().regex(/^\d{2,7}$/, 'Digits only (2–7)').nullable().optional(),
  serviceZips: z.array(z.string().regex(/^\d{5}$/, '5-digit ZIP')).max(1000).optional(),
  serviceCities: z.array(z.object({ city: z.string().min(1).max(80), state: z.string().length(2) })).max(300).optional(),
  specialtyTags: z.array(z.string().min(1).max(40)).max(30).optional(),
}).strict();
const CreateBody = z.object({ type: z.enum(TYPES), data: z.record(z.string(), z.unknown()), routing: Routing.optional() });
const UpdateBody = z.object({ data: z.record(z.string(), z.unknown()).optional(), routing: Routing.optional() });
const LicenseBody = z.record(z.string(), z.unknown());

const INCLUDE = {
  licenses: true,
  company: { select: { orgName: true } },
  branch: { select: { orgName: true } },
  staffUser: { select: { id: true } },
};

async function countsFor(tenantId: string, rows: any[]) {
  const orgIds = rows.filter((r) => r.type === 'BRANCH' || r.type === 'COMPANY').map((r) => r.id);
  if (!orgIds.length) return new Map<string, { mloCount: number; branchCount?: number }>();
  const people = await prisma.contact.findMany({
    where: { tenantId, status: { not: 'inactive' }, OR: [{ companyId: { in: orgIds } }, { branchId: { in: orgIds } }] },
    select: { type: true, companyId: true, branchId: true },
  });
  const map = new Map<string, { mloCount: number; branchCount?: number }>();
  for (const id of orgIds) map.set(id, { mloCount: 0, branchCount: 0 });
  for (const p of people) {
    if (p.type === 'BRANCH') { if (p.companyId && map.has(p.companyId)) map.get(p.companyId)!.branchCount! += 1; continue; }
    for (const id of [p.companyId, p.branchId]) if (id && map.has(id)) map.get(id)!.mloCount += 1;
  }
  return map;
}

router.get('/', async (req: Request, res: Response): Promise<void> => {
  const tenantId = req.staff!.tenantId;
  const types = String(req.query.type || '').split(',').filter((t) => (TYPES as readonly string[]).includes(t));
  const q = String(req.query.q || '').trim().slice(0, 100);
  const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 500);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const where: any = { tenantId, status: { not: 'inactive' } };
  if (types.length) where.type = { in: types };
  if (req.query.routable === 'true') where.routable = true;
  if (q) {
    const phone = normPhone(q);
    where.OR = [
      { firstName: { contains: q, mode: 'insensitive' } },
      { lastName: { contains: q, mode: 'insensitive' } },
      { orgName: { contains: q, mode: 'insensitive' } },
      { email: { contains: q.toLowerCase() } },
      { nmlsId: { contains: q } },
      ...(phone && phone.length >= 4 ? [{ phone: { contains: phone } }, { mobilePhone: { contains: phone } }] : []),
    ];
  }
  const [rows, total] = await Promise.all([
    prisma.contact.findMany({ where, include: INCLUDE, orderBy: [{ type: 'asc' }, { lastName: 'asc' }, { orgName: 'asc' }], take: limit, skip: offset }),
    prisma.contact.count({ where }),
  ]);
  const counts = await countsFor(tenantId, rows);
  res.json({ items: rows.map((r: any) => toContactDTO(r, counts.get(r.id) ?? {})), total });
});

router.get('/lookup', async (req: Request, res: Response): Promise<void> => {
  const phone = normPhone(req.query.phone);
  if (!phone || phone.length !== 10) { res.status(400).json({ error: 'A 10-digit phone number is required' }); return; }
  const tenantId = req.staff!.tenantId;
  const contact = await prisma.contact.findFirst({
    where: { tenantId, status: { not: 'inactive' }, OR: [{ phone }, { mobilePhone: phone }] },
    select: { id: true, type: true, firstName: true, lastName: true, orgName: true },
  });
  // Prospects: users.phone is free-form, so compare digits in SQL. Tenant-scoped via applications.
  const prospects = await prisma.$queryRaw<{ application_id: string; name: string | null }[]>`
    SELECT a.id AS application_id, COALESCE(u.preferred_name, u.legal_name) AS name
      FROM users u JOIN applications a ON a.user_id = u.id
     WHERE a.tenant_id = ${tenantId}
       AND right(regexp_replace(COALESCE(u.phone, ''), '\\D', '', 'g'), 10) = ${phone}
     ORDER BY a.created_at DESC LIMIT 1`;
  const p = prospects[0];
  res.json({
    match: contact ? { contactId: contact.id, type: contact.type, displayName: [contact.firstName, contact.lastName].filter(Boolean).join(' ') || contact.orgName } : null,
    prospect: p ? { applicationId: p.application_id, displayName: p.name ? p.name.split(' ')[0] : 'Customer' } : null,
  });
});

router.get('/:id', async (req: Request, res: Response): Promise<void> => {
  const row = await prisma.contact.findFirst({ where: { id: String(req.params.id), tenantId: req.staff!.tenantId }, include: INCLUDE });
  if (!row) throw new HttpError(404, 'Not found');
  const counts = await countsFor(req.staff!.tenantId, [row]);
  res.json(toContactDTO(row, counts.get(row.id) ?? {}));
});

router.post('/', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const parsed = CreateBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid contact', zodFields(parsed.error.issues));
  const id = await createContact(req.staff!.tenantId, req.staff!.id, parsed.data as any);
  const row = await prisma.contact.findUnique({ where: { id }, include: INCLUDE });
  res.status(201).json(toContactDTO(row));
});

router.patch('/:id', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const parsed = UpdateBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid contact', zodFields(parsed.error.issues));
  const id = await updateContact(req.staff!.tenantId, req.staff!.id, String(req.params.id), parsed.data as any);
  const row = await prisma.contact.findUnique({ where: { id }, include: INCLUDE });
  res.json(toContactDTO(row));
});

router.delete('/:id', requireRole('ADMIN'), async (req: Request, res: Response): Promise<void> => {
  await deactivateContact(req.staff!.tenantId, req.staff!.id, String(req.params.id));
  res.status(204).end();
});

router.post('/:id/licenses', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const parsed = LicenseBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid licence');
  const l = await upsertLicense(req.staff!.tenantId, req.staff!.id, String(req.params.id), null, parsed.data);
  res.status(201).json(toLicenseDTO(l));
});

router.patch('/:id/licenses/:licenseId', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  const parsed = LicenseBody.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid licence');
  const l = await upsertLicense(req.staff!.tenantId, req.staff!.id, String(req.params.id), String(req.params.licenseId), parsed.data);
  res.json(toLicenseDTO(l));
});

router.delete('/:id/licenses/:licenseId', requireRole(...MANAGE_DIRECTORY), async (req: Request, res: Response): Promise<void> => {
  await deleteLicense(req.staff!.tenantId, req.staff!.id, String(req.params.id), String(req.params.licenseId));
  res.status(204).end();
});

export default router;
```
Route order matters: `/lookup` is declared before `/:id`.

### 5.4.6 Optional: staff accounts from the directory
If admins should create logins in the UI instead of the CLI script, add `POST /api/la/contacts/:id/staff-user { email, role, temporaryPassword }` (ADMIN only) using the same hashing as `create-staff-user.ts`. Not required for R1 acceptance.

### Tasks
- [x] `normalize.ts`, `contact-dto.ts`, `routing.ts`, `directory.ts`, `routes/liveagent/contacts.ts`
- [x] Tests (`src/__tests__/liveagent-directory.test.ts`, registered in `run-all-tests.ts`): — done as `liveagent-unit.test.ts` (pure) + `liveagent-db.test.ts` (real Postgres)
  - routable without extension → 422 listing "No FS PBX extension"
  - routable without approved licence → 422
  - licence set to `expired` on a routable contact → contact becomes non-routable + sync job created
  - `eligibleContacts` matches by ZIP, by city, excludes other-state licence, expired licence, failed NMLS, wrong specialty
  - duplicate extension in the same tenant → 409; same extension in another tenant → allowed
  - tenant A cannot read/update tenant B's contact (404)
  - every write creates a `directory_audit` row

---

## 5.5 Presence — intent (LA-103, LA-104 partial)

Phase 1 records what the user asks for. Phase 2 (§6.3) writes it through to FS PBX and fills `live` / `mismatch`. The response shape is final now, so WarpMeUI doesn't change later.

### `backend/src/liveagent/presence.ts`
```ts
import { prisma } from '../services/database.js';
import { publishLiveEvent } from './live-events.js';

export type Presence = 'AVAILABLE' | 'AWAY' | 'OFFLINE';

export async function getPresenceDTO(staffUserId: string) {
  const u = await prisma.staffUser.findUnique({ where: { id: staffUserId }, select: { presence: true } });
  // Phase 2: const live = await readLiveAgentState(staffUserId)  (§6.3)
  return { requested: (u?.presence ?? 'OFFLINE') as Presence, live: null, mismatch: false, mismatchReason: null };
}

export async function setPresence(staffUserId: string, tenantId: string, status: Presence) {
  await prisma.staffUser.update({ where: { id: staffUserId }, data: { presence: status, presenceUpdatedAt: new Date() } });
  // Phase 2: await writeFsPbxAgentStatus(staffUserId, status)  (§6.3)
  const dto = await getPresenceDTO(staffUserId);
  await publishLiveEvent({ type: 'presence.changed', tenantId, audience: [staffUserId], data: dto });
  return dto;
}
```

### `backend/src/routes/liveagent/presence.ts`
```ts
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getPresenceDTO, setPresence } from '../../liveagent/presence.js';
import { HttpError } from '../../liveagent/errors.js';

const router = Router();
const Body = z.object({ status: z.enum(['AVAILABLE', 'AWAY', 'OFFLINE']) });

router.get('/', async (req: Request, res: Response): Promise<void> => {
  res.json(await getPresenceDTO(req.staff!.id));
});

router.patch('/', async (req: Request, res: Response): Promise<void> => {
  const parsed = Body.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'status must be AVAILABLE, AWAY or OFFLINE');
  res.json(await setPresence(req.staff!.id, req.staff!.tenantId, parsed.data.status));
});

export default router;
```

**Important for Phase 1 testing:** until Phase 2, FS PBX doesn't know about this toggle. An officer who sets "Away" in the UI may still be rung by FS PBX. The transfer card audience (§5.8) *does* respect the toggle. WarpMeUI shows a hint about this (its plan §1.6).

---

## 5.6 Live events across processes (LISTEN/NOTIFY + SSE)

### 5.6.1 `backend/src/liveagent/live-events.ts` (used by both processes)
```ts
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { safeErrorMessage } from '../utils/security.js';

export const LIVE_CHANNEL = 'liveagent_events';
const MAX_PAYLOAD = 7_500;   // Postgres NOTIFY limit is 8000 bytes

export interface LiveEnvelope {
  type: 'transfer.ringing' | 'transfer.appended' | 'transfer.cleared' | 'notification.created'
      | 'presence.changed' | 'call.incoming' | 'call.ended';
  tenantId: string;
  audience: string[];        // staffUserIds
  data: unknown;             // exactly what the browser receives (§4.7)
}

export async function publishLiveEvent(evt: LiveEnvelope): Promise<void> {
  if (!isDatabaseEnabled() || !evt.audience.length) return;
  const payload = JSON.stringify(evt);
  if (Buffer.byteLength(payload) > MAX_PAYLOAD) {
    console.warn(`[live-events]: ${evt.type} payload too large (${Buffer.byteLength(payload)} bytes); dropped`);
    return;
  }
  try {
    await prisma.$executeRaw`SELECT pg_notify(${LIVE_CHANNEL}, ${payload})`;
  } catch (e) {
    console.warn('[live-events]: publish failed:', safeErrorMessage(e));
  }
}
```
Sizes: the card recap is capped at 600 chars and appended text at 300 chars (§5.8.1). An audience of up to ~100 UUIDs fits.

### 5.6.2 `backend/src/liveagent/sse-hub.ts` (API process only)
```ts
import pkg from 'pg';
import type { Response } from 'express';
import { LIVE_CHANNEL, type LiveEnvelope } from './live-events.js';
import { safeErrorMessage } from '../utils/security.js';

const { Client } = pkg;
interface Conn { res: Response; tenantId: string }
const conns = new Map<string, Set<Conn>>();   // staffUserId -> open streams

export function addConnection(staffUserId: string, tenantId: string, res: Response): () => void {
  const conn: Conn = { res, tenantId };
  let set = conns.get(staffUserId);
  if (!set) { set = new Set(); conns.set(staffUserId, set); }
  set.add(conn);
  return () => {
    set!.delete(conn);
    if (!set!.size) conns.delete(staffUserId);
  };
}

export function sendTo(staffUserId: string, tenantId: string, type: string, data: unknown): void {
  const set = conns.get(staffUserId);
  if (!set) return;
  const frame = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of set) {
    if (c.tenantId !== tenantId) continue;
    try { c.res.write(frame); } catch { /* closed; cleanup happens on 'close' */ }
  }
}

function dispatch(raw: string): void {
  let evt: LiveEnvelope;
  try { evt = JSON.parse(raw); } catch { return; }
  for (const id of evt.audience) sendTo(id, evt.tenantId, evt.type, evt.data);
}

let started = false;
export function startLiveEventListener(): void {
  if (started || !process.env.DATABASE_URL) return;
  started = true;
  let delay = 1_000;
  const connect = async () => {
    const client = new Client({ connectionString: process.env.DATABASE_URL });
    const retry = () => {
      client.removeAllListeners();
      client.end().catch(() => undefined);
      setTimeout(connect, delay);
      delay = Math.min(delay * 2, 30_000);
    };
    client.on('error', (e) => { console.warn('[sse-hub]: listener error:', safeErrorMessage(e)); retry(); });
    client.on('end', retry);
    client.on('notification', (msg) => { if (msg.channel === LIVE_CHANNEL && msg.payload) dispatch(msg.payload); });
    try {
      await client.connect();
      await client.query(`LISTEN ${LIVE_CHANNEL}`);
      delay = 1_000;
      console.log('[sse-hub]: listening for live events');
    } catch (e) {
      console.warn('[sse-hub]: connect failed:', safeErrorMessage(e));
      retry();
    }
  };
  void connect();
}

export const connectionCount = (): number => [...conns.values()].reduce((n, s) => n + s.size, 0);
```
Multiple API instances each LISTEN and each deliver to their own connections, so this scales horizontally without changes.

### 5.6.3 `backend/src/routes/liveagent/events.ts`
```ts
import { Router } from 'express';
import type { Request, Response } from 'express';
import { addConnection } from '../../liveagent/sse-hub.js';

const router = Router();

router.get('/', (req: Request, res: Response): void => {
  const { id, tenantId } = req.staff!;
  res.status(200).set({
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',          // nginx: don't buffer
  });
  res.flushHeaders();
  res.write(`retry: 3000\n\n`);
  res.write(`event: hello\ndata: ${JSON.stringify({ staffUserId: id, serverTime: new Date().toISOString() })}\n\n`);

  const remove = addConnection(id, tenantId, res);
  const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* noop */ } }, 25_000);
  req.on('close', () => { clearInterval(ping); remove(); });
});

export default router;
```
The global middleware in `index.ts` sets `Cache-Control: no-store`; the SSE route overrides it, which is fine.

### 5.6.4 Start the listener — `backend/src/index.ts`
Inside the existing `app.listen(PORT, async () => { ... })` callback:
```ts
import { startLiveEventListener } from './liveagent/sse-hub.js';
import { liveAgentEnabled } from './liveagent/config.js';
// ...
if (liveAgentEnabled()) startLiveEventListener();
```
Also add to the `/api/health` services object: `liveAgentEvents: liveAgentEnabled()`.

### Tasks
- [x] `live-events.ts`, `sse-hub.ts`, `routes/liveagent/events.ts`, listener start
- [x] Manual test: `curl -N -H "Authorization: Bearer <token>" localhost:3001/api/la/events`, then in another shell `npx tsx -e "import('./src/liveagent/live-events.js').then(m=>m.publishLiveEvent({type:'presence.changed',tenantId:'<t>',audience:['<id>'],data:{hello:1}}))"` → frame arrives; a user of another tenant receives nothing — automated in `liveagent-db.test.ts` (SSE section)

---

## 5.7 Notifications (LA-605)

### 5.7.1 `backend/src/liveagent/notifications.ts`
```ts
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { publishLiveEvent } from './live-events.js';
import { complianceFilter } from './compliance.js';
import { safeErrorMessage } from '../utils/security.js';

export type NotificationType = 'TRANSFER_CONNECTED' | 'TRANSFER_MISSED' | 'CALLBACK_BOOKED' | 'PREQUAL_COMPLETED' | 'MISSED_CALL' | 'SYSTEM_ALERT';

const CATEGORY: Record<NotificationType, 'transfer' | 'scheduling' | 'calls' | 'other'> = {
  TRANSFER_CONNECTED: 'transfer', TRANSFER_MISSED: 'transfer', CALLBACK_BOOKED: 'scheduling',
  PREQUAL_COMPLETED: 'other', MISSED_CALL: 'calls', SYSTEM_ALERT: 'other',
};

export function toNotificationDTO(n: any) {
  return {
    id: n.id, type: n.type, category: CATEGORY[n.type as NotificationType] ?? 'other',
    title: n.title, message: n.message, isRead: n.isRead, createdAt: n.createdAt.toISOString(),
    related: n.relatedEntityType && n.relatedEntityId ? { type: n.relatedEntityType, id: n.relatedEntityId } : null,
  };
}

export async function notify(input: {
  tenantId: string; staffUserIds: string[]; type: NotificationType; title: string; message: string;
  related?: { type: string; id: string };
}): Promise<void> {
  if (!isDatabaseEnabled() || !input.staffUserIds.length) return;
  try {
    const ids = [...new Set(input.staffUserIds)];
    const rows = await prisma.notification.createManyAndReturn({
      data: ids.map((staffUserId) => ({
        tenantId: input.tenantId, staffUserId, type: input.type,
        title: complianceFilter(input.title, 120), message: complianceFilter(input.message, 500),
        ...(input.related ? { relatedEntityType: input.related.type, relatedEntityId: input.related.id } : {}),
      })),
    });
    for (const row of rows) {
      await publishLiveEvent({ type: 'notification.created', tenantId: input.tenantId, audience: [row.staffUserId], data: { notification: toNotificationDTO(row) } });
    }
  } catch (e) {
    console.warn('[notify]: failed:', safeErrorMessage(e));   // never break the caller's flow
  }
}
```

### 5.7.2 `backend/src/routes/liveagent/notifications.ts`
```ts
import { Router } from 'express';
import type { Request, Response } from 'express';
import { prisma } from '../../services/database.js';
import { toNotificationDTO } from '../../liveagent/notifications.js';

const router = Router();

router.get('/', async (req: Request, res: Response): Promise<void> => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const before = req.query.before ? new Date(String(req.query.before)) : null;
  const rows = await prisma.notification.findMany({
    where: {
      staffUserId: req.staff!.id,
      ...(req.query.unread === 'true' ? { isRead: false } : {}),
      ...(before && !isNaN(before.getTime()) ? { createdAt: { lt: before } } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  res.json({ items: page.map(toNotificationDTO), nextBefore: rows.length > limit ? page[page.length - 1].createdAt.toISOString() : null });
});

router.get('/unread-count', async (req: Request, res: Response): Promise<void> => {
  res.json({ count: await prisma.notification.count({ where: { staffUserId: req.staff!.id, isRead: false } }) });
});

router.patch('/read-all', async (req: Request, res: Response): Promise<void> => {
  const r = await prisma.notification.updateMany({ where: { staffUserId: req.staff!.id, isRead: false }, data: { isRead: true } });
  res.json({ ok: true, updated: r.count });
});

router.patch('/:id/read', async (req: Request, res: Response): Promise<void> => {
  await prisma.notification.updateMany({ where: { id: String(req.params.id), staffUserId: req.staff!.id }, data: { isRead: true } });
  res.json({ ok: true });
});

export default router;
```
`/read-all` is declared before `/:id/read`.

### Notification content (all pass through `complianceFilter`)
| Type | Title | Message | Related |
|---|---|---|---|
| `TRANSFER_CONNECTED` | `Connected with {first}` | `{Product} · {City, ST} — Ailana transfer` | transfer |
| `TRANSFER_MISSED` | `Missed Ailana transfer` | `{first} · {Product} · {City, ST}. Ailana is booking a callback.` | transfer |
| `CALLBACK_BOOKED` | `Callback booked — {first}` | `{Weekday Mon D, h:mm A TZ} · {Product} · {ST}. Confirmation {code}` | appointment |
| `PREQUAL_COMPLETED` | `Pre-qualification completed` | `{first} · {Product} · {ST}. Letter sent.` | application |

---

## 5.8 Stage 6 — transfer card, logging, LA-207/208/211 (agent side)

Everything hooks into the **existing** `performMloTransfer()` in `agent.ts`. Nothing replaces it. All hooks:
- run only when `liveAgentEnabled()` and `isDatabaseEnabled()`;
- are fire-and-forget (`void x.catch(...)`) on the call path, so they never delay dialing (NF-5);
- are wrapped so a failure is logged and ignored.

### 5.8.1 Compliance filter — `backend/src/liveagent/compliance.ts`
```ts
// Drops any clause that mentions money-cost terms, credit, identity numbers or a street address.
const RESTRICTED: RegExp[] = [
  /\b(rate|rates|apr|interest|points?|payment|payments|monthly|emi|credit|fico|score|scores|ssn|social security|dob|date of birth|approved|approval|denied|qualif(y|ied|ies) for)\b/i,
  /\d+(\.\d+)?\s?%/,                                  // any percentage (rates); down payment % is added by code, not from text
  /\b\d{3}-?\d{2}-?\d{4}\b/,                          // SSN-like
  /\b\d{1,6}\s+[A-Za-z0-9.' ]{2,40}\s(st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|boulevard|ct|court|way|pl|place|cir|circle|pkwy|parkway|hwy|highway)\b/i,
];

export function complianceFilter(text: string, maxLen = 600): string {
  const clauses = String(text || '').replace(/\s+/g, ' ').split(/(?<=[.!?;])\s+|,\s+(?=and\b|but\b)/i);
  const kept = clauses.filter((c) => c.trim() && !RESTRICTED.some((r) => r.test(c)));
  const out = kept.join(' ').trim();
  return out.length > maxLen ? `${out.slice(0, maxLen - 1).trimEnd()}…` : out;
}
```
"Approved/denied" is filtered too (LA-704 spirit, acceptance criterion 10).

### 5.8.2 Recap and card — `backend/src/liveagent/recap.ts`
```ts
import type { BorrowerProfile } from '../prompts/layer3-context.js';
import { lookupZipData } from '../utils/zip-lookup.js';
import { complianceFilter } from './compliance.js';

export interface TransferCard {
  transferId: string; firstName: string; product: string; cityState: string; recap: string;
  callbackLastFour: string | null; queueName: string | null; specialistTitle: string;
}

const PRODUCT: Record<string, string> = {
  'TT-PUR': 'Purchase', 'TT-REF': 'Refinance', 'TT-HEL': 'HELOC', 'TT-HEQ': 'Home equity',
  'TT-CON': 'Construction', 'TT-HECM': 'Reverse mortgage',
};
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

export function firstNameOf(p: BorrowerProfile): string {
  const raw = (p.borrower_name || p.legal_name || '').trim();
  const first = raw.split(/\s+/)[0] ?? '';
  return /^[A-Za-z][A-Za-z'-]{0,30}$/.test(first) ? first[0]!.toUpperCase() + first.slice(1) : 'Customer';
}

export function cityStateOf(p: BorrowerProfile, zip: string, stateCode: string | null): string {
  const said = complianceFilter(p.pre_stated_location || '', 60);   // city/state the prospect volunteered
  if (said) return said;
  const z = lookupZipData(zip);
  if (z.city && (z.state || stateCode)) return `${z.city}, ${z.state || stateCode}`;
  return stateCode || 'Unknown';
}

export function buildRecap(p: BorrowerProfile): string {
  const parts: string[] = [];
  const t = p.transaction_type;
  if (t === 'TT-PUR' || !t) {
    let s = 'Looking to buy a home';
    if (p.target_price) s += ` around ${usd(p.target_price)}`;
    if (p.down_payment) {
      s += p.target_price && p.down_payment < p.target_price
        ? ` with about ${Math.round((p.down_payment / p.target_price) * 100)} percent down`
        : ` with about ${usd(p.down_payment)} down`;
    }
    parts.push(`${s}.`);
  } else if (t === 'TT-REF') parts.push('Looking to refinance their current mortgage.');
  else if (t === 'TT-HEL') parts.push('Interested in a home equity line of credit.');
  else if (t === 'TT-HEQ') parts.push('Interested in a home equity loan.');
  else parts.push('Interested in a mortgage.');

  if (p.property_type && p.property_type !== 'other') parts.push(`Property type: ${p.property_type.replace('_', '-')}.`);
  if (p.timeline) parts.push(`Timeline: ${p.timeline}.`);
  if (p.co_borrower === 'yes') parts.push('Applying with a co-borrower.');
  if (p.veteran_flagged) parts.push('Military or veteran.');
  if (p.mortgage_goal) parts.push(`Goal: ${p.mortgage_goal}.`);
  // Percent-down sentence is built by code above; filter the free-text parts only.
  const [first, ...rest] = parts;
  return [first, complianceFilter(rest.join(' '), 450)].filter(Boolean).join(' ').slice(0, 600);
}

export function buildTransferCard(args: {
  transferId: string; profile: BorrowerProfile; zip: string; stateCode: string | null;
  queueName: string | null; specialistTitle?: string;
}): TransferCard {
  const phone = String(args.profile.contact_mobile || '').replace(/\D/g, '');
  return {
    transferId: args.transferId,
    firstName: firstNameOf(args.profile),
    product: PRODUCT[args.profile.transaction_type || ''] ?? 'Mortgage',
    cityState: cityStateOf(args.profile, args.zip, args.stateCode),
    recap: buildRecap(args.profile),
    callbackLastFour: phone.length >= 4 ? phone.slice(-4) : null,
    queueName: args.queueName,
    specialistTitle: args.specialistTitle ?? 'loan officer',
  };
}
```
Note the one exception to the "no %" rule: the down-payment percentage. It's built by code from two numbers (matching the spec mockup "about 10% down"). It is never a rate and never comes from free text.

### 5.8.3 Transfer log — `backend/src/liveagent/transfer-log.ts`
```ts
import { randomUUID } from 'node:crypto';
import type { BorrowerProfile } from '../prompts/layer3-context.js';
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { getQueueMembers } from '../services/freeswitch-esl.js';
import { safeErrorMessage } from '../utils/security.js';
import { liveAgentEnabled } from './config.js';
import { getDefaultTenantId } from './tenant.js';
import { publishLiveEvent } from './live-events.js';
import { buildTransferCard, type TransferCard } from './recap.js';
import { complianceFilter } from './compliance.js';
import { notify } from './notifications.js';

const RING_WINDOW_MS = Number(process.env.MLO_AGENT_ANSWER_TIMEOUT_SECONDS || 15) * 1000;
const on = () => liveAgentEnabled() && isDatabaseEnabled();

export interface TransferHandle {
  id: string;
  ready: Promise<void>;          // resolves when the row + audience exist
  tenantId: string | null;
  audience: string[];
  card: TransferCard | null;
}

export async function logNoAgents(args: { roomName: string; applicationId: string | null; queueExtension: string; queueName: string | null; stateCode: string | null }) {
  if (!on()) return;
  try {
    await prisma.mloTransfer.create({
      data: {
        ...(args.applicationId ? { applicationId: args.applicationId } : {}),
        tenantId: await getDefaultTenantId(), roomName: args.roomName, summary: '',
        queueExtension: args.queueExtension, queueName: args.queueName, stateCode: args.stateCode,
        outcome: 'no_agents', endedAt: new Date(),
      },
    });
  } catch (e) { console.warn('[transfer-log]: no_agents write failed:', safeErrorMessage(e)); }
}

/** Call right after transferRoomToMloQueue() resolves (the queue has answered and is ringing agents). */
export function beginRinging(args: {
  roomName: string; applicationId: string | null; profile: BorrowerProfile; zip: string;
  queueExtension: string; queueName: string | null; stateCode: string | null; specialistTitle?: string;
}): TransferHandle {
  const handle: TransferHandle = { id: randomUUID(), ready: Promise.resolve(), tenantId: null, audience: [], card: null };
  if (!on()) return handle;
  handle.ready = (async () => {
    const tenantId = await getDefaultTenantId();
    if (!tenantId) return;
    handle.tenantId = tenantId;
    const members = await getQueueMembers(args.queueExtension).catch(() => []);
    const extensions = [...new Set(members.map((m) => m.extension))];
    const staff = extensions.length
      ? await prisma.staffUser.findMany({
          where: { tenantId, active: true, presence: 'AVAILABLE', contact: { extension: { in: extensions }, status: 'active' } },
          select: { id: true },
        })
      : [];
    handle.audience = staff.map((s: { id: string }) => s.id);
    handle.card = buildTransferCard({
      transferId: handle.id, profile: args.profile, zip: args.zip, stateCode: args.stateCode,
      queueName: args.queueName, ...(args.specialistTitle ? { specialistTitle: args.specialistTitle } : {}),
    });
    const ringingAt = new Date();
    await prisma.mloTransfer.create({
      data: {
        id: handle.id,
        ...(args.applicationId ? { applicationId: args.applicationId } : {}),
        tenantId, roomName: args.roomName, summary: handle.card.recap,
        queueExtension: args.queueExtension, queueName: args.queueName, stateCode: args.stateCode,
        agentsRung: extensions, audienceStaffIds: handle.audience, ringingAt, outcome: 'ringing',
        card: handle.card as any,
      },
    });
    await publishLiveEvent({
      type: 'transfer.ringing', tenantId, audience: handle.audience,
      data: { transferId: handle.id, card: handle.card, expiresAt: ringingAt.getTime() + RING_WINDOW_MS },
    });
  })().catch((e) => console.warn('[transfer-log]: beginRinging failed:', safeErrorMessage(e)));
  return handle;
}

/** LA-208: customer said something new while it rings. */
export function appendStatement(h: TransferHandle | null, text: string): void {
  if (!h || !on()) return;
  const clean = complianceFilter(text, 300);
  if (!clean) return;
  void h.ready.then(async () => {
    if (!h.tenantId) return;
    await prisma.mloTransfer.update({ where: { id: h.id }, data: { appended: { push: clean } } });
    await publishLiveEvent({ type: 'transfer.appended', tenantId: h.tenantId, audience: h.audience, data: { transferId: h.id, text: clean } });
  }).catch((e) => console.warn('[transfer-log]: append failed:', safeErrorMessage(e)));
}

/** Human answered. Returns name + NMLS for the customer screen / introduction (LA-207). */
export async function markAnswered(h: TransferHandle | null, extension: string): Promise<{ agentName: string | null; agentNmls: string | null }> {
  const none = { agentName: null, agentNmls: null };
  if (!h || !on()) return none;
  try {
    await h.ready;
    if (!h.tenantId) return none;
    const contact = await prisma.contact.findFirst({
      where: { tenantId: h.tenantId, extension },
      select: { firstName: true, lastName: true, nmlsId: true, staffUser: { select: { id: true } } },
    });
    const agentName = contact ? [contact.firstName, contact.lastName].filter(Boolean).join(' ') || null : null;
    const answeredStaffUserId = contact?.staffUser?.id ?? null;
    await prisma.mloTransfer.update({
      where: { id: h.id },
      data: { outcome: 'connected', answeredAt: new Date(), agentExtension: extension, agentName, agentNmls: contact?.nmlsId ?? null, answeredStaffUserId },
    });
    await publishLiveEvent({ type: 'transfer.cleared', tenantId: h.tenantId, audience: h.audience, data: { transferId: h.id, reason: 'answered', answeredByStaffUserId: answeredStaffUserId } });
    if (answeredStaffUserId && h.card) {
      await notify({ tenantId: h.tenantId, staffUserIds: [answeredStaffUserId], type: 'TRANSFER_CONNECTED',
        title: `Connected with ${h.card.firstName}`, message: `${h.card.product} · ${h.card.cityState} — Ailana transfer`,
        related: { type: 'transfer', id: h.id } });
    }
    return { agentName, agentNmls: contact?.nmlsId ?? null };
  } catch (e) {
    console.warn('[transfer-log]: markAnswered failed:', safeErrorMessage(e));
    return none;
  }
}

/** Timeout, error, or customer left. */
export function markEnded(h: TransferHandle | null, reason: 'timeout' | 'error' | 'abandoned', detail?: string): void {
  if (!h || !on()) return;
  void h.ready.then(async () => {
    if (!h.tenantId) return;
    const row = await prisma.mloTransfer.findUnique({ where: { id: h.id }, select: { outcome: true } });
    if (!row || row.outcome !== 'ringing') return;               // already answered/ended
    await prisma.mloTransfer.update({ where: { id: h.id }, data: { outcome: reason, endedAt: new Date(), ...(detail ? { failureReason: detail.slice(0, 300) } : {}) } });
    await publishLiveEvent({ type: 'transfer.cleared', tenantId: h.tenantId, audience: h.audience, data: { transferId: h.id, reason, answeredByStaffUserId: null } });
    if (reason !== 'abandoned' && h.card) {
      await notify({ tenantId: h.tenantId, staffUserIds: h.audience, type: 'TRANSFER_MISSED', title: 'Missed Ailana transfer',
        message: `${h.card.firstName} · ${h.card.product} · ${h.card.cityState}. Ailana is booking a callback.`, related: { type: 'transfer', id: h.id } });
    }
  }).catch((e) => console.warn('[transfer-log]: markEnded failed:', safeErrorMessage(e)));
}

/** Connected call finished (for duration in the log). */
export function markCallFinished(h: TransferHandle | null): void {
  if (!h || !on()) return;
  void h.ready.then(() => prisma.mloTransfer.updateMany({ where: { id: h.id, endedAt: null }, data: { endedAt: new Date() } }))
    .catch(() => undefined);
}
```

### 5.8.4 Hooks in `backend/src/agent.ts`

Add near the other per-session state (beside `let mloTransferPending = false;`, ≈ L1794):
```ts
let activeTransferLog: import('./liveagent/transfer-log.js').TransferHandle | null = null;
let lastTransferLogId: string | null = null;   // used to link a later callback booking (§5.9)
```

Inside `performMloTransfer` (≈ L2040–2125):

```ts
// (A) after: const availability = await getStableQueueAvailability(queue.queueExtension);
if (!availability.available) {
  const { logNoAgents } = await import('./liveagent/transfer-log.js');
  void logNoAgents({ roomName: ctx.room.name || '', applicationId: contextManager.getApplicationId(),
    queueExtension: queue.queueExtension, queueName: queue.queueName, stateCode: queue.stateCode ?? null });
  // ...existing NO_AGENT_AVAILABLE throw stays as is
}

// (B) right after: const res = await transferRoomToMloQueue({...});
const tlog = await import('./liveagent/transfer-log.js');
activeTransferLog = tlog.beginRinging({
  roomName: ctx.room.name || '', applicationId: contextManager.getApplicationId(),
  profile: contextManager.getProfile(), zip: requestedZip,
  queueExtension: queue.queueExtension, queueName: queue.queueName, stateCode: queue.stateCode ?? null,
});
lastTransferLogId = activeTransferLog.id;
try {
  const ringing = new TextEncoder().encode(JSON.stringify({ message: 'SYSTEM_MLO_RINGING' }));
  await ctx.room.localParticipant?.publishData(ringing, { topic: 'lk-chat', reliable: true });
} catch { /* non-fatal */ }

// (C) when waitForQueueAgentAnswer returns null — before the existing QUEUE_AGENT_TIMEOUT throw:
tlog.markEnded(activeTransferLog, 'timeout', `no human answer for queue ${queue.queueExtension}`);
activeTransferLog = null;

// (D) when an agent answered — before building connectedPayload:
const { agentName, agentNmls } = await tlog.markAnswered(activeTransferLog, answeredAgent.extension);
// and add them to the existing payload:
//   message: 'SYSTEM_MLO_AGENT_CONNECTED', extension, queueName, queueNumber,
//   ...(agentName ? { agentName } : {}), ...(agentNmls ? { agentNmls } : {}),
// keep activeTransferLog until the call finishes (E)

// (E) in the catch block (≈ L2122), first line:
if (activeTransferLog) {
  const { markEnded } = await import('./liveagent/transfer-log.js');
  markEnded(activeTransferLog, 'error', safeErrorMessage(err));
  activeTransferLog = null;
}
```
Guard all of the above with `if (liveAgentEnabled())` (import from `./liveagent/config.js`). The functions also no-op internally, so a missed guard is harmless.

**LA-208 — appended statements.** In the `UserInputTranscribed` handler (≈ L2628), after the existing transcript handling:
```ts
if (ev.isFinal && ev.transcript?.trim() && activeTransferLog && mloTransferPending) {
  const { appendStatement } = await import('./liveagent/transfer-log.js');
  appendStatement(activeTransferLog, ev.transcript.trim());
}
```
Check: the customer microphone stays subscribed during the dial (existing log line "customer microphone remains subscribed"), but STT may be paused while `isHibernating`. If transcripts don't arrive during the ring, LA-208 needs STT kept running in that state. Verify in testing and note it in the Section 0 plan.

**Abandoned.** In `RoomEvent.ParticipantDisconnected` (≈ L3869), when the customer (identity `guest_*` / the user participant) leaves:
```ts
if (activeTransferLog) {
  const { markEnded, markCallFinished } = await import('./liveagent/transfer-log.js');
  markEnded(activeTransferLog, 'abandoned');     // no-op if already connected
  markCallFinished(activeTransferLog);           // sets endedAt for connected calls
  activeTransferLog = null;
}
```
Also call `markCallFinished` where the SIP participant (`sip-fspbx-*`) leaves after a connected call.

### 5.8.5 Customer screen states (LA-211) — `src/` (Next.js site)
Read `node_modules/next/dist/docs/` first (AGENTS.md: this Next.js version has breaking changes).

| Agent message (topic `lk-chat`) | State | Customer sees (no countdown, no wait-time promise) |
|---|---|---|
| `SYSTEM_MLO_RINGING` *(new)* | Ringing | "Connecting you with a loan officer" + "Ailana is staying with you." |
| `SYSTEM_MLO_AGENT_CONNECTED { agentName?, agentNmls? }` | Connected | "Connected with {agentName} · NMLS #{agentNmls}" (falls back to "Connected with your loan officer") |
| `SYSTEM_MLO_UNSUPPORTED { reason: 'no_agent_available' \| 'queue_timeout' }` | Callback being scheduled | "Let's schedule a callback" (existing scheduling UI opens) |
| booking confirmation (existing scheduler flow) | Callback booked | "Callback booked — {day, time} · Confirmation {code}". Verify the existing `google-calendar-scheduler.tsx` already shows this; add it only if missing |

Files:
- `src/components/floating-cta/mlo-detector.tsx`: handle `SYSTEM_MLO_RINGING`; pass `agentName` / `agentNmls` through.
- `src/components/floating-cta/loan-officer-queue.tsx`: in `LoanOfficerQueueUI`, change "Connecting to Loan Officer / You're in the queue..." to the wording above. "In the queue" implies a wait. `LoanOfficerLiveUI` shows the name/NMLS when present.
- Customer-facing wording must never mention rates, approval or credit (LA-704, criterion 10).

### 5.8.6 Transfers read API — `backend/src/routes/liveagent/transfers.ts`
```ts
import { Router } from 'express';
import type { Request, Response } from 'express';
import { prisma } from '../../services/database.js';
import { requireRole } from '../../liveagent/auth.js';

const router = Router();
const RING_WINDOW_MS = Number(process.env.MLO_AGENT_ANSWER_TIMEOUT_SECONDS || 15) * 1000;

function toTransferDTO(t: any) {
  return {
    id: t.id, roomName: t.roomName, queueExtension: t.queueExtension, queueName: t.queueName, stateCode: t.stateCode,
    outcome: t.outcome, agentsRung: t.agentsRung, answeredExtension: t.agentExtension, agentName: t.agentName, agentNmls: t.agentNmls,
    transferredAt: t.transferredAt.toISOString(), ringingAt: t.ringingAt?.toISOString() ?? null,
    answeredAt: t.answeredAt?.toISOString() ?? null, endedAt: t.endedAt?.toISOString() ?? null,
    secondsToAnswer: t.ringingAt && t.answeredAt ? Math.round((t.answeredAt - t.ringingAt) / 100) / 10 : null,
    failureReason: t.failureReason, card: t.card ?? null,
  };
}

router.get('/active', async (req: Request, res: Response): Promise<void> => {
  const since = new Date(Date.now() - RING_WINDOW_MS);
  const rows = await prisma.mloTransfer.findMany({
    where: { tenantId: req.staff!.tenantId, outcome: 'ringing', ringingAt: { gte: since }, audienceStaffIds: { has: req.staff!.id } },
    orderBy: { ringingAt: 'desc' },
  });
  res.json({ items: rows.map((t: any) => ({ transferId: t.id, card: t.card, appended: t.appended, expiresAt: t.ringingAt.getTime() + RING_WINDOW_MS })) });
});

router.get('/', requireRole('MANAGER', 'ADMIN'), async (req: Request, res: Response): Promise<void> => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
  const before = req.query.before ? new Date(String(req.query.before)) : null;
  const rows = await prisma.mloTransfer.findMany({
    where: { tenantId: req.staff!.tenantId, ...(before && !isNaN(before.getTime()) ? { transferredAt: { lt: before } } : {}) },
    orderBy: { transferredAt: 'desc' }, take: limit,
  });
  res.json({ items: rows.map(toTransferDTO) });
});

export default router;
```

### Tasks
- [x] `compliance.ts`, `recap.ts`, `transfer-log.ts`, `routes/liveagent/transfers.ts`
- [x] `agent.ts` hooks A–E, LA-208 hook, abandon hook (flag-guarded)
- [x] Customer UI states
- [ ] Sim: under simulation `isDatabaseEnabled()` is false, so the hooks no-op. Add a unit test that calls `buildTransferCard` with the Section 0 sim fixtures — card covered by `liveagent-recap.test.ts`; not yet run against the Section 0 sim fixtures
- [x] Tests (`liveagent-recap.test.ts`):
  - profile with `stated_credit_score: 720`, `mortgage_goal: "get my rate under 6%"`, `pre_stated_location: "123 Main Street"` → card contains no "720", "rate", "6%", "Main Street"
  - purchase 350,000 / 35,000 → "around $350,000 with about 10 percent down"
  - missing name → "Customer"; phone "(423) 555-4821" → `callbackLastFour: "4821"`
  - `complianceFilter("You're approved!")` → ""
- [x] Flag off: `npm test` unchanged — `liveagent-flag-off.test.ts`; the full `npm test` has unrelated failures with `SECTION_0_ENABLED=true` and in `section0-flag-off` (uncommitted prompt edits)

---

## 5.9 Callbacks and pre-qualification (LA-606, LA-605)

### 5.9.1 Who owns a callback — `backend/src/liveagent/assign.ts`
The calendar already identifies the officer: `calendarsForRoute()` returns calendars that can carry `loanOfficerEmail`, and the booking token carries `loanOfficerEmail` / `loanOfficerName`. So:
1. Staff user whose email (or linked contact's email) equals the booked calendar's `loanOfficerEmail`.
2. Otherwise, the least-loaded eligible officer from the directory (`eligibleContacts`) who has a staff login: fewest future CONFIRMED appointments, ties broken alphabetically.
3. Otherwise, all active MANAGER users of the tenant (they get the notification; `assigned_staff_user_id` stays null).

```ts
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { eligibleContacts } from './routing.js';

export async function resolveCallbackOwner(args: {
  tenantId: string; loanOfficerEmail?: string | null; zip: string; stateCode: string; city?: string | null;
}): Promise<{ ownerId: string | null; notifyIds: string[] }> {
  if (!isDatabaseEnabled()) return { ownerId: null, notifyIds: [] };
  const email = args.loanOfficerEmail?.toLowerCase().trim();
  if (email) {
    const u = await prisma.staffUser.findFirst({
      where: { tenantId: args.tenantId, active: true, OR: [{ email }, { contact: { email } }] },
      select: { id: true },
    });
    if (u) return { ownerId: u.id, notifyIds: [u.id] };
  }
  const candidates = (await eligibleContacts(args.tenantId, { zip: args.zip, stateCode: args.stateCode, city: args.city ?? null }))
    .filter((c: any) => c.staffUser?.active);
  if (candidates.length) {
    const ids = candidates.map((c: any) => c.staffUser.id);
    const loads = await prisma.appointment.groupBy({
      by: ['assignedStaffUserId'],
      where: { assignedStaffUserId: { in: ids }, status: 'CONFIRMED', startTimeUtc: { gt: new Date() } },
      _count: { _all: true },
    });
    const load = new Map(loads.map((l: any) => [l.assignedStaffUserId, l._count._all]));
    ids.sort((a: string, b: string) => (Number(load.get(a) ?? 0) - Number(load.get(b) ?? 0)));
    return { ownerId: ids[0]!, notifyIds: [ids[0]!] };
  }
  const managers = await prisma.staffUser.findMany({ where: { tenantId: args.tenantId, active: true, role: 'MANAGER' }, select: { id: true } });
  return { ownerId: null, notifyIds: managers.map((m: { id: string }) => m.id) };
}
```

### 5.9.2 After a booking — `backend/src/liveagent/booking-hooks.ts`
```ts
import { prisma, isDatabaseEnabled } from '../services/database.js';
import { safeErrorMessage } from '../utils/security.js';
import { liveAgentEnabled } from './config.js';
import { getDefaultTenantId } from './tenant.js';
import { resolveCallbackOwner } from './assign.js';
import { notify } from './notifications.js';

export async function onAppointmentBooked(b: {
  confirmationNumber: string; roomName?: string | null; zipCode: string; stateCode: string;
  customerName: string; start: string; customerTimeZone: string; loanOfficerEmail?: string | null; product?: string | null;
}): Promise<void> {
  if (!liveAgentEnabled() || !isDatabaseEnabled()) return;
  try {
    const tenantId = await getDefaultTenantId();
    if (!tenantId) return;
    // Link to the transfer that failed just before (no_agents / timeout / error) in the same room, if any
    const transfer = b.roomName
      ? await prisma.mloTransfer.findFirst({
          where: { roomName: b.roomName, outcome: { in: ['no_agents', 'timeout', 'error'] } },
          orderBy: { transferredAt: 'desc' }, select: { id: true },
        })
      : null;
    const { ownerId, notifyIds } = await resolveCallbackOwner({ tenantId, zip: b.zipCode, stateCode: b.stateCode, loanOfficerEmail: b.loanOfficerEmail ?? null });
    const appt = await prisma.appointment.update({
      where: { confirmationNumber: b.confirmationNumber },
      data: { tenantId, assignedStaffUserId: ownerId, ...(transfer ? { mloTransferId: transfer.id } : {}) },
      select: { id: true },
    });
    if (transfer) await prisma.mloTransfer.update({ where: { id: transfer.id }, data: { outcome: 'callback_booked' } });
    const first = b.customerName.trim().split(/\s+/)[0] || 'Customer';
    const when = new Intl.DateTimeFormat('en-US', {
      timeZone: b.customerTimeZone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
    }).format(new Date(b.start));
    await notify({
      tenantId, staffUserIds: notifyIds, type: 'CALLBACK_BOOKED',
      title: `Callback booked — ${first}`,
      message: `${when}${b.product ? ` · ${b.product}` : ''} · ${b.stateCode}. Confirmation ${b.confirmationNumber}${ownerId ? '' : ' (unassigned — please assign)'}`,
      related: { type: 'appointment', id: String(appt.id) },
    });
  } catch (e) {
    console.warn('[booking-hooks]: failed:', safeErrorMessage(e));
  }
}
```
Wire-in (both are plain `await` calls after the row insert succeeds; they catch internally):
- `services/conversational-scheduling.ts` `bookConversationalAppointment()`: after `persisted = true;` → `await onAppointmentBooked({ confirmationNumber: event.confirmationNumber, roomName: input.roomName ?? null, zipCode: input.zipCode, stateCode: route.stateCode, customerName: input.customerName, start: event.start, customerTimeZone: input.customerTimeZone, loanOfficerEmail: token.loanOfficerEmail ?? null })`
- `routes/scheduling.ts`: same, after its `INSERT INTO appointments`.

The callback appears on the officer's calendar because the Google event is created on the routed calendar (LA-606). Making sure each officer's own calendar is in `GOOGLE_CALENDAR_ROUTING_JSON` is configuration (§6.11).

### 5.9.3 Pre-qualification — `backend/src/liveagent/prequal-hooks.ts`
```ts
export async function onPrequalLetterSent(args: { profile: BorrowerProfile; zip: string | null }): Promise<void> {
  if (!liveAgentEnabled() || !isDatabaseEnabled()) return;
  const tenantId = await getDefaultTenantId();
  if (!tenantId || !args.zip) return;
  const { resolveQueueForZip } = await import('../lib/zipResolver.js');
  const queue = await resolveQueueForZip(args.zip).catch(() => null);
  if (!queue?.stateCode) return;
  const { ownerId, notifyIds } = await resolveCallbackOwner({ tenantId, zip: args.zip, stateCode: queue.stateCode });
  const product = PRODUCT_LABEL(args.profile.transaction_type);
  await notify({
    tenantId, staffUserIds: ownerId ? [ownerId] : notifyIds, type: 'PREQUAL_COMPLETED',
    title: 'Pre-qualification completed',
    message: `${firstNameOf(args.profile)} · ${product} · ${queue.stateCode}. Letter sent.`,
  });
}
```
(Re-use the product map from `recap.ts`: export it as `productLabel()`.) Call it at both `sendPrequalLetterEmail(...)` call sites in `context/session-context-manager.ts` (≈ L4446, L4473) and in `agent.ts`, only when the send returned `true`: `void onPrequalLetterSent({ profile: this.getProfile(), zip: profile.zip_code ?? null })`.

Note: `sendPrequalLetterEmail` currently **mocks** delivery (logs only). Real email is Phase 2 (§6.12). The notification is still correct, since it records that the letter step completed.

### Tasks
- [x] `assign.ts`, `booking-hooks.ts`, `prequal-hooks.ts` + wire-ins
- [x] Tests: calendar email match → owner; no match → least-loaded; nobody → managers notified, owner null; transfer linked and `callback_booked`

---

## 5.10 Phase 1 definition of done
- [ ] Migration applied without touching `appointments`; seed + backfill run — done on a scratch DB; dev DB still to migrate
- [x] Login / me / role / tenant tests pass
- [x] Directory CRUD + licences + validation + audit + sync jobs
- [x] Presence intent round-trips and emits `presence.changed`
- [ ] With FS PBX test env + `LIVEAGENT_INTEGRATION_ENABLED=true`: a transfer produces `transfer.ringing` to the rung, Available staff in ≤ 1 s; `transfer.cleared` on answer or ~15 s; `mlo_transfers` row has queue, agents rung, audience, ringingAt, answeredAt/endedAt, outcome; the customer sees Ringing → Connected (name + NMLS) or → callback — needs the FS PBX test env (not run yet)
- [x] Booking → appointment gets an owner, a CALLBACK_BOOKED notification is delivered live, the transfer is marked `callback_booked`
- [x] Prequal → notification — hooked to `applyAusResult("approve_eligible")`: `sendPrequalLetterEmail` has no caller
- [ ] Compliance tests pass; flag off = identical behaviour; `npm test` green — LiveAgent suites green; see the flag-off note in §5.8 tasks

---

# 6. Phase 2 — External services

Each section has the design and the code shape. Items marked **(confirm)** depend on the FS PBX version, the Ringotel account or decisions in §8, and will be finalised in the API/service review.

## 6.1 FS PBX access layer — `backend/src/services/fspbx.ts`
One module for everything that touches FS PBX, so the rest of the code never builds SQL or ESL strings itself.

**ESL.** Export a helper from `freeswitch-esl.ts` (the `EslClient` class is currently private):
```ts
export async function withEsl<T>(fn: (api: (cmd: string) => Promise<string>) => Promise<T>): Promise<T> {
  const host = process.env.FS_ESL_HOST, password = process.env.FS_ESL_PASSWORD;
  if (!host || !password) throw new Error('ESL_NOT_CONFIGURED');
  const client = new EslClient(host, Number(process.env.FS_ESL_PORT || 8021), password,
    Math.max(500, Math.min(Number(process.env.FS_ESL_TIMEOUT_MS || 3000), 10_000)));
  try { await client.connect(); return await fn((cmd) => client.api(cmd)); } finally { client.close(); }
}
```
The `api()` allow-list regex rejects quotes. Statuses like `On Break` / `Logged Out` need quoting, so add a dedicated, enum-validated `setAgentStatus(agentUuid, status)` that builds the one quoted command internally:
```ts
const FS_STATUS = { AVAILABLE: 'Available', AWAY: 'On Break', OFFLINE: 'Logged Out' } as const;
// inside EslClient: a second method apiTrusted(command) used ONLY by setAgentStatus, which validates
// agentUuid against /^[0-9a-f-]{36}$/ and status against FS_STATUS values before sending:
//   callcenter_config agent set status <uuid> '<On Break>'
```

**Database (FS PBX's own path, LA-406).** Use the existing pool pattern (`FSPBX_DB_*` env). FS PBX/FusionPBX's own UI writes `v_call_center_agents` / `v_call_center_tiers` and then issues `callcenter_config` commands; we do the same:
| Operation | DB (FS PBX PostgreSQL) | ESL after commit |
|---|---|---|
| Ensure agent | upsert `v_call_center_agents` (`call_center_agent_uuid`, `domain_uuid`, `agent_name`, `agent_type='callback'`, `agent_call_timeout=15`, `agent_id=<extension>`, `agent_contact='user/<ext>@<domain>'`, `agent_status`, `agent_max_no_answer=0`, `agent_wrap_up_time`, `agent_reject_delay_time`, `agent_busy_delay_time`) | `callcenter_config agent reload <uuid>` |
| Add tier | insert `v_call_center_tiers` (`call_center_tier_uuid`, `domain_uuid`, `call_center_queue_uuid`, `call_center_agent_uuid`, `tier_level=1`, `tier_position=1`) | `callcenter_config tier add <queue>@<domain> <agentUuid> 1 1` |
| Remove tier | delete from `v_call_center_tiers` | `callcenter_config tier del <queue>@<domain> <agentUuid>` |
| Reload | — | `callcenter_config queue reload <queue>@<domain>` |

**(confirm)** column list against the installed FS PBX version (OI-2). If FS PBX exposes REST endpoints for call-center agents/tiers, use them instead of SQL. Extension creation uses the FS PBX REST API (LA-406).

This order matters. `getQueueAvailability()` already deletes runtime tiers that aren't in PostgreSQL, so **ESL-only changes are wiped**. Always write the DB first.

## 6.2 Routing groups and directory → FS PBX sync (LA-203, LA-403, LA-405, LA-406, LA-410, LA-411)

### 6.2.1 Routing groups
Today routing is ZIP → **state** queue (`routing.zip_state`, `routing.state_queue`). LA-203 wants ZIP/city precision. R1 design (decision D5):
- New table `routing_groups` (our DB): `id, tenantId, name, stateCode, fspbxQueueExtension, zips String[], cities String[], specialty String?, active`.
- Each group is one FS PBX queue (created once in the FS PBX admin; the extension is stored here). Example: "TN – Chattanooga" = queue 7042 with the Chattanooga-area ZIPs.
- **Group members** = contacts eligible for *any* ZIP/city in the group (`eligibleContacts` logic: licensed in `stateCode`, routable, active, NMLS ok, service area overlaps the group, specialty if set).
- **ZIP → queue resolution:** `resolveQueueForZip` checks `routing_groups` first (tenant's active group whose `zips` contains the ZIP, or whose `cities` contains the city), then falls back to the state queue. Change `lib/zipResolver.ts` and `conversational-scheduling.ts` `resolveConversationalSchedulingRoute` to share one resolver.
- SME queues (LA-214) are routing groups with `specialty` set. Staff/processor queue for non-mortgage calls (LA-305) is a routing group of type `staff` whose members are PROCESSOR/INTERNAL contacts tagged `staff-queue`.

```prisma
model RoutingGroup {
  id                  String   @id @default(uuid())
  tenantId            String   @map("tenant_id")
  name                String
  kind                String   @default("mortgage")   // mortgage | sme | staff
  stateCode           String?  @map("state_code")
  fspbxQueueExtension String   @map("fspbx_queue_extension")
  zips                String[] @default([])
  cities              String[] @default([])          // "chattanooga|TN"
  specialty           String?
  active              Boolean  @default(true)
  createdAt           DateTime @default(now()) @map("created_at")
  updatedAt           DateTime @updatedAt @map("updated_at")

  @@unique([tenantId, fspbxQueueExtension])
  @@index([tenantId, active])
  @@map("routing_groups")
}
```
Admin API: `GET/POST/PATCH /api/la/routing-groups` (ADMIN), plus `GET /api/la/routing-groups/:id/members` (computed eligible members vs actual FS PBX tiers, which feeds the drift view).

### 6.2.2 Sync worker — `backend/src/liveagent/sync-worker.ts`
- Runs in the API process (`setInterval` every 5 s + an immediate kick via `LISTEN directory_sync` / `pg_notify` from `directory.ts` after commit). Acceptance criterion 4 wants changes in FS PBX within a minute.
- Claims jobs with `UPDATE directory_sync_jobs SET status='RUNNING', attempts=attempts+1 WHERE id IN (SELECT id FROM directory_sync_jobs WHERE status='PENDING' ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED) RETURNING *` (safe with several instances).
- For each affected contact: compute the **desired** set of queues (all routing groups it belongs to) vs the **actual** tiers in FS PBX for its agent → ensure agent → add missing tiers → remove extra tiers → reload affected queues.
- Non-routable/inactive contact → remove all its tiers. The agent record stays (keeps history).
- Success → `DONE`. Failure → `PENDING` again with backoff until 5 attempts, then `FAILED` + `SYSTEM_ALERT` notification to ADMINs + an alert to the dev team (`ALERT_WEBHOOK_URL`, e.g. Slack). FS PBX keeps its last good config because we change it only per successful step, and calls continue for agents already in place (LA-410).
- When `routing_groups` change (ZIPs added, etc.), enqueue a job for every contact in the old ∪ new member set.
- Store `fspbxAgentId` on the contact after the first successful ensure.

### 6.2.3 One-time import (LA-408) — `backend/src/scripts/import-fspbx-agents.ts`
1. Read all `v_call_center_agents` + tiers + extensions (`v_extensions`: `extension`, `effective_caller_id_name`) for the domain.
2. Match each agent to directory contacts: (a) `contacts.extension = agent_id`; else (b) normalised full name = `agent_name` / caller ID name.
3. Write `import-report-<date>.csv`: matched, matched-by-name-only (needs confirmation), FS PBX agent with no contact, routable contact with no FS PBX agent, extension conflicts.
4. `--apply` mode (after a human reviews the report): set `contacts.extension` and `fspbxAgentId` for confirmed matches. **Never** changes FS PBX.
5. The sync worker stays disabled (`DIRECTORY_SYNC_ENABLED=false`) until the report shows zero unresolved rows.

### 6.2.4 Drift check (LA-405) — `backend/src/liveagent/drift-check.ts`
- Daily at 06:00 tenant time + on demand: `POST /api/la/admin/drift-check` (ADMIN).
- Compare, per routing group: desired members (directory) vs `v_call_center_tiers` vs the runtime `callcenter_config tier list`.
- Store results in `drift_reports` (`id, tenantId, ranAt, ok boolean, differences Json`). Expose `GET /api/la/admin/drift-reports/latest`. Any difference → `SYSTEM_ALERT` to ADMINs + dev-team webhook.
- Acceptance criterion 4: after a routing change, the next drift check shows no differences.

## 6.3 Presence write-through and live state (LA-103 – LA-106)

`liveagent/presence.ts` Phase 2 additions:
- `writeFsPbxAgentStatus(staffUserId, status)`: contact → `fspbxAgentId`; `setAgentStatus(uuid, FS_STATUS[status])` via ESL **and** `UPDATE v_call_center_agents SET agent_status = $1` (so a FS PBX restart keeps it). AVAILABLE → `Available`; AWAY → `On Break`; OFFLINE → `Logged Out`. On failure: keep the requested status, return `mismatch: true, mismatchReason: 'Could not update the phone system'`.
- `readLiveAgentState(staffUserId)`: `callcenter_config agent get status <uuid>` and `agent get state <uuid>`.
  - available = status ∈ {`Available`, `Available (On Demand)`} **and** state = `Waiting`
  - not available: state `In a queue call` / `Receiving` (on a call), `Idle` (wrap-up / cooldown after a call), or status `On Break` / `Logged Out` (LA-105)
  - Note: the existing `isAvailable()` in `freeswitch-esl.ts` also treats `Idle` as available. Per LA-105, wrap-up must not be available. Change it there too **(confirm with the dev team; this affects the current pre-flight check)**.
- On-call outside the queue (LA-105): mod_callcenter only knows queue calls. Also check whether the extension has an active channel: `show channels like <ext>@` (or `presence` / `sofia status`). If yes, treat as unavailable. **(confirm)**
- Ringotel vs FS PBX (LA-106, OI-6): FS PBX agent status decides. Ringotel presence is ignored for Stage 6.
- `mismatch` = requested AVAILABLE but live not available for a reason other than "on a call", or requested AWAY/OFFLINE but FS PBX status Available. Re-check every 30 s for users with an open SSE connection and push `presence.changed` when it changes.
- Transfer card audience (§5.8.3) switches from "presence = AVAILABLE" to "FS PBX agent in the queue being rung", which then matches exactly who rings.

## 6.4 Stage 6 queue configuration and event source (LA-202, 204, 205, 209, 210, 213)

**FS PBX queue settings** for every Stage 6 and SME queue (configuration checklist; document the final values in `docs/fspbx-stage6-queues.md`):
- Strategy `ring-all`; `agent_call_timeout` 15; `max_wait_time` ≥ 30 s (our 15 s window decides, not FS PBX); `max_wait_time_with_no_agent` low; `tier_rules_apply` false.
- **Timeout action: hang up** (not voicemail). `sipTransfer.ts` currently notes "on no-answer follows its timeout action (voicemail)", so that must change (LA-204).
- No forward-on-no-answer; queue callbacks off (LA-205); `agent_max_no_answer=0` (don't put agents on break for not answering); `discard_abandoned_after` short.
- `MLO_AGENT_ANSWER_TIMEOUT_SECONDS=15` stays the authority; on timeout we hang up the SIP leg (already done).

**Event source (LA-210, OI-5).** Replace 350 ms polling with mod_callcenter events on a persistent ESL connection, keeping polling as a fallback:
- New `backend/src/services/esl-events.ts`: `EslEventStream` (connect, auth, `event plain CUSTOM callcenter::info CHANNEL_HANGUP_COMPLETE`, parse event frames, auto-reconnect, emit typed events).
- `CC-Action` values used: `agent-offering` (agent X is being rung for member Y) → fills `agentsRung` accurately; `bridge-agent-start` → answered (replaces polling); `bridge-agent-fail` (+ `CC-Hangup-Cause`) → failed-offer reason per agent, stored in `failedOffers` (LA-213); `member-queue-end` → member left.
- Correlate to our transfer via the member's channel variables. Set a header on the LiveKit SIP leg: `createSipParticipant(..., { headers: { 'X-Ailana-Transfer-Id': transferId } })` (LA-304 "X-SIP context headers"); FS PBX exposes it as `variable_sip_h_X-Ailana-Transfer-Id` on the member. **(confirm)** the livekit-server-sdk version supports `headers` on `createSipParticipant`.
- The agent process can't hold this stream comfortably. Run the event stream in the API process and publish `transfer.*` events from there, or run it in the agent and keep it per call. Recommended: API process, and the agent waits on a Postgres-notified "answered" signal with polling as backup.

**Spoken segments 6-S1 … 6-S7 (LA-209, LA-212, LA-213)** — needs the Ailana Stage 6 document with segment texts:
- Today Ailana goes quiet (hibernates) and the avatar closes on answer. To meet LA-212 (no more than 5–8 s of silence for phone-only callers), Ailana speaks 6-S1…6-S5 on a timer while `waitForQueueAgentAnswer` runs: `session.say(segment)` at t = 0, 5, 10 s etc., recording each in `segmentsPlayed`.
- On timeout: 6-S6, then the existing callback flow. On answer: 6-S7 introduction using `agentName` + `agentNmls` ("I'm connecting you with Sarah Mitchell, NMLS 123456…"), then Ailana leaves.
- This is conversation-flow work inside the Section 0 / Stage 6 workstream. Build it with the simulation framework (`sim-mocks.ts` `recordSimTransfer`) and the CLAUDE.md test rules.

## 6.5 Inbound calls from outside phones (LA-305, LA-306)

- Calls arrive at FS PBX on a DID → IVR (configuration): "mortgage" → the mortgage routing group queue by caller area or a default group; "other" → the staff queue (LA-305). Same ring-all rules as §6.4.
- `esl-events.ts` → on `callcenter::info agent-offering` for **any** queue (not just Ailana transfers): find the staff user by the agent's extension, look up the caller (`/contacts/lookup` logic: directory contact, else prospect by phone), and publish `call.incoming`.
- Direct-to-extension calls (not via queue): `CHANNEL_CREATE` with `Call-Direction=inbound` and `Caller-Destination-Number` = a staff extension → same event. **(confirm)** the event shape on this FS PBX.

```ts
interface IncomingCallDTO {
  callId: string                       // FS PBX channel/member UUID
  callerNumber: string                 // E.164
  callerName: string | null            // directory match or prospect first name
  match: null | { kind: 'contact'; contactId: string; type: string } | { kind: 'prospect'; applicationId: string }
  lenderName: string                   // tenant name
  queueName: string | null
  recent: { at: string; outcome: string }[]   // last 3 calls from this number (from CDR)
  openTasks: { id: string; title: string; dueAt: string | null }[]
  isAilanaTransfer: boolean            // true when X-Ailana-Transfer-Id is present (then the transfer card already shows)
}
```
- `call.ended` on `bridge-agent-start` (answered by someone; clears for everyone else), `member-queue-end`, or hangup.
- Screen pop for a known caller (LA-306): WarpMeUI opens the contact with recent history and open tasks from this payload.

## 6.6 Recents, missed calls and tasks (LA-307, LA-603 data source)

- **Recents** come from FS PBX CDRs (`v_xml_cdr`). Read-only query per staff extension: `direction`, `caller_id_name`, `caller_id_number`, `destination_number`, `start_stamp`, `answer_stamp`, `duration`, `billsec`, `hangup_cause`, `missed_call` **(confirm columns)**. Endpoint `GET /api/la/calls?type=all|incoming|outgoing|missed&limit=&before=` → `CallDTO[]`, enriched with directory/prospect matches in one batched lookup.
- **Missed call → task**: on a missed call (queue `bridge-agent-fail` for every offered agent and no answer, or a direct call `NO_ANSWER`), create a task for the extension owner (direct) or the routing group's officers (queue: one task, assigned by the same least-loaded rule), plus a `MISSED_CALL` notification.
- Minimal task model (CRM tasks are otherwise R2):
```prisma
model StaffTask {
  id          String    @id @default(uuid())
  tenantId    String    @map("tenant_id")
  ownerId     String    @map("owner_id")          // staff user
  title       String                                // "Call back (423) ***-4821 — missed call"
  kind        String    @default("missed_call")
  linkedType  String?   @map("linked_type")       // call | contact | application
  linkedId    String?   @map("linked_id")
  dueAt       DateTime? @map("due_at")
  status      String    @default("open")          // open | done
  createdAt   DateTime  @default(now()) @map("created_at")
  completedAt DateTime? @map("completed_at")
  @@index([ownerId, status])
  @@map("staff_tasks")
}
```
- Endpoints: `GET /api/la/tasks?status=open`, `PATCH /api/la/tasks/:id { status }`.

## 6.7 Recording notice (LA-308)
- FS PBX: for queues with recording on, play the notice before the member enters the queue (queue `announce` / greeting, or a dialplan `playback` ahead of `callcenter`). Configuration.
- Ailana-side recordings (LiveKit egress, if used): the opening must include the notice. This is a script change in Section 0 / Stage 6, with wording from counsel (OI-3).
- Consent wording for recording **after handoff** is pending counsel (OI-3). Keep it behind config `RECORDING_NOTICE_AFTER_HANDOFF_TEXT` until approved.

## 6.8 NMLS license checks (LA-409)
NMLS Consumer Access has no official public API, and scraping it raises terms-of-use issues. R1 approach:
- **Verification record:** `POST /api/la/contacts/:id/nmls-check { result: 'verified'|'failed', source, notes }` (MANAGER/ADMIN) sets `nmlsStatus`, `nmlsVerifiedOn`, a `directory_audit` entry (`nmls_check`), and per-state licence `lastVerifiedOn`/`verificationSource`.
- **Scheduler** (daily): contacts with `nmlsVerifiedOn` older than `NMLS_REVERIFY_DAYS` (default 365) → `nmlsStatus='expired'`; licences past `expiresOn` → `status='expired'`. Either → `routable=false` + sync job + `SYSTEM_ALERT` to managers ("Sarah Mitchell removed from routing: NMLS verification expired").
- If a vendor feed is chosen later (D6), it calls the same function the manual endpoint uses.

## 6.9 Mobile option 1 — caller ID text (LA-310)
- When dialing the queue, set the display name the agent's phone shows: `"{First} · {Product} · {ST}"`, e.g. `Jordan · Purchase · TN`.
- `utils/sipTransfer.ts` `createSipParticipant(...)`: pass the display name **(confirm)** the SDK option (`displayName`) and that FS PBX passes it on to agents (mod_callcenter uses the member's `caller_id_name`; check that the queue's `cc_outbound_cid_name_prefix` doesn't prepend the queue name, or set it to empty).
- Length: test on Ringotel iOS/Android; target ≤ 24 characters. Fall back to dropping the product, then use initials. Separator from env `MOBILE_CID_SEPARATOR` (default `·`; use `-` if Ringotel renders the dot badly).
- Content: first name, product, state only (NF-3).

## 6.10 Mobile option 2 — push with minimal page (LA-311)
Recommended channel (D4): **Ringotel messaging**, which already works (`sendRingotelAlert`, used by `alertMappedQueueAgents` at transfer time) and shows as a push on the officer's phone.
- Body (lock-screen safe): `Customer transfer ringing — Jordan · Purchase · TN. Recap: https://<LIVEAGENT_UI_URL>/m/recap/<token>`. **No recap text in the push itself.**
- Token: HMAC-SHA256 (`RECAP_TOKEN_SECRET`) over `{ transferId, exp: now + 30 min }`, base64url. One token per transfer.
- `GET /api/la/public/recap/:token` (mounted before `requireStaff`): verify signature + expiry (410 when expired) → return `{ firstName, product, state, recap, createdAt }` from `mlo_transfers.card`. Rate-limit by IP. Log access.
- WarpMeUI renders the page (`/m/recap/[token]`, phone-sized, escaped by React, `noindex`, `Cache-Control: no-store`).
- Change `alertMappedQueueAgents` to accept the transfer id + card and use this body when the flag is on.
- If web push is chosen instead: VAPID keys, a `push_subscriptions` table (`staffUserId, endpoint, p256dh, auth`), `web-push` package, and WarpMeUI registers a service worker. Same payload rules.

## 6.11 Google Calendar per officer (LA-606)
- Each officer's calendar (or a shared calendar with per-officer events) is listed in `GOOGLE_CALENDAR_ROUTING_JSON` with `loanOfficerEmail`, per queue or routing group. Owner resolution (§5.9.1) matches on that email.
- If calendars stay per queue, the officer still gets the task + notification; add them as an attendee on the event (`createCalendarAppointment` → `attendees: [{ email: ownerEmail }]`) so it shows on their calendar. **(confirm with David, D3.)**

## 6.12 Email/SMS (staff OTP, prequal letter delivery)
- AWS SES (hosting is AWS): replace the mock in `utils/email-sender.ts`, and add `sendStaffOtp(email, code)`.
- Staff OTP: `POST /api/la/auth/login` returns `{ otpRequired: true, challengeId }` when `STAFF_OTP_ENABLED=true`; `POST /api/la/auth/verify-otp { challengeId, code }` returns the token. Codes are 6 digits, 5 minutes, 5 attempts, stored hashed in `staff_otp_challenges`. WarpMeUI already has the OTP screen.

## 6.13 Availability fallback (NF-6)
- The availability check already throws when ESL or the DB fails, and the catch block goes to scheduling. Add tests that ESL errors, the routing DB being down, and sync worker failures all end in the callback flow, never a ring attempt.
- `/api/health` reports `fspbxEsl`, `fspbxDb`, `syncWorker`, `eventStream` status.

---

## 7. Testing and acceptance

### 7.1 Automated (add to `backend/src/__tests__/`, register in `run-all-tests.ts`)
| File | Covers |
|---|---|
| `liveagent-auth.test.ts` | login, timing-equal errors, inactive, tenant claim, roles, rate limit |
| `liveagent-directory.test.ts` | DTO mapping round-trip (MLO/Branch/Company shapes), validation, routable blockers, licence effects, audit, sync jobs, tenant isolation |
| `liveagent-routing.test.ts` | `eligibleContacts` matrix |
| `liveagent-recap.test.ts` | card content + compliance filter |
| `liveagent-transfer-log.test.ts` | begin → answered / timeout / abandoned state machine (DB test schema) |
| `liveagent-assign.test.ts` | callback owner rules |
| `liveagent-flag-off.test.ts` | with the flag off, hooks don't touch the DB or publish |

### 7.2 Spec §9 acceptance criteria — R1 subset
| # | Criterion | How to verify | Phase |
|---|---|---|---|
| 1 | Two available officers both ring; first to accept connects; other card clears; 15 s holds | FS PBX test queue with 2 Ringotel devices + 2 WarpMeUI sessions | 1 (card) + 2 (queue config) |
| 2 | No available officer: no ring, callback, booked time on officer's calendar and tasks | Set both Away (Phase 2 write-through) → transfer → booking → notification + calendar | 1 + 2 |
| 3 | Officer on a call or Away is never rung | Phase 2 presence + live state | 2 |
| 4 | Routing field change reaches FS PBX within a minute; drift check clean | Change ZIPs → watch tiers → run drift | 2 |
| 5 | Outside call reaches the right queue; incoming card with caller match | Call DID from a mobile | 2 |
| 9 | Mobile options 1 and 2 show only first name, product, state | Ringotel device screenshots | 2 |
| 10 | No screen or message contains rates or approval wording | Automated compliance tests + manual review of card, notifications, push, customer states | 1 + 2 |

---

## 8. Decisions and open items

| # | Question | Recommendation | Owner |
|---|---|---|---|
| D0 | Run integration in parallel with Section 0 despite CLAUDE.md? | Yes, behind the flag, on a branch | David |
| D1 | Transfer card "Accept" without a browser softphone | Accept = answer on Ringotel; the card is a screen pop with Dismiss | David |
| D2 | Callback owner | Calendar owner → least-loaded eligible officer → managers (§5.9.1) | David |
| D3 | Callbacks on the officer's own Google Calendar? | Yes (attendee or per-officer calendar) | David |
| D4 | Mobile option 2 channel | Ringotel message + signed recap link | Dev team |
| D5 | ZIP/city routing groups as FS PBX queues | Yes (§6.2.1) | Dev team |
| D6 | NMLS verification source | Manual verification + expiry scheduler for R1 | David |
| D7 | Wrap-up (`Idle`) counts as unavailable (changes existing pre-flight) | Yes, per LA-105 | Dev team |
| OI-2 | FS PBX provisioning path | DB + ESL as FS PBX does; REST for extensions | Dev team |
| OI-3 | Recording consent wording after handoff | Pending counsel | Counsel |
| OI-5 | Stage 6 events: webhook vs ESL | ESL `callcenter::info` with polling fallback | Dev team |
| OI-6 | Ringotel vs FS PBX presence | FS PBX decides | Dev team |
| — | Ailana Stage 6 segment texts (6-S1…6-S7) | Needed for §6.4 | David |

---

## 9. File index

**New (Phase 1)**
```
backend/src/liveagent/config.ts
backend/src/liveagent/tenant.ts
backend/src/liveagent/auth.ts
backend/src/liveagent/dto.ts
backend/src/liveagent/errors.ts
backend/src/liveagent/normalize.ts
backend/src/liveagent/contact-dto.ts
backend/src/liveagent/routing.ts
backend/src/liveagent/directory.ts
backend/src/liveagent/presence.ts
backend/src/liveagent/live-events.ts
backend/src/liveagent/sse-hub.ts
backend/src/liveagent/notifications.ts
backend/src/liveagent/compliance.ts
backend/src/liveagent/recap.ts
backend/src/liveagent/transfer-log.ts
backend/src/liveagent/assign.ts
backend/src/liveagent/booking-hooks.ts
backend/src/liveagent/prequal-hooks.ts
backend/src/routes/liveagent/index.ts
backend/src/routes/liveagent/auth.ts
backend/src/routes/liveagent/contacts.ts
backend/src/routes/liveagent/presence.ts
backend/src/routes/liveagent/notifications.ts
backend/src/routes/liveagent/transfers.ts
backend/src/routes/liveagent/events.ts
backend/src/scripts/seed-tenant.ts
backend/src/scripts/create-staff-user.ts
backend/src/scripts/backfill-tenant.ts
backend/src/__tests__/liveagent-*.test.ts
prisma/migrations/<ts>_r1_liveagent_core/migration.sql
```
**Changed (Phase 1)**
```
prisma/schema.prisma                                  models + Application.tenantId + MloTransfer + Appointment
backend/package.json                                  jsonwebtoken, bcryptjs
backend/.env.example                                  new keys
backend/src/index.ts                                  mount /api/la, error handler, listener, health
backend/src/agent.ts                                  Stage 6 hooks (flag-guarded)
backend/src/services/application-service.ts           stamp tenantId
backend/src/services/conversational-scheduling.ts     onAppointmentBooked
backend/src/routes/scheduling.ts                      onAppointmentBooked
backend/src/context/session-context-manager.ts        onPrequalLetterSent
backend/src/__tests__/run-all-tests.ts                register new tests
src/components/floating-cta/mlo-detector.tsx          SYSTEM_MLO_RINGING, name/NMLS
src/components/floating-cta/loan-officer-queue.tsx    LA-211 wording/states
```
**New/changed (Phase 2)**
```
backend/src/services/fspbx.ts                 FS PBX DB + ESL operations
backend/src/services/esl-events.ts            persistent callcenter::info stream
backend/src/services/freeswitch-esl.ts        export withEsl, setAgentStatus, isAvailable wrap-up fix
backend/src/liveagent/sync-worker.ts
backend/src/liveagent/drift-check.ts
backend/src/liveagent/nmls.ts
backend/src/liveagent/recap-token.ts
backend/src/routes/liveagent/routing-groups.ts, calls.ts, tasks.ts, admin.ts, public.ts
backend/src/scripts/import-fspbx-agents.ts
backend/src/lib/zipResolver.ts                routing groups first
backend/src/utils/sipTransfer.ts              display name, X-Ailana-Transfer-Id header, Ringotel body
backend/src/utils/email-sender.ts             SES
prisma: RoutingGroup, StaffTask, DriftReport, StaffOtpChallenge (+ PushSubscription if web push)
docs/fspbx-stage6-queues.md                   queue configuration record
```
