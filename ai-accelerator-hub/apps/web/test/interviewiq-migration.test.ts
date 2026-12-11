import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Prisma } from '@prisma/client';

const PRISMA_DIR = join(__dirname, '../../../packages/db/prisma');
const sql = readFileSync(join(PRISMA_DIR, 'migrations/0033_interviewiq/migration.sql'), 'utf8');
const code = sql
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const schema = readFileSync(join(PRISMA_DIR, 'schema.prisma'), 'utf8');

const OWNED_TABLES = [
  'interviewiq_profiles',
  'interviewiq_resumes',
  'interviewiq_resume_versions',
  'interviewiq_opportunities',
  'interviewiq_opportunity_stage_events',
  'interviewiq_job_source_subscriptions',
  'interviewiq_resume_matches',
  'interviewiq_consents',
  'interviewiq_email_aliases',
  'interviewiq_email_imports',
  'interviewiq_readiness_tasks',
  'interviewiq_practice_sessions',
  'interviewiq_practice_attempts',
  'interviewiq_debriefs',
  'interviewiq_activities',
] as const;

const SHARED_CATALOG_TABLES = [
  'interviewiq_role_competencies',
  'interviewiq_market_research_items',
] as const;

const ALL_TABLES = [...OWNED_TABLES, ...SHARED_CATALOG_TABLES] as const;

const PHASE1_MODELS = [
  'InterviewIQProfile',
  'CareerResume',
  'ResumeVersion',
  'CareerOpportunity',
  'OpportunityStageEvent',
  'JobSourceSubscription',
  'ResumeMatch',
  'CareerConsent',
  'EmailAlias',
  'EmailImport',
  'RoleCompetency',
  'ReadinessTask',
  'PracticeSession',
  'PracticeAttempt',
  'InterviewDebrief',
  'InterviewIQActivity',
  'MarketResearchItem',
] as const;

function tableBlock(tableName: string): string {
  const match = code.match(new RegExp(`CREATE TABLE IF NOT EXISTS "${tableName}" \\(([\\s\\S]*?)\\n\\);`));
  expect(match, `missing CREATE TABLE block for ${tableName}`).not.toBeNull();
  return match![1];
}

describe('migration 0033_interviewiq is additive, idempotent, and matches schema.prisma', () => {
  it('has no DROP, DELETE, UPDATE, TRUNCATE, RENAME, or column changes on existing tables', () => {
    const stmts = code.replace(/ON (DELETE|UPDATE) (CASCADE|SET NULL|RESTRICT)/gi, '');
    for (const bad of [
      /\bDROP\b/i,
      /\bDELETE\b/i,
      /\bUPDATE\b/i,
      /\bTRUNCATE\b/i,
      /\bRENAME\b/i,
      /ALTER\s+TABLE\s+"?\w+"?\s+(ALTER|DROP|RENAME|ADD\s+COLUMN)/i,
    ]) {
      expect(stmts, String(bad)).not.toMatch(bad);
    }
  });

  it('every CREATE TABLE and CREATE INDEX uses IF NOT EXISTS', () => {
    const creates = code.match(/CREATE\s+(UNIQUE\s+)?(TABLE|INDEX)\b[^\n]*/gi) ?? [];
    expect(creates.length).toBeGreaterThan(ALL_TABLES.length);
    for (const stmt of creates) {
      expect(stmt, stmt).toMatch(/IF NOT EXISTS/i);
    }
  });

  it('every foreign key sits inside a duplicate_object guard so running twice is harmless', () => {
    const fks = code.match(/ALTER TABLE[^;]*ADD CONSTRAINT[^;]*;/g) ?? [];
    expect(fks.length).toBeGreaterThanOrEqual(40);
    for (const fk of fks) {
      const at = code.indexOf(fk);
      expect(code.slice(Math.max(0, at - 20), at), fk).toMatch(/DO \$\$ BEGIN\s*$/);
      expect(code.slice(at + fk.length, at + fk.length + 80), fk).toMatch(
        /EXCEPTION WHEN duplicate_object THEN NULL; END \$\$;/,
      );
    }
  });

  it('creates the exact 17 Phase 1 tables and touches no existing Hub tables', () => {
    const created = [...code.matchAll(/CREATE TABLE IF NOT EXISTS "(\w+)"/g)].map((m) => m[1]);
    expect(created.sort()).toEqual([...ALL_TABLES].sort());
    for (const table of ALL_TABLES) {
      expect(schema, table).toContain(`@@map("${table}")`);
    }
    // Existing Hub tables must not be altered by this migration.
    for (const untouched of ['opportunities', 'xp_ledger', 'streaks', 'badges', 'user_badges', 'leaderboard_snapshots']) {
      expect(code).not.toMatch(new RegExp(`ALTER TABLE "${untouched}"`));
      expect(code).not.toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS "${untouched}"`));
    }
  });

  it('generated Prisma Client DMMF contains all 17 Phase 1 models and excludes Phase 2 EmailConnection', () => {
    const modelNames = new Set(Prisma.dmmf.datamodel.models.map((m) => m.name));
    for (const name of PHASE1_MODELS) {
      expect(modelNames.has(name), `missing Prisma model ${name}`).toBe(true);
    }
    expect(modelNames.has('EmailConnection')).toBe(false);
    expect(code).not.toMatch(/email_connections/i);
  });
});

describe('per-user & per-tenant isolation and DB-level relational constraints (AC-1, AC-18)', () => {
  it('every user-owned table has NOT NULL tenantId and userId with CASCADE FKs and owner-scoped index', () => {
    for (const table of OWNED_TABLES) {
      const block = tableBlock(table);
      expect(block, `${table} tenantId`).toContain('"tenantId" TEXT NOT NULL');
      expect(block, `${table} userId`).toContain('"userId" TEXT NOT NULL');

      expect(code, `${table} tenant FK`).toMatch(
        new RegExp(
          `ALTER TABLE "${table}" ADD CONSTRAINT "${table}_tenantId_fkey" FOREIGN KEY \\("tenantId"\\) REFERENCES "tenants"\\("id"\\) ON DELETE CASCADE`,
        ),
      );
      expect(code, `${table} user FK`).toMatch(
        new RegExp(
          `ALTER TABLE "${table}" ADD CONSTRAINT "${table}_userId_fkey" FOREIGN KEY \\("userId"\\) REFERENCES "users"\\("id"\\) ON DELETE CASCADE`,
        ),
      );
      expect(code, `${table} owner-scoped index`).toMatch(
        new RegExp(`CREATE (UNIQUE )?INDEX IF NOT EXISTS "[^"]+" ON "${table}"\\("tenantId", "userId"`),
      );
    }
  });

  it('shared catalog tables contain no user-private userId column', () => {
    for (const table of SHARED_CATALOG_TABLES) {
      expect(tableBlock(table), table).not.toContain('"userId"');
    }
  });

  it('enforces same-owner & same-tenant composite foreign keys on all required parent-child relations', () => {
    const compositeFks: Array<[string, string, string]> = [
      ['interviewiq_resume_versions', 'resumeId', 'interviewiq_resumes'],
      ['interviewiq_opportunity_stage_events', 'opportunityId', 'interviewiq_opportunities'],
      ['interviewiq_resume_matches', 'opportunityId', 'interviewiq_opportunities'],
      ['interviewiq_resume_matches', 'resumeVersionId', 'interviewiq_resume_versions'],
      ['interviewiq_practice_attempts', 'sessionId', 'interviewiq_practice_sessions'],
      ['interviewiq_debriefs', 'opportunityId', 'interviewiq_opportunities'],
    ];

    for (const [child, fkCol, parent] of compositeFks) {
      expect(code, `${parent} composite unique target`).toContain(
        `CREATE UNIQUE INDEX IF NOT EXISTS "${parent}_id_tenantId_userId_key" ON "${parent}"("id", "tenantId", "userId")`,
      );
      expect(code, `${child} -> ${parent} composite FK`).toMatch(
        new RegExp(
          `ALTER TABLE "${child}" ADD CONSTRAINT "[^"]+" FOREIGN KEY \\("${fkCol}", "tenantId", "userId"\\) REFERENCES "${parent}"\\("id", "tenantId", "userId"\\) ON DELETE CASCADE`,
        ),
      );
    }
  });

  it('defines uniqueness constraints for profile, opportunity dedup, email idempotency, activity idempotency, and role catalog', () => {
    expect(code).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_profiles_tenantId_userId_key" ON "interviewiq_profiles"("tenantId", "userId")',
    );
    expect(code).toContain(
      'ON "interviewiq_opportunities"("tenantId", "userId", "sourceType", "sourceKey")',
    );
    expect(code).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_email_aliases_addressHash_key" ON "interviewiq_email_aliases"("addressHash")',
    );
    expect(code).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_email_imports_tenantId_userId_idempotencyKey_key" ON "interviewiq_email_imports"("tenantId", "userId", "idempotencyKey")',
    );
    expect(code).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_activities_idempotencyKey_key" ON "interviewiq_activities"("idempotencyKey")',
    );
    expect(code).toContain(
      'CREATE UNIQUE INDEX IF NOT EXISTS "interviewiq_role_competencies_roleKey_code_rubricVersion_key" ON "interviewiq_role_competencies"("roleKey", "code", "rubricVersion")',
    );
  });
});

describe('InterviewIQ final policy decisions reflected in DB schema and defaults', () => {
  it('Decision 1: audience verified-adult gate exists on interviewiq_profiles', () => {
    expect(tableBlock('interviewiq_profiles')).toContain('"adultVerifiedAt" TIMESTAMP(3)');
  });

  it('Decision 2: pasted JDs / manual only by default; job source subscriptions disabled by default', () => {
    expect(tableBlock('interviewiq_opportunities')).toContain(`"sourceType" TEXT NOT NULL DEFAULT 'manual'`);
    expect(tableBlock('interviewiq_job_source_subscriptions')).toContain('"enabled" BOOLEAN NOT NULL DEFAULT false');
  });

  it('Decision 3: email intake defaults to pasted text only; forwarding alias disabled; no raw bodies, attachments, or OAuth secrets', () => {
    const emailImport = tableBlock('interviewiq_email_imports');
    expect(emailImport).toContain(`"intakeMode" TEXT NOT NULL DEFAULT 'paste'`);
    expect(emailImport).toContain('"aliasId" TEXT,'); // nullable for paste mode
    expect(tableBlock('interviewiq_email_aliases')).toContain('"enabled" BOOLEAN NOT NULL DEFAULT false');

    for (const forbidden of [
      /"rawBody"/i,
      /"htmlBody"/i,
      /"textBody"/i,
      /"rawEmail"/i,
      /"body"/i,
      /"attachments?"/i,
      /"oauthToken"/i,
      /"accessToken"/i,
      /"refreshToken"/i,
      /"tokenEnc"/i,
      /"tokenRef"/i,
      /"routingSecret"/i,
    ]) {
      expect(code, `forbidden column ${forbidden}`).not.toMatch(forbidden);
    }
  });

  it('Decision 4: AI provider defaults to none with per-request consent linkage', () => {
    expect(tableBlock('interviewiq_profiles')).toContain(`"aiProvider" TEXT NOT NULL DEFAULT 'none'`);
    const matchBlock = tableBlock('interviewiq_resume_matches');
    expect(matchBlock).toContain(`"aiProvider" TEXT NOT NULL DEFAULT 'none'`);
    expect(matchBlock).toContain('"processingConsentId" TEXT');
  });

  it('Decision 5: retention defaults are 365 days for resumes/debriefs/practice/matches and 90 days for email-derived metadata', () => {
    const profile = tableBlock('interviewiq_profiles');
    expect(profile).toContain('"lastActiveAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP');
    expect(profile).toContain('"resumeDebriefRetentionDays" INTEGER NOT NULL DEFAULT 365');
    expect(profile).toContain('"emailMetadataRetentionDays" INTEGER NOT NULL DEFAULT 90');
    expect(profile).toContain(`"retentionPolicyVersion" TEXT NOT NULL DEFAULT 'v1'`);

    for (const table of [
      'interviewiq_resumes',
      'interviewiq_resume_versions',
      'interviewiq_opportunities',
      'interviewiq_resume_matches',
      'interviewiq_practice_sessions',
      'interviewiq_practice_attempts',
      'interviewiq_debriefs',
    ]) {
      const block = tableBlock(table);
      expect(block, `${table} 365d default`).toContain('"retentionDays" INTEGER NOT NULL DEFAULT 365');
      expect(block, `${table} retentionExpiresAt`).toContain('"retentionExpiresAt" TIMESTAMP(3)');
      expect(block, `${table} deletedAt`).toContain('"deletedAt" TIMESTAMP(3)');
    }

    for (const table of ['interviewiq_email_aliases', 'interviewiq_email_imports']) {
      const block = tableBlock(table);
      expect(block, `${table} 90d default`).toContain('"retentionDays" INTEGER NOT NULL DEFAULT 90');
      expect(block, `${table} retentionExpiresAt`).toContain('"retentionExpiresAt" TIMESTAMP(3)');
      expect(block, `${table} deletedAt`).toContain('"deletedAt" TIMESTAMP(3)');
    }
  });

  it('Decision 6: market figures default to hidden from main screens and marked unverified', () => {
    const block = tableBlock('interviewiq_market_research_items');
    expect(block).toContain('"showOnMainScreens" BOOLEAN NOT NULL DEFAULT false');
    expect(block).toContain('"unverifiedQualification" BOOLEAN NOT NULL DEFAULT true');
  });

  it('Decision 7: equal-weight role rubric default (1.0) and no pass/fail verdict column on any InterviewIQ table', () => {
    expect(tableBlock('interviewiq_role_competencies')).toContain('"weight" DOUBLE PRECISION NOT NULL DEFAULT 1.0');
    for (const forbidden of [/"passFail"/i, /"passed"/i, /"isReady"/i, /"verdict"/i, /"hiringProbability"/i]) {
      expect(code, `forbidden verdict column ${forbidden}`).not.toMatch(forbidden);
    }
  });

  it('Decision 8: InterviewIQ gamification is opt-in and stored in its own activity ledger', () => {
    expect(tableBlock('interviewiq_profiles')).toContain('"gamificationEnabled" BOOLEAN NOT NULL DEFAULT false');
    expect(tableBlock('interviewiq_activities')).toContain('"xpAwarded" INTEGER NOT NULL DEFAULT 0');
  });
});
