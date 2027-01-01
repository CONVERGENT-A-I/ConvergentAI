# ConvergentAI backend — LiveAgent R1 Phase 1: setup & status

**For:** backend developers, and the WarpMeUI team connecting to this backend.
**Plan:** `R1_PLAN.md` (contract = §4). **WarpMeUI side:** `LiveAgentUI_R1_STATUS.md`.

## Status
Phase 1 is implemented and tested. Every `/api/la/*` endpoint and SSE event in contract §4 (except the Phase 2 `call.*` events and `/public/recap`) exists. All of it sits behind `LIVEAGENT_INTEGRATION_ENABLED`. With the flag off, `/api/la` is not mounted and the agent hooks do nothing.

Not yet done: migrating the dev and production databases, an end-to-end transfer with the FS PBX test environment (plan §5.10), and all of Phase 2.

## Turning it on

1. **Migrate.** The new migration is `prisma/migrations/20261227000000_r1_liveagent_core`. It only adds tables and columns; `appointments` gets 3 columns and 1 index. It must run after `20261209011226_section0_…` (commit that one too). From the repo root:
   ```bash
   npx prisma migrate deploy        # or: npx prisma migrate dev
   cd backend && npm run prisma:generate
   ```
2. **Configure `backend/.env`** (never commit it):
   ```
   LIVEAGENT_INTEGRATION_ENABLED=true
   DEFAULT_TENANT_SLUG=convergentai
   STAFF_JWT_SECRET=<64+ random characters>
   STAFF_JWT_TTL_SECONDS=43200                 # optional, 12 h
   LIVE_EVENTS_DATABASE_URL=<direct Postgres URL>   # optional: only if DATABASE_URL goes through a transaction pooler (LISTEN needs a direct session)
   LIVEAGENT_UI_URL=http://localhost:3002      # Phase 2 links
   ```
3. **Create the lender and logins** (in `backend/`):
   ```bash
   npm run la:seed  -- --tenant "ConvergentAI" --slug convergentai --admin-email you@company.com --admin-password '<12+ chars>'
   npm run la:staff -- --email sarah@lender.com --password '<12+ chars>' --role LOAN_OFFICER --first Sarah --last Mitchell
   npm run la:backfill                         # stamp the tenant on existing applications / transfers / appointments
   ```
   `la:staff` creates a directory contact unless you pass `--contact-id`. Officers need an `extension` on their contact (set it in WarpMeUI → Routing) to appear on transfer cards.
4. **Start** the backend as usual (`npm run dev`). The log shows `LiveAgent API mounted at /api/la` and `[sse-hub]: listening for live events`.

## Connecting WarpMeUI
Set `LA_BACKEND_URL=http://localhost:3001` in WarpMeUI and log in. To try the transfer card without FS PBX:
```bash
npm run la:test-event -- --email sarah@lender.com transfer                     # ringing → appended → cleared (answered)
npm run la:test-event -- --email sarah@lender.com transfer --outcome timeout
npm run la:test-event -- --email sarah@lender.com notification
```

### Answers to WarpMeUI's open items (status doc §6)
- **Login rate limit / client IP:** `trust proxy` is 1, so the limit (10 per minute) is keyed on `X-Forwarded-For`. There is also a per-account limit (20 per 15 minutes). Only WarpMeUI's server should be able to reach port 3001, otherwise the header can be faked.
- **`GET /transfers?before=`:** confirmed. Results are newest first, `before` is the last row's `transferredAt`, and `items.length === limit` means more pages. Two transfers with the identical millisecond can be skipped at a page boundary, which is acceptable for R1.
- **Error `fields`:** paths are `data.<field>` / `routing.<field>`. Example: a 409 carries `routing.extension` or `data.nmlsId`, and a 422 carries `routing.routable`. Licence errors use the licence field name (e.g. `state`).
- **Logout → Offline:** not implemented (default "no").

## Where it differs from the plan
- **Routing switches off on its own.** If an ordinary edit (status change, licence expiry or removal) makes a routable contact ineligible, routing turns off and a sync job is queued. A 422 is returned only when the request explicitly asks for `routing.routable: true`.
- **Deactivating frees the extension.** It is kept in `details.formerExtension`, so the number can be reused.
- **Status spelling.** `mloStatus` keeps WarpMeUI's own spelling (`"Active"`, `"On Leave"`). Routing uses a normalised copy (`active`, `on_leave`).
- **`livekit-token` is restricted.** It only grants a room the caller answered a transfer from in the last 2 hours.
- **The agent never waits long on the database.** `markAnswered` is capped at 800 ms before "connected" is sent to the customer. The booking and pre-qualification hooks run in the background.
- **Stuck transfers are closed.** A sweeper in the API process, running every 60 s, closes transfers stuck in `ringing` (for example after an agent crash).
- **Pre-qualification trigger.** `PREQUAL_COMPLETED` fires on `applyAusResult('approve_eligible')`. `sendPrequalLetterEmail` exists but nothing calls it, so the message says "Review completed with Ailana", not "Letter sent".
- **Wider compliance filter.** It also drops "guarantee", "N/S/E/W" addresses, apt/suite/PO box numbers and bare "123 Oak" endings, while keeping counts such as "3 months" or "2 kids".

## Known limitations
- **LA-208 (appended statements) won't fire yet.** `performMloTransfer` unsubscribes every track, the customer microphone included, and hibernates Ailana while it rings, so no transcripts arrive. The hook is in place for when Stage 6 keeps STT running (plan §6.4).
- **Presence is intent only.** An officer set to Away in WarpMeUI can still be rung by FS PBX; only the card audience respects the toggle. Phase 2 §6.3 fixes this.

## Tests
`npm test` (in `backend/`) now includes:

| Suite | What it covers | Needs a DB |
|---|---|---|
| `liveagent-unit` | tokens, roles, error format, DTO mapping, blockers, eligibility query, SSE fan-out | no |
| `liveagent-recap` | transfer card + compliance filter | no |
| `liveagent-flag-off` | hooks inert with the flag off | no |
| `liveagent-db` | the whole HTTP API, LISTEN/NOTIFY → SSE, transfer log, owner rules, booking hook | yes |

The DB suite skips unless `LIVEAGENT_TEST_DATABASE_URL` is set. Point it at a disposable database (setup commands are at the top of the test file). Never point it at a real database.

Two failures in the full suite are not caused by R1:
- With `SECTION_0_ENABLED=true` in `.env`, the older stage suites fail; they expect the demo flow.
- `section0-flag-off` fails on prompt edits that were uncommitted before this work.
