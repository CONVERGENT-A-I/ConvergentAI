-- Section 0 state, MLO transfers, scheduled callbacks, and missing fact fields
-- Generated: 2026-12-09

-- ── 1. Application: track + section0_completed_at ────────────────────────────
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "track" TEXT;
ALTER TABLE "applications" ADD COLUMN IF NOT EXISTS "section0_completed_at" TIMESTAMP(3);
ALTER TABLE "applications" ALTER COLUMN "current_stage" SET DEFAULT '0';

-- ── 2. Stage2: credit detail columns ─────────────────────────────────────────
ALTER TABLE "stage2_pre_qualification" ADD COLUMN IF NOT EXISTS "credit_score" INTEGER;
ALTER TABLE "stage2_pre_qualification" ADD COLUMN IF NOT EXISTS "credit_score_approx" BOOLEAN;
ALTER TABLE "stage2_pre_qualification" ADD COLUMN IF NOT EXISTS "credit_tier" TEXT;
ALTER TABLE "stage2_pre_qualification" ADD COLUMN IF NOT EXISTS "co_borrower_credit_range" TEXT;
ALTER TABLE "stage2_pre_qualification" ADD COLUMN IF NOT EXISTS "co_borrower_credit_score" INTEGER;
ALTER TABLE "stage2_pre_qualification" ADD COLUMN IF NOT EXISTS "co_borrower_credit_score_approx" BOOLEAN;

-- ── 3. New enum: callback_status ─────────────────────────────────────────────
DO $$ BEGIN
  CREATE TYPE "callback_status" AS ENUM ('PENDING', 'CONFIRMED', 'RESCHEDULED', 'CANCELLED', 'COMPLETED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- ── 4. ErrorType enum: add FSPBX + Google Calendar entries ───────────────────
DO $$ BEGIN
  ALTER TYPE "error_type" ADD VALUE 'API_FAILURE_FSPBX';
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
  ALTER TYPE "error_type" ADD VALUE 'API_FAILURE_GOOGLE_CALENDAR';
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- ── 5. section0_state table ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "section0_state" (
  "id"                          TEXT        NOT NULL,
  "application_id"              TEXT        NOT NULL,

  -- Track resolution
  "track"                       TEXT,
  "refinance_subtype"           TEXT,

  -- Router state (Section0State from router.ts)
  "intent_asked"                BOOLEAN     NOT NULL DEFAULT false,
  "clarify_asked"               TEXT[]      NOT NULL DEFAULT ARRAY[]::TEXT[],
  "unclear_count"               INTEGER     NOT NULL DEFAULT 0,
  "track_set"                   BOOLEAN     NOT NULL DEFAULT false,
  "holdout_routed"              BOOLEAN     NOT NULL DEFAULT false,
  "holdout_kind"                TEXT,
  "transfer_pending"            BOOLEAN     NOT NULL DEFAULT false,

  -- Fact ledger + sync state
  "fact_ledger"                 JSONB       NOT NULL DEFAULT '{}',
  "synced_map"                  JSONB       NOT NULL DEFAULT '{}',
  "followups_asked"             TEXT[]      NOT NULL DEFAULT ARRAY[]::TEXT[],
  "quick_checks_asked"          TEXT[]      NOT NULL DEFAULT ARRAY[]::TEXT[],

  -- Goal
  "goal_primary"                TEXT,
  "goal_secondary"              TEXT,
  "goal_refi_purpose"           TEXT,

  -- Borrower
  "borrower_first_time_buyer"   BOOLEAN,
  "borrower_existing_member"    BOOLEAN,

  -- Co-borrower
  "co_borrower_relationship"    TEXT,
  "co_borrower_role"            TEXT,

  -- Employment
  "employment_occupation"       TEXT,
  "employment_new_job"          JSONB,

  -- Credit (structured)
  "credit_borrower"             JSONB,
  "credit_co_borrower"          JSONB,
  "credit_events"               JSONB       NOT NULL DEFAULT '[]',

  -- Income / debt / funds detail
  "income_borrower_detail"      JSONB,
  "income_co_borrower_detail"   JSONB,
  "debt_items"                  JSONB,
  "funds_sources"               JSONB,

  -- Housing
  "housing_properties_owned"    INTEGER,
  "housing_retained_home"       JSONB,

  -- Property
  "property_units"              INTEGER,
  "property_projected_rent"     DECIMAL(10,2),
  "property_rental_plan"        BOOLEAN,

  -- Military
  "military_years"              INTEGER,

  -- Refinance
  "refi_purchase_year"          INTEGER,
  "refi_keep_first"             BOOLEAN,

  -- Equity
  "equity_paid_off"             BOOLEAN,

  -- Situation
  "situation_relocation"        JSONB,
  "situation_divorce_buyout"    BOOLEAN,
  "situation_inherited_home"    BOOLEAN,
  "situation_delinquent_months" INTEGER,
  "situation_job_loss"          BOOLEAN,
  "situation_preapproval_letter" BOOLEAN,
  "situation_competitor_offer"  BOOLEAN,
  "situation_building_home"     BOOLEAN,

  "created_at"                  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"                  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "section0_state_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "section0_state_application_id_key"
  ON "section0_state"("application_id");
CREATE INDEX IF NOT EXISTS "section0_state_track_idx"
  ON "section0_state"("track");
CREATE INDEX IF NOT EXISTS "section0_state_goal_primary_idx"
  ON "section0_state"("goal_primary");

ALTER TABLE "section0_state"
  ADD CONSTRAINT "section0_state_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- ── 6. mlo_transfers table ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "mlo_transfers" (
  "id"              TEXT         NOT NULL,
  "application_id"  TEXT         NOT NULL,
  "session_id"      TEXT,
  "transferred_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "summary"         TEXT         NOT NULL,
  "fspbx_call_id"   TEXT,
  "outcome"         TEXT,
  "agent_name"      TEXT,
  "agent_extension" TEXT,

  CONSTRAINT "mlo_transfers_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "mlo_transfers_application_id_idx"
  ON "mlo_transfers"("application_id");
CREATE INDEX IF NOT EXISTS "mlo_transfers_transferred_at_idx"
  ON "mlo_transfers"("transferred_at");

ALTER TABLE "mlo_transfers"
  ADD CONSTRAINT "mlo_transfers_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

-- ── 7. scheduled_callbacks table ─────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS "scheduled_callbacks" (
  "id"                      TEXT             NOT NULL,
  "application_id"          TEXT             NOT NULL,
  "session_id"              TEXT,
  "requested_day"           TEXT             NOT NULL,
  "requested_time"          TEXT             NOT NULL,
  "time_zone"               TEXT             NOT NULL,
  "resolved_date"           TEXT,
  "status"                  "callback_status" NOT NULL DEFAULT 'PENDING',
  "google_calendar_event_id" TEXT,
  "queue_extension"         TEXT,
  "state_code"              TEXT,
  "created_at"              TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"              TIMESTAMP(3)     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "confirmed_at"            TIMESTAMP(3),
  "cancelled_at"            TIMESTAMP(3),

  CONSTRAINT "scheduled_callbacks_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "scheduled_callbacks_application_id_idx"
  ON "scheduled_callbacks"("application_id");
CREATE INDEX IF NOT EXISTS "scheduled_callbacks_status_idx"
  ON "scheduled_callbacks"("status");
CREATE INDEX IF NOT EXISTS "scheduled_callbacks_resolved_date_idx"
  ON "scheduled_callbacks"("resolved_date");

ALTER TABLE "scheduled_callbacks"
  ADD CONSTRAINT "scheduled_callbacks_application_id_fkey"
  FOREIGN KEY ("application_id") REFERENCES "applications"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
