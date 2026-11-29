/**
 * Resources P0 loader and access (docs/RESOURCES_MODULE_SPEC.md AC-2, AC-8, AC-10). Runs on the test database.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Ctx } from '@/lib/server/context';
import { register } from '@/lib/domain/account';
import { listResources, levelPdf } from '@/lib/domain/resources';

const PW = 'Resource-pass-12345';
let learner: Ctx, staff: Ctx;
const ctxFor = async (email: string, role: Ctx['role'] = 'learner'): Promise<Ctx> => { const u = await prisma.user.findUniqueOrThrow({ where: { email } }); const m = await prisma.membership.findFirstOrThrow({ where: { userId: u.id } }); return { userId: u.id, email, name: u.name ?? '', tenantId: m.tenantId, tenantSlug: '', tenantName: '', role, cohortId: null, superAdmin: false, perms: ['learn:self'] }; };

beforeAll(async () => {
  await register({ name: 'Resource Learner', email: 'resource.learner@test.in', password: PW, birthYear: 1994, acceptTerms: true });
  learner = await ctxFor('resource.learner@test.in');
  const t = await prisma.tenant.create({ data: { name: 'Other Institute', slug: 'resources-other', code: 'RESOTH', type: 'company', status: 'active' } });
  const u = await prisma.user.create({ data: { email: 'resource.staff@test.in', name: 'Resource Staff', passwordHash: 'x' } });
  await prisma.membership.create({ data: { tenantId: t.id, userId: u.id, roleId: (await prisma.role.findUniqueOrThrow({ where: { code: 'learner' } })).id, status: 'active' } });
  staff = await ctxFor('resource.staff@test.in'); // a person in another institution with no journey
});

describe('Resources P0', () => {
  it('AC-2: a learner sees their journey and levels, the first level has a card, and later levels are locked', async () => {
    const js = await listResources(learner);
    expect(js.length).toBeGreaterThanOrEqual(1);
    const levels = js[0].levels;
    expect(levels.length).toBeGreaterThan(1);
    expect(levels[0].pack).not.toBeNull();
    expect(levels[0].pack!.strip).toHaveLength(6);
    expect(levels[0].activities).toHaveLength(6);
    expect(levels[levels.length - 1].pack).toBeNull(); // not reached yet
  });

  it('AC-8: the level and activity PDFs are real PDFs for the owner, and another institution cannot reach them', async () => {
    const level = (await listResources(learner))[0].levels[0];
    const whole = await levelPdf(learner, level.levelId);
    expect(new TextDecoder().decode(whole.bytes.slice(0, 5))).toBe('%PDF-');
    expect(whole.filename).toMatch(/level-1-recall\.pdf$/);
    const one = await levelPdf(learner, level.levelId, 2);
    expect(new TextDecoder().decode(one.bytes.slice(0, 5))).toBe('%PDF-'); expect(one.filename).toMatch(/activity-2/);
    await expect(levelPdf(staff, level.levelId)).rejects.toThrow(/not part of your journeys/);
    expect(await listResources(staff)).toEqual([]);
    await expect(levelPdf(learner, level.levelId, 99)).rejects.toThrow(/does not exist/);
  });

  it('AC-8: opening a PDF is audited, and a locked level is refused', async () => {
    const js = await listResources(learner); const locked = js[0].levels[js[0].levels.length - 1];
    await expect(levelPdf(learner, locked.levelId)).rejects.toThrow(/not open yet/);
    expect(await prisma.auditLog.count({ where: { action: 'resources.pdf_opened', actorUserId: learner.userId } })).toBeGreaterThanOrEqual(2);
  });

  it('AC-10: reading never changes learning records', async () => {
    const before = await prisma.progress.count({ where: { userId: learner.userId } });
    const xp = await prisma.xpLedger.count({ where: { userId: learner.userId } });
    await listResources(learner);
    expect(await prisma.progress.count({ where: { userId: learner.userId } })).toBe(before);
    expect(await prisma.xpLedger.count({ where: { userId: learner.userId } })).toBe(xp);
  });
});
