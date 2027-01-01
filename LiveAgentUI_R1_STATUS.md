# WarpMeUI (LiveAgent UI) — R1 Phase 1 Status

**For:** the ConvergentAI backend project, as a reference for connecting the two apps.
**Date:** 2026-12-24 · **Plan:** WarpMeUI R1 Implementation Plan v3 (shared contract = §3)

## Summary

WarpMeUI's R1 **Phase 1 frontend is complete**. All the code from plan §4.0–§4.12 is in place, `tsc --noEmit` passes with 0 errors, and `next build` succeeds. Every screen in scope calls the backend through the contract in §3 of the plan.

**What's left is connecting the two apps:** run the ConvergentAI backend with the `/api/la/*` endpoints and SSE events below, point WarpMeUI at it, and run the acceptance tests.

WarpMeUI has **not** been run against a live backend yet. Every request will return 503 until `LA_BACKEND_URL` points at a running backend.

---

## 1. How WarpMeUI talks to the backend

```
Browser ──► WarpMeUI (Next.js, :3002) /api/la/*  ──►  ConvergentAI backend (:3001) /api/la/*
            server-side proxy adds Authorization: Bearer <token>
```

- The browser **never** calls the backend directly. It only calls `/api/la/*` on WarpMeUI.
- The proxy (`src/app/api/la/[...path]/route.ts`) forwards the path and query string **unchanged** to `${LA_BACKEND_URL}/api/la/<path>`.
- The token lives in an httpOnly cookie (`la_session`, 12 h). It never appears in JS, `localStorage` or responses.
- Login is **not** proxied through the catch-all. `POST /api/auth/login` on WarpMeUI calls the backend `POST /api/la/auth/login`, stores `token` in the cookie and returns only `{ user }` to the browser.

### Headers the backend will receive on every proxied call
| Header | Value |
|---|---|
| `Authorization` | `Bearer <token from login>` |
| `Content-Type` | passed through (default `application/json`) |
| `Accept` | `text/event-stream` for `/events`, otherwise `application/json` |
| `X-Forwarded-For` | the browser's IP (also sent on login) |

### Proxy rules that affect the backend
- Path segments must match `^[A-Za-z0-9_.-]{1,100}$`. IDs (cuid/uuid) are fine; anything else gets a 404 from the proxy.
- Non-GET requests without a matching `Origin` header are rejected with **403 by the proxy** (CSRF guard). The backend never sees them.
- A response with status `204` is passed through with an empty body.
- When the browser disconnects, the proxy aborts the upstream request. The backend should treat an aborted `/events` request as a closed client.

---

## 2. Backend checklist (what WarpMeUI expects)

### Config (backend `.env`)
```
LIVEAGENT_INTEGRATION_ENABLED=true
LIVEAGENT_UI_URL=http://localhost:3002
```
Ports: 3000 customer site · 3001 backend · 3002 WarpMeUI.

### ⚠️ Rate limit / client IP
All logins come from WarpMeUI's server IP. The backend's login rate limit must key on `X-Forwarded-For`, with Express `trust proxy` set. Otherwise one person's failed logins lock everyone out.

### Endpoints WarpMeUI calls (Phase 1)
| Method & path | Used by | Notes |
|---|---|---|
| `POST /api/la/auth/login` | WarpMeUI server only | expects `{ token, user: StaffUserDTO }`; non-200 → `{ error }` shown inline |
| `GET /api/la/auth/me` | app load, SSE reconnect check | `{ user }`; **401 → user is sent to login** |
| `GET /api/la/presence` | profile menu | `PresenceDTO` (`live: null` in Phase 1) |
| `PATCH /api/la/presence` | profile menu | body `{ status: 'AVAILABLE'\|'AWAY'\|'OFFLINE' }` → `PresenceDTO` |
| `GET /api/la/events` | one per browser tab | SSE stream, see §3 |
| `GET /api/la/transfers/active` | app load | `{ items: { transferId, card, appended, expiresAt /*epoch ms*/ }[] }`, restores cards after a reload |
| `GET /api/la/transfers?limit=50&before=<iso>` | `/transfers` page (MANAGER/ADMIN) | `{ items: TransferDTO[] }`. **`before` = `transferredAt` of the last row**; WarpMeUI assumes newest-first ordering and that `items.length === limit` means more pages exist |
| `GET /api/la/notifications?limit=20\|50&before=<iso>` | bell sheet / page | `{ items, nextBefore }` |
| `GET /api/la/notifications/unread-count` | bell | `{ count }` |
| `PATCH /api/la/notifications/:id/read` | row click | `{ ok: true }` |
| `PATCH /api/la/notifications/read-all` | "Mark all as read" | `{ ok: true, updated }` |
| `GET /api/la/contacts?type=<csv>&limit=500` | directory, pickers | `{ items: ContactDTO[], total }`. Types are requested as `LOAN_OFFICER,PROCESSOR,UNDERWRITER,SME,INTERNAL` · `COMPANY` · `BRANCH` |
| `GET /api/la/contacts/:id` | detail pages | `ContactDTO` **including `licenses`** |
| `POST /api/la/contacts` | Add modals | `ContactInput` → 201 `ContactDTO` |
| `PATCH /api/la/contacts/:id` | Edit modals, Routing section | `{ data }` or `{ routing }` → updated `ContactDTO` |
| `DELETE /api/la/contacts/:id` | Deactivate (ADMIN) | 204 |
| `POST /api/la/contacts/:id/licenses` | licence modal | `LicenseInput` → 201 |
| `PATCH /api/la/contacts/:id/licenses/:licenseId` | licence modal (edit) | full `LicenseInput` → `LicenseDTO` |
| `DELETE /api/la/contacts/:id/licenses/:licenseId` | licence card | 204 |

`GET /api/la/contacts/lookup` and `POST /api/la/auth/livekit-token` have client helpers but no screen uses them in Phase 1.

Search is client-side in R1. WarpMeUI doesn't send `q` or `routable`, and loads up to 500 rows per type.

### Error format WarpMeUI relies on
`{ "error": string, "fields"?: { [path]: string } }`
- `401`: the session is cleared and the user is sent to `/auth/login?next=…`.
- `409`: the person modal shows *"Another contact already uses this NMLS ID or extension."* The Routing section shows *"Another contact already uses this extension."*
- `fields` paths should be **`data.<field>`** or **`routing.<field>`** (e.g. `data.nmlsId`, `routing.extension`). WarpMeUI strips the prefix and shows the message under the matching input.
- `422` (e.g. cannot be routable): the `error` text is shown as is.

### Role enforcement
WarpMeUI only **hides** controls (`can('MANAGER','ADMIN')` for edit, `can('ADMIN')` for Deactivate, MANAGER/ADMIN for the transfer log). **The backend must enforce roles**. Acceptance test 6.1 #10 sends a PATCH from devtools as a LOAN_OFFICER and expects a 403.

---

## 3. SSE stream expectations (`GET /api/la/events`)

- Send `retry: 3000` and `: ping` every 25 s.
- Each message: `event: <type>` + `data: <json>`.
- WarpMeUI listens for: `hello`, `transfer.ringing`, `transfer.appended`, `transfer.cleared`, `notification.created`, `presence.changed` (plus `call.incoming` / `call.ended`, which are registered for Phase 2).
- Receiving `hello` marks the connection as healthy. If the stream is down for more than 5 s, the UI shows *"Live updates paused — reconnecting."* and polls notifications every 60 s.
- If the stream closes for good, WarpMeUI calls `/auth/me`. On 401 it goes to login; otherwise it reopens after 3 s.

| Event | Payload WarpMeUI expects | UI behaviour |
|---|---|---|
| `transfer.ringing` | `{ transferId, card: TransferCard, expiresAt: number /*epoch ms*/ }` | card pops top-right, chime, countdown bar (no number), desktop notification if the tab is hidden |
| `transfer.appended` | `{ transferId, text }` | line added under "New since ring" |
| `transfer.cleared` | `{ transferId, reason, answeredByStaffUserId }` | shows "Connected — you answered" / "Answered by a colleague" / "No answer — Ailana is booking a callback" / "Transfer ended" / "Customer left the call" for 1.5 s, then removes the card |
| `notification.created` | `{ notification: NotificationDTO }` | prepended to the list (deduplicated by `id`), unread +1 |
| `presence.changed` | `PresenceDTO` | presence menu updates in all tabs |

If a `transfer.cleared` event is lost, the card is removed 3 s after `expiresAt`.

Only staff who are **AVAILABLE** and being rung should get `transfer.*` events. WarpMeUI doesn't filter them.

### Compliance
WarpMeUI renders `recap`, `appended.text`, notification `title`/`message` **as plain text, exactly as received**. The backend is responsible for filtering out rates, payment, credit score, SSN and street addresses. WarpMeUI adds no such fields anywhere.

---

## 4. Contact payloads WarpMeUI sends

`ContactInput.type` comes from the **Role** select (Loan Officer / Processor / Underwriter / Specialist / Internal). `contactType` is removed from `data` before sending.

**Person (`data`)**: `firstName, middleName, lastName, suffix, preferredName, nmlsId, jobTitle, mloStatus, businessEmail, businessPhone, mobilePhone, currentCompanyId, currentBranchId, primaryState`
New contacts can also send optional `routing: { routable, extension, serviceZips, serviceCities, specialtyTags }`. It's only included when the user opens the "Routing (optional)" section.

**Branch (`data`)**: `branchName, nmlsBranchId, companyId, address{street,street2,city,state,zipCode}, phone, email, branchManagerId, isHeadquarters`

**Company (`data`)**: `legalName, dbaName, nmlsCompanyId, companyType, website, mainPhone, mainEmail, headquartersAddress{…}, businessChannels[], mortgageProducts[], losSystem, crmSystem, partnershipStatus, contacts[]`

**Edit (`PATCH { data }`)** sends the full form object back, minus `id`, `createdAt` and `updatedAt`. Unknown fields must round-trip.

**Licence (`LicenseInput`)**: `state, nmlsLicenseNumber, licenseType, licenseStatus, licenseEffectiveDate, licenseExpirationDate, lastVerifiedDate, verificationSource ('nmls' | 'user_supplied')`, plus extras `renewalDate` and `licenseNotes` when filled in.

### Fields WarpMeUI reads from `ContactDTO`
- `data.*` is used directly as the existing `MLO` / `Branch` / `Company` types (`src/types/*.ts`).
- `derived.statesLicensed`, `derived.hasActiveLicenses`, `derived.companyName`, `derived.branchName`, `derived.mloCount` (BRANCH, COMPANY), `derived.branchCount` (COMPANY).
- `routing.*`, including `routableBlockers[]` (shown as "To turn this on: …") and `nmlsStatus` / `nmlsVerifiedOn`.
- Branch and company detail pages find their people and branches **client-side** by `data.currentBranchId`, `data.currentCompanyId` and `data.companyId`. These IDs must be the contact IDs.

---

## 5. What was implemented in WarpMeUI

### New files
| File | Purpose |
|---|---|
| `src/lib/server-config.ts` | server-only env (`LA_BACKEND_URL`, cookie name/age) |
| `src/app/api/auth/login/route.ts` · `logout/route.ts` | login sets the httpOnly cookie; logout clears it |
| `src/app/api/la/[...path]/route.ts` | catch-all proxy, SSE streaming, CSRF origin check |
| `src/middleware.ts` | route guard; public: `/auth`, `/api/auth`, `/m/recap` |
| `src/lib/api.ts` | client fetch helper, `ApiError`, 401 → login |
| `src/types/liveagent.ts` | all §3 contract types + `LiveEventMap`, `PERSON_TYPES` |
| `src/contexts/AuthContext.tsx` | `useAuth()`: `user`, `can()`, `login`, `logout`, `ROLE_LABEL` |
| `src/contexts/LiveEventsContext.tsx` | one `EventSource` per tab; `useLiveEvent()` |
| `src/contexts/TransferContext.tsx` | ringing / appended / cleared state, reload restore, safety removal |
| `src/components/transfer-card.tsx` | transfer card stack (max 3 shown), countdown bar, Dismiss/Esc |
| `src/hooks/usePresence.ts` | optimistic presence with rollback |
| `src/hooks/useNotifications.ts` | paging, live insert, mark read, fallback poll |
| `src/hooks/useContacts.ts` | `useContacts`, `useContact`, `contactsApi` |
| `src/lib/contact-adapters.ts` | `toMLO/toCompany/toBranch`, `licenseFromForm`, `toStateLicense` |
| `src/lib/notification-display.tsx` | icons, tabs, `timeAgo`, `relatedHref` |
| `src/components/contacts/RoutingSection.tsx` | routable toggle, extension, ZIPs (bulk paste), cities, specialties, NMLS badge, blockers |
| `src/lib/us-states.ts` · `src/components/ui/demo-tag.tsx` | helpers |
| `src/app/transfers/page.tsx` | manager transfer log (optional item, built) |
| `.env.example` | env keys |

### Changed files
- **Shell:** `layout-client.tsx` (provider tree, real identity, live-updates strip, card stack, manager-only "Transfer log" nav item).
- **Profile menu:** `profile-menu.tsx` (Available / Away / Offline only, hints, mismatch banner ready for Phase 2, Phase 1 desk-phone note, desktop-alert opt-in, real logout).
- **Login:** `auth/login/page.tsx` (real sign-in, inline error, safe `next` redirect, forgot/remember-me hidden).
- **Notifications:** `notification-center.tsx` and `notifications/page.tsx` (real data, tabs: All / Transfers / Callbacks / Pre-qualification & alerts, unread counts, "9+", Load more).
- **Contacts:** `contacts/page.tsx` plus the `mlo`, `branch` and `company` detail pages (real data, skeletons, errors, "Receives transfers" filter, Edit, Deactivate for ADMIN, licence add/edit/delete).
- **Modals:** `AddMLOModal`, `AddBranchModal`, `AddCompanyModal`, `AddStateLicenseModal`, `add-contact-modal` (async save, server and field errors, 409 text, edit mode, Role select, optional Routing step).
- **Contact components:** `StateLicenseManager` (read-only mode), `MLOCard` (Routable badge).
- **Other:** `page.tsx` (real first name, Demo data tags), `deskphone/page.tsx` (demo call button hidden in production); "Demo data" tags on CRM, Tasks, To-Dos, eSign and employment history.
- **Config:** `package.json` (port 3002, `typecheck`, `server-only`).

### Still on mock data in R1 (tagged "Demo data")
Home stats, Upcoming Meetings, My Tasks, Recent Call Logs, CRM, Tasks, To-Dos, eSign, Meeting room, deskphone dialer/history, MLO employment history. None of these call the backend.

---

## 6. Known gaps / open items

| Item | Owner | Status |
|---|---|---|
| `public/sounds/transfer-alert.mp3` (≈1 s licensed chime) | WarpMeUI | **Missing.** Placeholder README only; the card works silently until it's added |
| `X-Forwarded-For` + `trust proxy` for the login rate limit | Backend | to confirm |
| `GET /transfers` `before` cursor semantics (WarpMeUI sends the last row's `transferredAt`) | Backend | to confirm |
| Logout sets presence to Offline? | David | default: no (not implemented) |
| Branch/company modals show server `fields` errors as a list at the top, not under each input (nested address fields) | WarpMeUI | acceptable for R1 |
| Phase 2 (incoming call card, Recents, missed-call tasks, OTP, `/m/recap/:token`, live presence mismatch, recording pill) | both | not started; needs FS PBX / Ringotel |

---

## 7. Connecting the two apps

1. In WarpMeUI, create `.env.local` (not committed):
   ```
   LA_BACKEND_URL=http://localhost:3001
   LA_COOKIE_NAME=la_session
   LA_COOKIE_MAX_AGE=43200
   ```
2. Start the backend on :3001 with the flags in §2, then run `npm run dev` in WarpMeUI (:3002).
3. Smoke tests:
   - No cookie: `curl -i localhost:3002/api/la/presence` → 401.
   - Log in at `http://localhost:3002/auth/login`. You should land on Home with your real first name.
   - `curl -N --cookie la_session=<token> localhost:3002/api/la/events` → `hello`, then pings.
   - POST without `Origin` → 403.
4. Use the backend's test publisher (backend plan §5.6) to send `transfer.ringing` → `appended` → `cleared`. Then run the plan's §4.13 checklist and the §6.1 manual script.
