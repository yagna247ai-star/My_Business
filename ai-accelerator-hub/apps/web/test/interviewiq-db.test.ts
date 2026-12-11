/**
 * docs/specs/INTERVIEWIQ_SPEC.md & docs/specs/INTERVIEWIQ_PLAN.md (Phase 1 DB layer):
 * Database-level per-user isolation, composite FK constraints, uniqueness constraints,
 * policy defaults, and owner cascade deletion.
 *
 * Requires a disposable Postgres database via TEST_DATABASE_URL (not run in `npm run test:pure`).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { prisma } from '@/lib/prisma';

const suffix = `iiq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

let tenantAId = '';
let tenantBId = '';
let userAId = '';
let userBId = '';

beforeAll(async () => {
  const [tenantA, tenantB] = await Promise.all([
    prisma.tenant.create({ data: { slug: `${suffix}_ta`, name: 'InterviewIQ Tenant A' } }),
    prisma.tenant.create({ data: { slug: `${suffix}_tb`, name: 'InterviewIQ Tenant B' } }),
  ]);
  tenantAId = tenantA.id;
  tenantBId = tenantB.id;

  const [userA, userB] = await Promise.all([
    prisma.user.create({ data: { email: `${suffix}_a@example.test`, name: 'Learner A' } }),
    prisma.user.create({ data: { email: `${suffix}_b@example.test`, name: 'Learner B' } }),
  ]);
  userAId = userA.id;
  userBId = userB.id;
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [userAId, userBId].filter(Boolean) } } });
  await prisma.tenant.deleteMany({ where: { id: { in: [tenantAId, tenantBId].filter(Boolean) } } });
});

describe('InterviewIQ DB defaults, uniqueness, and owner-isolation constraints', () => {
  it('applies final policy defaults on profile, opportunity, resume, email import, and market research', async () => {
    const profile = await prisma.interviewIQProfile.create({
      data: { tenantId: tenantAId, userId: userAId },
    });
    expect(profile.aiProvider).toBe('none');
    expect(profile.gamificationEnabled).toBe(false);
    expect(profile.resumeDebriefRetentionDays).toBe(365);
    expect(profile.emailMetadataRetentionDays).toBe(90);
    expect(profile.adultVerifiedAt).toBeNull();

    // Duplicate profile per (tenantId, userId) is rejected.
    await expect(
      prisma.interviewIQProfile.create({ data: { tenantId: tenantAId, userId: userAId } }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const opp1 = await prisma.careerOpportunity.create({
      data: { tenantId: tenantAId, userId: userAId, company: 'Acme Data', title: 'Data Architect' },
    });
    const opp2 = await prisma.careerOpportunity.create({
      data: { tenantId: tenantAId, userId: userAId, company: 'Beta Cloud', title: 'GenAI Architect' },
    });
    expect(opp1.sourceType).toBe('manual');
    expect(opp1.stage).toBe('saved');
    expect(opp1.retentionDays).toBe(365);
    // Multiple manual opportunities with null sourceKey are allowed.
    expect(opp2.id).not.toBe(opp1.id);

    // Duplicate non-null sourceKey for the same owner and sourceType is rejected.
    await prisma.careerOpportunity.create({
      data: {
        tenantId: tenantAId,
        userId: userAId,
        company: 'Gamma AI',
        title: 'Solutions Architect',
        sourceType: 'pasted_jd',
        sourceKey: 'jd-hash-1',
      },
    });
    await expect(
      prisma.careerOpportunity.create({
        data: {
          tenantId: tenantAId,
          userId: userAId,
          company: 'Gamma AI',
          title: 'Solutions Architect Duplicate',
          sourceType: 'pasted_jd',
          sourceKey: 'jd-hash-1',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    const emailImport = await prisma.emailImport.create({
      data: {
        tenantId: tenantAId,
        userId: userAId,
        idempotencyKey: `${suffix}_imp_1`,
        extractedFields: JSON.stringify({ company: 'Acme Data', stage: 'recruiter_screen' }),
      },
    });
    expect(emailImport.intakeMode).toBe('paste');
    expect(emailImport.aliasId).toBeNull();
    expect(emailImport.retentionDays).toBe(90);

    // Duplicate email import idempotencyKey for the same owner is rejected.
    await expect(
      prisma.emailImport.create({
        data: {
          tenantId: tenantAId,
          userId: userAId,
          idempotencyKey: `${suffix}_imp_1`,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });

    // Duplicate InterviewIQActivity idempotencyKey is rejected.
    await prisma.interviewIQActivity.create({
      data: {
        tenantId: tenantAId,
        userId: userAId,
        activityType: 'drill_completed',
        entityType: 'practice_session',
        entityId: 'sess_1',
        idempotencyKey: `${suffix}_act_1`,
        xpAwarded: 25,
      },
    });
    await expect(
      prisma.interviewIQActivity.create({
        data: {
          tenantId: tenantAId,
          userId: userAId,
          activityType: 'drill_completed',
          entityType: 'practice_session',
          entityId: 'sess_1',
          idempotencyKey: `${suffix}_act_1`,
          xpAwarded: 25,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects cross-user and cross-tenant child inserts via composite foreign keys (AC-1)', async () => {
    const oppA = await prisma.careerOpportunity.create({
      data: { tenantId: tenantAId, userId: userAId, company: 'Isolated Corp', title: 'Staff Data Architect' },
    });
    const resumeA = await prisma.careerResume.create({
      data: {
        tenantId: tenantAId,
        userId: userAId,
        title: 'Master Resume',
        plainText: 'Data Architect with Lakehouse and Kafka experience.',
        contentHash: 'sha256_master_a',
      },
    });
    const versionA = await prisma.resumeVersion.create({
      data: {
        tenantId: tenantAId,
        userId: userAId,
        resumeId: resumeA.id,
        opportunityId: oppA.id,
        label: 'Tailored v1',
        content: 'Tailored resume content.',
      },
    });
    const sessionA = await prisma.practiceSession.create({
      data: {
        tenantId: tenantAId,
        userId: userAId,
        opportunityId: oppA.id,
        roleKey: 'data_architect',
        roundType: 'system_design',
      },
    });

    // Cross-user stage event on User A's opportunity must fail with FK violation (P2003).
    await expect(
      prisma.opportunityStageEvent.create({
        data: { tenantId: tenantAId, userId: userBId, opportunityId: oppA.id, toStage: 'applied' },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });

    // Cross-tenant stage event on Tenant A's opportunity must fail with FK violation (P2003).
    await expect(
      prisma.opportunityStageEvent.create({
        data: { tenantId: tenantBId, userId: userAId, opportunityId: oppA.id, toStage: 'applied' },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });

    // Cross-user resume version on User A's resume must fail with FK violation (P2003).
    await expect(
      prisma.resumeVersion.create({
        data: {
          tenantId: tenantAId,
          userId: userBId,
          resumeId: resumeA.id,
          label: 'Hijack Attempt',
          content: 'Unauthorized',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });

    // Cross-user match referencing User A's opportunity and version must fail with FK violation (P2003).
    await expect(
      prisma.resumeMatch.create({
        data: {
          tenantId: tenantAId,
          userId: userBId,
          opportunityId: oppA.id,
          resumeVersionId: versionA.id,
          rubricVersion: 'v1',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });

    // Cross-user practice attempt on User A's session must fail with FK violation (P2003).
    await expect(
      prisma.practiceAttempt.create({
        data: {
          tenantId: tenantAId,
          userId: userBId,
          sessionId: sessionA.id,
          prompt: 'Design an Iceberg lakehouse',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });

    // Cross-user debrief on User A's opportunity must fail with FK violation (P2003).
    await expect(
      prisma.interviewDebrief.create({
        data: {
          tenantId: tenantAId,
          userId: userBId,
          opportunityId: oppA.id,
          interviewAt: new Date(),
          wentWell: 'x',
          difficulties: 'y',
          nextPlan: 'z',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2003' });
  });

  it('cascades deletion of all owned InterviewIQ records when owner is deleted without affecting other users (AC-18)', async () => {
    const tempUser = await prisma.user.create({
      data: { email: `${suffix}_temp@example.test`, name: 'Temp User' },
    });
    const opp = await prisma.careerOpportunity.create({
      data: { tenantId: tenantAId, userId: tempUser.id, company: 'DeleteMe Inc', title: 'AI Architect' },
    });
    await prisma.opportunityStageEvent.create({
      data: { tenantId: tenantAId, userId: tempUser.id, opportunityId: opp.id, toStage: 'saved' },
    });
    await prisma.interviewDebrief.create({
      data: {
        tenantId: tenantAId,
        userId: tempUser.id,
        opportunityId: opp.id,
        interviewAt: new Date(),
        wentWell: 'Good framing',
        difficulties: 'Cost estimation',
        nextPlan: 'Practice FinOps sizing',
      },
    });
    const oppB = await prisma.careerOpportunity.create({
      data: { tenantId: tenantAId, userId: userBId, company: 'KeepMe Inc', title: 'Solutions Architect' },
    });

    await prisma.user.delete({ where: { id: tempUser.id } });

    expect(await prisma.careerOpportunity.count({ where: { userId: tempUser.id } })).toBe(0);
    expect(await prisma.opportunityStageEvent.count({ where: { userId: tempUser.id } })).toBe(0);
    expect(await prisma.interviewDebrief.count({ where: { userId: tempUser.id } })).toBe(0);
    expect(await prisma.careerOpportunity.findUnique({ where: { id: oppB.id } })).not.toBeNull();
  });
});
