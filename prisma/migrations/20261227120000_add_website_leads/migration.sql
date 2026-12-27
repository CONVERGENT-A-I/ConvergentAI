-- CreateTable
CREATE TABLE "website_leads" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "institution" TEXT,
    "role" TEXT,
    "visitor_type" TEXT,
    "product_interest" TEXT,
    "summary" TEXT,
    "source" TEXT NOT NULL DEFAULT 'website-ailana',
    "consent_given" BOOLEAN NOT NULL DEFAULT false,
    "meeting_at" TIMESTAMP(3),
    "callback_window" TEXT,
    "last_room_name" TEXT,
    "digested_at" TIMESTAMP(3),
    "digest_batch" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "website_leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "website_sessions" (
    "id" TEXT NOT NULL,
    "room_name" TEXT NOT NULL,
    "lead_id" TEXT,
    "visitor_type" TEXT,
    "product_interest" TEXT,
    "pages_viewed" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "topics" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "engaged_by" TEXT,
    "returning_visitor" BOOLEAN NOT NULL DEFAULT false,
    "resumed" BOOLEAN NOT NULL DEFAULT false,
    "outcome" TEXT NOT NULL,
    "duration_seconds" INTEGER NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "ended_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "website_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "website_leads_email_idx" ON "website_leads"("email");

-- CreateIndex
CREATE INDEX "website_leads_phone_idx" ON "website_leads"("phone");

-- CreateIndex
CREATE INDEX "website_leads_created_at_idx" ON "website_leads"("created_at");

-- CreateIndex
CREATE INDEX "website_leads_digested_at_idx" ON "website_leads"("digested_at");

-- CreateIndex
CREATE INDEX "website_leads_digest_batch_idx" ON "website_leads"("digest_batch");

-- CreateIndex
CREATE UNIQUE INDEX "website_sessions_room_name_key" ON "website_sessions"("room_name");

-- CreateIndex
CREATE INDEX "website_sessions_started_at_idx" ON "website_sessions"("started_at");

-- CreateIndex
CREATE INDEX "website_sessions_outcome_idx" ON "website_sessions"("outcome");

-- AddForeignKey
ALTER TABLE "website_sessions" ADD CONSTRAINT "website_sessions_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "website_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

