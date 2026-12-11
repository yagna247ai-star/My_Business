-- docs/specs/INTERVIEWIQ_SPEC.md & docs/specs/INTERVIEWIQ_PLAN.md (Phase 1 DB layer).
-- Additive only: 17 new InterviewIQ tables, their indexes and foreign keys.
-- No existing table (including opportunities, xp_ledger, streaks, badges, user_badges, users, tenants, files)
-- is altered or dropped. No Phase 2 EmailConnection / OAuth token table or raw email body column is created.
-- Final decisions reflected in defaults:
--   1) verified adults only (adultVerifiedAt); 2) pasted JDs / manual only (sourceType='manual', subscriptions disabled);
--   3) email intake pasted text only (intakeMode='paste', forwarding alias deferred/disabled);
--   4) AI provider none by default (aiProvider='none', per-request CareerConsent);
--   5) retention defaults: resumes/debriefs/practice/matches 365 days (12 months inactive or user delete),
--      email-derived metadata 90 days, no raw email bodies;
--   6) market figures left out of main screens (showOnMainScreens=false);
--   7) 5-dimension equal-weight scoring (weight=1.0), no pass/fail verdict column;
--   8) separate InterviewIQ gamification ledger (gamificationEnabled=false opt-in).
-- Safe to run twice (idempotent IF NOT EXISTS + duplicate_object guards).
-- NOT applied by hand: `prisma migrate deploy` runs it after review and Vishal's approval.

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_profiles" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "targetRoles" TEXT NOT NULL DEFAULT '["data_architect"]',
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
    "locale" TEXT NOT NULL DEFAULT 'en',
    "gamificationEnabled" BOOLEAN NOT NULL DEFAULT false,
    "aiProvider" TEXT NOT NULL DEFAULT 'none',
    "adultVerifiedAt" TIMESTAMP(3),
    "lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resumeDebriefRetentionDays" INTEGER NOT NULL DEFAULT 365,
    "emailMetadataRetentionDays" INTEGER NOT NULL DEFAULT 90,
    "retentionPolicyVersion" TEXT NOT NULL DEFAULT 'v1',
    "deletionRequestedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_resumes" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sourceFileId" TEXT,
    "plainText" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "retentionDays" INTEGER NOT NULL DEFAULT 365,
    "retentionExpiresAt" TIMESTAMP(3),
    "legalHoldUntil" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_resumes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_resume_versions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "resumeId" TEXT NOT NULL,
    "opportunityId" TEXT,
    "parentVersionId" TEXT,
    "label" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "changeSummary" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "reviewedAt" TIMESTAMP(3),
    "retentionDays" INTEGER NOT NULL DEFAULT 365,
    "retentionExpiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interviewiq_resume_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_opportunities" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "company" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "location" TEXT,
    "workMode" TEXT,
    "description" TEXT,
    "url" TEXT,
    "sourceType" TEXT NOT NULL DEFAULT 'manual',
    "sourceKey" TEXT,
    "sourceFetchedAt" TIMESTAMP(3),
    "stage" TEXT NOT NULL DEFAULT 'saved',
    "nextAction" TEXT,
    "nextActionAt" TIMESTAMP(3),
    "notes" TEXT,
    "discoveredAt" TIMESTAMP(3),
    "appliedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "retentionDays" INTEGER NOT NULL DEFAULT 365,
    "retentionExpiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_opportunities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_opportunity_stage_events" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "fromStage" TEXT,
    "toStage" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interviewiq_opportunity_stage_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_job_source_subscriptions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "cadence" TEXT NOT NULL DEFAULT 'manual',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "lastFetchedAt" TIMESTAMP(3),
    "lastStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_job_source_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_resume_matches" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "resumeVersionId" TEXT NOT NULL,
    "rubricVersion" TEXT NOT NULL,
    "aiProvider" TEXT NOT NULL DEFAULT 'none',
    "alignmentScore" DOUBLE PRECISION,
    "confidence" DOUBLE PRECISION,
    "atsKeywordCoverage" DOUBLE PRECISION,
    "semanticScopeFit" DOUBLE PRECISION,
    "dimensions" TEXT NOT NULL DEFAULT '{}',
    "matchedEvidence" TEXT NOT NULL DEFAULT '[]',
    "gaps" TEXT NOT NULL DEFAULT '[]',
    "processingConsentId" TEXT,
    "retentionDays" INTEGER NOT NULL DEFAULT 365,
    "retentionExpiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interviewiq_resume_matches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_consents" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT '{}',
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "noticeVersion" TEXT NOT NULL,
    "legalHoldUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interviewiq_consents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_email_aliases" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "addressHash" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "disabledAt" TIMESTAMP(3),
    "retentionDays" INTEGER NOT NULL DEFAULT 90,
    "retentionExpiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "interviewiq_email_aliases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_email_imports" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "aliasId" TEXT,
    "opportunityId" TEXT,
    "intakeMode" TEXT NOT NULL DEFAULT 'paste',
    "idempotencyKey" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3),
    "senderDomain" TEXT,
    "extractedFields" TEXT NOT NULL DEFAULT '{}',
    "confidence" DOUBLE PRECISION,
    "confirmedAt" TIMESTAMP(3),
    "retentionDays" INTEGER NOT NULL DEFAULT 90,
    "retentionExpiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interviewiq_email_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_role_competencies" (
    "id" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "dimensionKey" TEXT,
    "weight" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "rubricVersion" TEXT NOT NULL,
    "sourceRef" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_role_competencies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_readiness_tasks" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "competencyId" TEXT NOT NULL,
    "debriefId" TEXT,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'drill',
    "status" TEXT NOT NULL DEFAULT 'todo',
    "dueAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "sourceRef" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_readiness_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_practice_sessions" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "opportunityId" TEXT,
    "roleKey" TEXT NOT NULL,
    "roundType" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'in_progress',
    "overallFeedback" TEXT,
    "retentionDays" INTEGER NOT NULL DEFAULT 365,
    "retentionExpiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_practice_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_practice_attempts" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "answerText" TEXT,
    "rubricVersion" TEXT NOT NULL DEFAULT 'v1',
    "rubricScores" TEXT NOT NULL DEFAULT '{}',
    "evidenceNotes" TEXT,
    "feedback" TEXT,
    "durationSec" INTEGER,
    "retentionDays" INTEGER NOT NULL DEFAULT 365,
    "retentionExpiresAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interviewiq_practice_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_debriefs" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "interviewAt" TIMESTAMP(3) NOT NULL,
    "roundType" TEXT,
    "wentWell" TEXT NOT NULL,
    "difficulties" TEXT NOT NULL,
    "unanswered" TEXT,
    "feedbackReceived" TEXT,
    "confidence" INTEGER,
    "nextPlan" TEXT NOT NULL,
    "readinessAppliedAt" TIMESTAMP(3),
    "retentionDays" INTEGER NOT NULL DEFAULT 365,
    "retentionExpiresAt" TIMESTAMP(3),
    "legalHoldUntil" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_debriefs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_activities" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "activityType" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "idempotencyKey" TEXT NOT NULL,
    "xpAwarded" INTEGER NOT NULL DEFAULT 0,
    "metadata" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interviewiq_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "interviewiq_market_research_items" (
    "id" TEXT NOT NULL,
    "roleKey" TEXT NOT NULL,
    "region" TEXT NOT NULL,
    "seniority" TEXT NOT NULL,
    "finding" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceTitle" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "checkedAt" TIMESTAMP(3) NOT NULL,
    "confidence" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "editorStatus" TEXT NOT NULL DEFAULT 'draft',
    "showOnMainScreens" BOOLEAN NOT NULL DEFAULT false,
    "unverifiedQualification" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviewiq_market_research_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_profiles_userId_idx" ON "interviewiq_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_profiles_tenantId_userId_key" ON "interviewiq_profiles"("tenantId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_resumes_tenantId_userId_status_idx" ON "interviewiq_resumes"("tenantId", "userId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_resumes_tenantId_userId_contentHash_idx" ON "interviewiq_resumes"("tenantId", "userId", "contentHash");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_resumes_id_tenantId_userId_key" ON "interviewiq_resumes"("id", "tenantId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_resume_versions_tenantId_userId_resumeId_idx" ON "interviewiq_resume_versions"("tenantId", "userId", "resumeId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_resume_versions_tenantId_userId_opportunityId_idx" ON "interviewiq_resume_versions"("tenantId", "userId", "opportunityId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_resume_versions_id_tenantId_userId_key" ON "interviewiq_resume_versions"("id", "tenantId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_opportunities_tenantId_userId_stage_idx" ON "interviewiq_opportunities"("tenantId", "userId", "stage");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_opportunities_tenantId_userId_archivedAt_idx" ON "interviewiq_opportunities"("tenantId", "userId", "archivedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_opportunities_id_tenantId_userId_key" ON "interviewiq_opportunities"("id", "tenantId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_opportunities_tenantId_userId_sourceType_source_key" ON "interviewiq_opportunities"("tenantId", "userId", "sourceType", "sourceKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_opportunity_stage_events_tenantId_userId_opport_idx" ON "interviewiq_opportunity_stage_events"("tenantId", "userId", "opportunityId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_job_source_subscriptions_tenantId_userId_enable_idx" ON "interviewiq_job_source_subscriptions"("tenantId", "userId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_job_source_subscriptions_tenantId_userId_source_key" ON "interviewiq_job_source_subscriptions"("tenantId", "userId", "sourceType", "sourceUrl");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_resume_matches_tenantId_userId_opportunityId_cr_idx" ON "interviewiq_resume_matches"("tenantId", "userId", "opportunityId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_resume_matches_tenantId_userId_resumeVersionId_idx" ON "interviewiq_resume_matches"("tenantId", "userId", "resumeVersionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_consents_tenantId_userId_purpose_revokedAt_idx" ON "interviewiq_consents"("tenantId", "userId", "purpose", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_email_aliases_addressHash_key" ON "interviewiq_email_aliases"("addressHash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_email_aliases_tenantId_userId_enabled_idx" ON "interviewiq_email_aliases"("tenantId", "userId", "enabled");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_email_aliases_id_tenantId_userId_key" ON "interviewiq_email_aliases"("id", "tenantId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_email_imports_tenantId_userId_confirmedAt_idx" ON "interviewiq_email_imports"("tenantId", "userId", "confirmedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_email_imports_tenantId_userId_aliasId_idx" ON "interviewiq_email_imports"("tenantId", "userId", "aliasId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_email_imports_tenantId_userId_idempotencyKey_key" ON "interviewiq_email_imports"("tenantId", "userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_role_competencies_roleKey_active_rubricVersion_idx" ON "interviewiq_role_competencies"("roleKey", "active", "rubricVersion");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_role_competencies_roleKey_code_rubricVersion_key" ON "interviewiq_role_competencies"("roleKey", "code", "rubricVersion");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_readiness_tasks_tenantId_userId_roleKey_status_idx" ON "interviewiq_readiness_tasks"("tenantId", "userId", "roleKey", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_readiness_tasks_tenantId_userId_competencyId_idx" ON "interviewiq_readiness_tasks"("tenantId", "userId", "competencyId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_practice_sessions_tenantId_userId_roleKey_statu_idx" ON "interviewiq_practice_sessions"("tenantId", "userId", "roleKey", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_practice_sessions_tenantId_userId_opportunityId_idx" ON "interviewiq_practice_sessions"("tenantId", "userId", "opportunityId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_practice_sessions_id_tenantId_userId_key" ON "interviewiq_practice_sessions"("id", "tenantId", "userId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_practice_attempts_tenantId_userId_sessionId_cre_idx" ON "interviewiq_practice_attempts"("tenantId", "userId", "sessionId", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_debriefs_tenantId_userId_opportunityId_intervie_idx" ON "interviewiq_debriefs"("tenantId", "userId", "opportunityId", "interviewAt");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_activities_idempotencyKey_key" ON "interviewiq_activities"("idempotencyKey");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_activities_tenantId_userId_occurredAt_idx" ON "interviewiq_activities"("tenantId", "userId", "occurredAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_activities_tenantId_userId_entityType_entityId_idx" ON "interviewiq_activities"("tenantId", "userId", "entityType", "entityId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_market_research_items_roleKey_region_seniority__idx" ON "interviewiq_market_research_items"("roleKey", "region", "seniority", "editorStatus");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "interviewiq_market_research_items_checkedAt_idx" ON "interviewiq_market_research_items"("checkedAt");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_profiles" ADD CONSTRAINT "interviewiq_profiles_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_profiles" ADD CONSTRAINT "interviewiq_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resumes" ADD CONSTRAINT "interviewiq_resumes_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resumes" ADD CONSTRAINT "interviewiq_resumes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resumes" ADD CONSTRAINT "interviewiq_resumes_sourceFileId_fkey" FOREIGN KEY ("sourceFileId") REFERENCES "files"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_versions" ADD CONSTRAINT "interviewiq_resume_versions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_versions" ADD CONSTRAINT "interviewiq_resume_versions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_versions" ADD CONSTRAINT "interviewiq_resume_versions_resumeId_tenantId_userId_fkey" FOREIGN KEY ("resumeId", "tenantId", "userId") REFERENCES "interviewiq_resumes"("id", "tenantId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_versions" ADD CONSTRAINT "interviewiq_resume_versions_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "interviewiq_opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_versions" ADD CONSTRAINT "interviewiq_resume_versions_parentVersionId_fkey" FOREIGN KEY ("parentVersionId") REFERENCES "interviewiq_resume_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_opportunities" ADD CONSTRAINT "interviewiq_opportunities_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_opportunities" ADD CONSTRAINT "interviewiq_opportunities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_opportunity_stage_events" ADD CONSTRAINT "interviewiq_opportunity_stage_events_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_opportunity_stage_events" ADD CONSTRAINT "interviewiq_opportunity_stage_events_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_opportunity_stage_events" ADD CONSTRAINT "interviewiq_opportunity_stage_events_opportunityId_tenantI_fkey" FOREIGN KEY ("opportunityId", "tenantId", "userId") REFERENCES "interviewiq_opportunities"("id", "tenantId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_job_source_subscriptions" ADD CONSTRAINT "interviewiq_job_source_subscriptions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_job_source_subscriptions" ADD CONSTRAINT "interviewiq_job_source_subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_matches" ADD CONSTRAINT "interviewiq_resume_matches_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_matches" ADD CONSTRAINT "interviewiq_resume_matches_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_matches" ADD CONSTRAINT "interviewiq_resume_matches_opportunityId_tenantId_userId_fkey" FOREIGN KEY ("opportunityId", "tenantId", "userId") REFERENCES "interviewiq_opportunities"("id", "tenantId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_matches" ADD CONSTRAINT "interviewiq_resume_matches_resumeVersionId_tenantId_userId_fkey" FOREIGN KEY ("resumeVersionId", "tenantId", "userId") REFERENCES "interviewiq_resume_versions"("id", "tenantId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_resume_matches" ADD CONSTRAINT "interviewiq_resume_matches_processingConsentId_fkey" FOREIGN KEY ("processingConsentId") REFERENCES "interviewiq_consents"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_consents" ADD CONSTRAINT "interviewiq_consents_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_consents" ADD CONSTRAINT "interviewiq_consents_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_email_aliases" ADD CONSTRAINT "interviewiq_email_aliases_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_email_aliases" ADD CONSTRAINT "interviewiq_email_aliases_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_email_imports" ADD CONSTRAINT "interviewiq_email_imports_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_email_imports" ADD CONSTRAINT "interviewiq_email_imports_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_email_imports" ADD CONSTRAINT "interviewiq_email_imports_aliasId_fkey" FOREIGN KEY ("aliasId") REFERENCES "interviewiq_email_aliases"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_email_imports" ADD CONSTRAINT "interviewiq_email_imports_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "interviewiq_opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_readiness_tasks" ADD CONSTRAINT "interviewiq_readiness_tasks_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_readiness_tasks" ADD CONSTRAINT "interviewiq_readiness_tasks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_readiness_tasks" ADD CONSTRAINT "interviewiq_readiness_tasks_competencyId_fkey" FOREIGN KEY ("competencyId") REFERENCES "interviewiq_role_competencies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_readiness_tasks" ADD CONSTRAINT "interviewiq_readiness_tasks_debriefId_fkey" FOREIGN KEY ("debriefId") REFERENCES "interviewiq_debriefs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_practice_sessions" ADD CONSTRAINT "interviewiq_practice_sessions_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_practice_sessions" ADD CONSTRAINT "interviewiq_practice_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_practice_sessions" ADD CONSTRAINT "interviewiq_practice_sessions_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "interviewiq_opportunities"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_practice_attempts" ADD CONSTRAINT "interviewiq_practice_attempts_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_practice_attempts" ADD CONSTRAINT "interviewiq_practice_attempts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_practice_attempts" ADD CONSTRAINT "interviewiq_practice_attempts_sessionId_tenantId_userId_fkey" FOREIGN KEY ("sessionId", "tenantId", "userId") REFERENCES "interviewiq_practice_sessions"("id", "tenantId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_debriefs" ADD CONSTRAINT "interviewiq_debriefs_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_debriefs" ADD CONSTRAINT "interviewiq_debriefs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_debriefs" ADD CONSTRAINT "interviewiq_debriefs_opportunityId_tenantId_userId_fkey" FOREIGN KEY ("opportunityId", "tenantId", "userId") REFERENCES "interviewiq_opportunities"("id", "tenantId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_activities" ADD CONSTRAINT "interviewiq_activities_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "tenants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "interviewiq_activities" ADD CONSTRAINT "interviewiq_activities_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

