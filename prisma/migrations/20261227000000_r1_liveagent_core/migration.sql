-- LiveAgent R1 core: tenancy, staff logins, contacts directory, notifications, transfer log.
-- Generated with `prisma migrate diff` and reviewed by hand. Must run AFTER
-- 20261209011226_section0_state_mlo_callbacks_missing_fields (creates mlo_transfers).
-- `appointments` already exists (hand-made migrations); only three columns + one index are added.

-- CreateEnum
CREATE TYPE "staff_role" AS ENUM ('LOAN_OFFICER', 'PROCESSOR', 'UNDERWRITER', 'SME', 'MANAGER', 'ADMIN');

-- CreateEnum
CREATE TYPE "presence_status" AS ENUM ('AVAILABLE', 'AWAY', 'OFFLINE');

-- CreateEnum
CREATE TYPE "contact_type" AS ENUM ('LOAN_OFFICER', 'PROCESSOR', 'UNDERWRITER', 'SME', 'BRANCH', 'COMPANY', 'INTERNAL');

-- CreateEnum
CREATE TYPE "sync_job_status" AS ENUM ('PENDING', 'RUNNING', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "notification_type" AS ENUM ('TRANSFER_CONNECTED', 'TRANSFER_MISSED', 'CALLBACK_BOOKED', 'PREQUAL_COMPLETED', 'MISSED_CALL', 'SYSTEM_ALERT');

-- AlterTable
ALTER TABLE "applications" ADD COLUMN     "tenant_id" TEXT;

-- AlterTable
ALTER TABLE "mlo_transfers" ADD COLUMN     "agent_nmls" TEXT,
ADD COLUMN     "agents_rung" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "answered_at" TIMESTAMP(3),
ADD COLUMN     "answered_staff_user_id" TEXT,
ADD COLUMN     "appended" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "audience_staff_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "card" JSONB,
ADD COLUMN     "ended_at" TIMESTAMP(3),
ADD COLUMN     "failed_offers" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "failure_reason" TEXT,
ADD COLUMN     "queue_extension" TEXT,
ADD COLUMN     "queue_name" TEXT,
ADD COLUMN     "ringing_at" TIMESTAMP(3),
ADD COLUMN     "room_name" TEXT,
ADD COLUMN     "segments_played" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "state_code" TEXT,
ADD COLUMN     "tenant_id" TEXT,
ALTER COLUMN "application_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "assigned_staff_user_id" TEXT,
ADD COLUMN     "mlo_transfer_id" TEXT,
ADD COLUMN     "tenant_id" TEXT;

-- CreateTable
CREATE TABLE "tenants" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tenants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "staff_users" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "contact_id" TEXT,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "staff_role" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "presence" "presence_status" NOT NULL DEFAULT 'OFFLINE',
    "presence_updated_at" TIMESTAMP(3),
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "staff_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contacts" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "type" "contact_type" NOT NULL,
    "company_id" TEXT,
    "branch_id" TEXT,
    "first_name" TEXT,
    "last_name" TEXT,
    "org_name" TEXT,
    "title" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "mobile_phone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'active',
    "routable" BOOLEAN NOT NULL DEFAULT false,
    "service_zips" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "service_cities" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "specialty_tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "extension" TEXT,
    "fspbx_agent_id" TEXT,
    "nmls_id" TEXT,
    "nmls_status" TEXT NOT NULL DEFAULT 'unchecked',
    "nmls_verified_on" TIMESTAMP(3),
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contact_licenses" (
    "id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "state_code" TEXT NOT NULL,
    "license_number" TEXT,
    "license_type" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "effective_on" TIMESTAMP(3),
    "expires_on" TIMESTAMP(3),
    "last_verified_on" TIMESTAMP(3),
    "verification_source" TEXT,
    "details" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contact_licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "directory_sync_jobs" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "sync_job_status" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "directory_sync_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "directory_audit" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "contact_id" TEXT NOT NULL,
    "actor_user_id" TEXT,
    "action" TEXT NOT NULL,
    "changes" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "directory_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "tenant_id" TEXT NOT NULL,
    "staff_user_id" TEXT NOT NULL,
    "type" "notification_type" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "is_read" BOOLEAN NOT NULL DEFAULT false,
    "related_entity_type" TEXT,
    "related_entity_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "tenants_slug_key" ON "tenants"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "staff_users_contact_id_key" ON "staff_users"("contact_id");

-- CreateIndex
CREATE UNIQUE INDEX "staff_users_email_key" ON "staff_users"("email");

-- CreateIndex
CREATE INDEX "staff_users_tenant_id_role_idx" ON "staff_users"("tenant_id", "role");

-- CreateIndex
CREATE INDEX "contacts_tenant_id_type_idx" ON "contacts"("tenant_id", "type");

-- CreateIndex
CREATE INDEX "contacts_tenant_id_routable_idx" ON "contacts"("tenant_id", "routable");

-- CreateIndex
CREATE INDEX "contacts_tenant_id_phone_idx" ON "contacts"("tenant_id", "phone");

-- CreateIndex
CREATE INDEX "contacts_tenant_id_mobile_phone_idx" ON "contacts"("tenant_id", "mobile_phone");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_tenant_id_extension_key" ON "contacts"("tenant_id", "extension");

-- CreateIndex
CREATE UNIQUE INDEX "contacts_tenant_id_type_nmls_id_key" ON "contacts"("tenant_id", "type", "nmls_id");

-- CreateIndex
CREATE INDEX "contact_licenses_state_code_status_idx" ON "contact_licenses"("state_code", "status");

-- CreateIndex
CREATE UNIQUE INDEX "contact_licenses_contact_id_state_code_key" ON "contact_licenses"("contact_id", "state_code");

-- CreateIndex
CREATE INDEX "directory_sync_jobs_status_created_at_idx" ON "directory_sync_jobs"("status", "created_at");

-- CreateIndex
CREATE INDEX "directory_sync_jobs_contact_id_idx" ON "directory_sync_jobs"("contact_id");

-- CreateIndex
CREATE INDEX "directory_audit_tenant_id_created_at_idx" ON "directory_audit"("tenant_id", "created_at");

-- CreateIndex
CREATE INDEX "directory_audit_contact_id_idx" ON "directory_audit"("contact_id");

-- CreateIndex
CREATE INDEX "notifications_staff_user_id_is_read_created_at_idx" ON "notifications"("staff_user_id", "is_read", "created_at");

-- CreateIndex
CREATE INDEX "applications_tenant_id_idx" ON "applications"("tenant_id");

-- CreateIndex
CREATE INDEX "mlo_transfers_tenant_id_transferred_at_idx" ON "mlo_transfers"("tenant_id", "transferred_at");

-- CreateIndex
CREATE INDEX "mlo_transfers_room_name_idx" ON "mlo_transfers"("room_name");

-- CreateIndex
CREATE INDEX "mlo_transfers_outcome_ringing_at_idx" ON "mlo_transfers"("outcome", "ringing_at");

-- CreateIndex
CREATE INDEX "appointments_assigned_staff_user_id_start_time_utc_idx" ON "appointments"("assigned_staff_user_id", "start_time_utc");

-- AddForeignKey
ALTER TABLE "applications" ADD CONSTRAINT "applications_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_users" ADD CONSTRAINT "staff_users_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "staff_users" ADD CONSTRAINT "staff_users_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_tenant_id_fkey" FOREIGN KEY ("tenant_id") REFERENCES "tenants"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contacts" ADD CONSTRAINT "contacts_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contact_licenses" ADD CONSTRAINT "contact_licenses_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_staff_user_id_fkey" FOREIGN KEY ("staff_user_id") REFERENCES "staff_users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

