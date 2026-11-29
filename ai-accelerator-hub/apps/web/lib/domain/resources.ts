/**
 * Resources, P0 (docs/RESOURCES_MODULE_SPEC.md): reads what a learner did from the existing tables and turns it into Recall Cards.
 * Read-only: nothing here writes to a table that learning, grading or XP depend on. Every query is for the signed-in learner only.
 */
import { prisma } from '@/lib/prisma';
import type { Ctx } from '@/lib/server/context';
import { hasPerm } from '@/lib/server/context';
import { forbidden, notFound } from '@/lib/server/errors';
import { audit } from '@/lib/server/audit';
import { buildActivityPack, buildLevelPack, type ActivityFact, type ActivityPack, type LevelFacts, type Pack } from '@/lib/resources/packCore';
import { renderActivityPdf, renderLevelPdf } from '@/lib/resources/pdf';

/* eslint-disable @typescript-eslint/no-explicit-any */
const json = (raw: string | null | undefined): any => { try { return raw ? JSON.parse(raw) : {}; } catch { return {}; } };
const today = () => new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });

type EnrollmentLoad = { id: string; journeyTitle: string; levels: { id: string; code: string; idx: number; title: string }[]; facts: Map<string, LevelFacts> };

async function loadEnrollment(ctx: Ctx, enrollmentId: string, journeyTitle: string, journeyId: string): Promise<EnrollmentLoad> {
  const [levels, progress, profile] = await Promise.all([
    prisma.level.findMany({ where: { journeyId, isPublished: true }, orderBy: { idx: 'asc' }, select: { id: true, code: true, idx: true, title: true, activities: { orderBy: { idx: 'asc' }, select: { idx: true, title: true, config: true } } } }),
    prisma.progress.findMany({
      where: { enrollmentId, userId: ctx.userId, tenantId: ctx.tenantId },
      include: { activityProgress: true, bossProgress: true, submissions: { orderBy: { submittedAt: 'desc' }, take: 1, include: { reviews: { orderBy: { reviewedAt: 'desc' }, take: 1, include: { rubric: { select: { passThreshold: true } } } } } } },
    }),
    prisma.learnerProfile.findFirst({ where: { tenantId: ctx.tenantId, userId: ctx.userId }, select: { answers: true } }),
  ]);
  const goal: string | null = typeof json(profile?.answers).goal === 'string' ? json(profile?.answers).goal : null;
  const byLevel = new Map(progress.map(p => [p.levelId, p]));
  const generatedOn = today();
  const facts = new Map<string, LevelFacts>();
  // Activity progress is keyed by activity id, so map each level's activity index to its id.
  const actIds = await prisma.activity.findMany({ where: { levelId: { in: levels.map(l => l.id) } }, select: { id: true, levelId: true, idx: true } });
  for (const lv of levels) {
    const pr = byLevel.get(lv.id); if (!pr) continue;
    const sub = pr.submissions[0]; const rv = sub?.reviews[0];
    const acts: ActivityFact[] = lv.activities.map(a => {
      const id = actIds.find(x => x.levelId === lv.id && x.idx === a.idx)?.id; const ap = pr.activityProgress.find(x => x.activityId === id);
      const cfg = json(a.config);
      const state = pr.state === 'locked' ? 'locked' : ((ap?.state as ActivityFact['state']) ?? 'pending');
      return { idx: a.idx, kind: String(cfg.kind ?? ''), title: a.title, state, data: json(ap?.data), cfg, minutesSpent: null };
    });
    const hr = json(pr.bossProgress?.harnessResult);
    const boss = pr.bossProgress && Number.isFinite(Number(hr.best)) ? { best: Number(hr.best), total: Number(hr.total) || 5, attempts: pr.bossProgress.attempts } : null;
    facts.set(lv.id, {
      learner: ctx.name, journey: journeyTitle, levelIdx: lv.idx, levelTitle: lv.title, levelState: pr.state, activities: acts, attempts: pr.attempts,
      review: rv ? { verdict: rv.verdict, score: rv.weightedAvg ?? null, rubric: Object.fromEntries(Object.entries(json(rv.rubricScores)).filter(([, v]) => typeof v === 'number')) as Record<string, number>, passThreshold: rv.rubric?.passThreshold ?? 3, feedback: rv.feedbackMd ?? '', ai: rv.isAiReview } : null,
      boss, minutesSpent: null, estMinutes: acts.reduce((n, a) => n + (Number(a.cfg.estMinutes) || 0), 0), goal, previous: null, generatedOn,
    });
  }
  // The previous level in the same journey, for "last time to this time" (one step back, no further).
  for (const lv of levels) { const f = facts.get(lv.id); const prev = levels.find(l => l.idx === lv.idx - 1); const pf = prev ? facts.get(prev.id) : undefined; if (f && pf) f.previous = { ...pf, previous: null }; }
  return { id: enrollmentId, journeyTitle, levels, facts };
}

async function myEnrollments(ctx: Ctx) {
  if (!hasPerm(ctx, 'learn:self')) throw forbidden();
  return prisma.enrollment.findMany({ where: { userId: ctx.userId, tenantId: ctx.tenantId, state: { in: ['active', 'completed'] } }, orderBy: { enrolledAt: 'asc' }, select: { id: true, journeyId: true, journey: { select: { title: true } } } });
}

export type ResourceLevel = { levelId: string; idx: number; title: string; state: string; pack: Pack | null; activities: (ActivityPack & { idx: number })[] };
export type ResourceJourney = { title: string; levels: ResourceLevel[] };

/** Every level of the learner's journeys with its Recall Card summary and its six activities. Locked levels carry no card. */
export async function listResources(ctx: Ctx): Promise<ResourceJourney[]> {
  const out: ResourceJourney[] = [];
  for (const e of await myEnrollments(ctx)) {
    const L = await loadEnrollment(ctx, e.id, e.journey.title, e.journeyId);
    out.push({
      title: e.journey.title,
      levels: L.levels.map(lv => {
        const f = L.facts.get(lv.id);
        if (!f || f.levelState === 'locked') return { levelId: lv.id, idx: lv.idx, title: lv.title, state: f?.levelState ?? 'locked', pack: null, activities: [] };
        return { levelId: lv.id, idx: lv.idx, title: lv.title, state: f.levelState, pack: buildLevelPack(f), activities: f.activities.map(a => ({ ...buildActivityPack(f, a.idx)!, idx: a.idx })) };
      }),
    });
  }
  return out;
}

/** The PDF of one level, or of one activity in it. Only for the signed-in learner's own level; anything else is "not found". */
export async function levelPdf(ctx: Ctx, levelId: string, activityIdx?: number): Promise<{ bytes: Uint8Array; filename: string }> {
  for (const e of await myEnrollments(ctx)) {
    const L = await loadEnrollment(ctx, e.id, e.journey.title, e.journeyId);
    const lv = L.levels.find(l => l.id === levelId); const f = L.facts.get(levelId);
    if (!lv || !f) continue;
    if (f.levelState === 'locked') throw notFound('This level is not open yet.');
    const level = buildLevelPack(f);
    const slug = `${e.journey.title}-level-${lv.idx}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    let bytes: Uint8Array, filename: string;
    if (activityIdx != null) {
      const a = buildActivityPack(f, activityIdx); if (!a) throw notFound('That activity does not exist.');
      bytes = await renderActivityPdf(a, level); filename = `${slug}-activity-${activityIdx}-recall.pdf`;
    } else { bytes = await renderLevelPdf(level); filename = `${slug}-recall.pdf`; }
    await audit(prisma, { tenantId: ctx.tenantId, actorUserId: ctx.userId, action: 'resources.pdf_opened', resourceType: 'Level', resourceId: levelId, after: { activity: activityIdx ?? null } });
    return { bytes, filename };
  }
  throw notFound('That level is not part of your journeys.');
}
