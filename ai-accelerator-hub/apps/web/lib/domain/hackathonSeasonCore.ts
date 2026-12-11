/**
 * Hackathon Season: template, Week 0 and schedule (docs/specs/HACKATHON_MODULES_SPEC.md, Phase 1 tasks 1-2).
 * Pure: no database, "now" is passed in. Times are IST wall clock ("HH:MM"), dates "YYYY-MM-DD".
 * Week 0 is an unranked first-win week before the build weeks; week N opens on startDate + 7(N-1) days.
 */
import { z } from 'zod';

const IST = 330 * 60_000;
const DAY = 86_400_000;
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The six-week template (verified Batch 11 cadence). It carries no task text: weekly prompts are authored per season. */
export const SEASON_TEMPLATE = { version: 'season-6w-v1', weeks: 6, unlockTime: '19:00', liveTime: '19:30', dueTime: '18:59', demoTime: '19:30' } as const;

/** Week 0 first-win checklist (Hub design choice, not a portal fact). */
export const WEEK0_CHECKLIST = [
  { key: 'niche', label: 'Pick your niche and three project ideas' },
  { key: 'promise', label: 'Write your one-line promise' },
  { key: 'ask-ai', label: 'Practise one useful AI request' },
  { key: 'agent', label: 'Set up your laptop agent' },
  { key: 'proof', label: 'Submit a small proof' },
] as const;

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time like 19:00.');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-01-03.').refine(s => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'Not a real date.');
const https = z.string().trim().max(500).regex(/^https:\/\/\S+$/, 'Links must start with https://');
const weekday = (iso: string) => ((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7) + 1; // 1 = Monday … 7 = Sunday

const taskSchema = z.object({
  week: z.number().int().min(1),
  title: z.string().trim().min(1).max(120),
  brief: z.string().trim().max(4000).default(''),
  evidence: z.array(z.enum(['link', 'repo', 'file', 'video', 'document'])).min(1).default(['link']),
  levelCode: z.string().trim().min(1).max(40),
  activityIdx: z.number().int().min(0).optional(),
  dueDate: isoDate.optional(),
  dueTime: hhmm.optional(),
  recordingUrl: https.optional(),
});
const helpSchema = z.object({
  week: z.number().int().min(0),
  date: isoDate, start: hhmm, end: hhmm,
  link: https.optional(), recordingUrl: https.optional(),
}).refine(h => h.start < h.end, { message: 'The end time must be after the start time.', path: ['end'] });

export const seasonConfigSchema = z.object({
  templateVersion: z.string().default(SEASON_TEMPLATE.version),
  weeks: z.number().int().min(2).max(6).default(SEASON_TEMPLATE.weeks),
  startDate: isoDate.refine(d => weekday(d) === 7, 'Week 1 must start on a Sunday.'),
  unlockTime: hhmm.default(SEASON_TEMPLATE.unlockTime),
  liveTime: hhmm.default(SEASON_TEMPLATE.liveTime),
  liveLink: https.optional(),
  tasks: z.array(taskSchema).max(12).default([]),
  help: z.array(helpSchema).max(24).default([]),
  demoDay: z.object({ date: isoDate.optional(), time: hhmm.optional() }).default({}),
});
export type SeasonConfig = z.infer<typeof seasonConfigSchema>;
export type SeasonTask = SeasonConfig['tasks'][number];

/** Validates a draft (tasks may be missing; publishProblems decides if it can go live). Throws a ZodError on bad input. */
export const parseSeason = (input: unknown): SeasonConfig => seasonConfigSchema.parse(input);

const at = (iso: string, time: string) => new Date(Date.parse(`${iso}T${time}:00Z`) - IST);
const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export function istLabel(d: Date): string {
  const w = new Date(d.getTime() + IST);
  const h = w.getUTCHours(), m = String(w.getUTCMinutes()).padStart(2, '0');
  return `${DAYS[(w.getUTCDay() + 6) % 7]} ${w.getUTCDate()} ${MONTHS[w.getUTCMonth()]}, ${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'} IST`;
}

/** AC-4: Week 0 never counts towards ranks. */
export const isRankedWeek = (week: number) => week >= 1;

/** AC-14: the defaults below apply unless the admin set a due date/time or a Demo Day. */
export function seasonSchedule(c: SeasonConfig) {
  const help = (week: number) => c.help.filter(h => h.week === week).map(h => {
    const a = at(h.date, h.start);
    return { at: a, endAt: at(h.date, h.end), label: istLabel(a), optional: true as const, link: h.link ?? null, recordingUrl: h.recordingUrl ?? null };
  });
  const weeks = Array.from({ length: c.weeks + 1 }, (_, week) => {
    const day = addDays(c.startDate, 7 * (week - 1));
    const opensAt = at(day, c.unlockTime);
    const task = week === 0 ? null : c.tasks.find(t => t.week === week) ?? null;
    const dueAt = at(task?.dueDate ?? addDays(day, 7), task?.dueTime ?? SEASON_TEMPLATE.dueTime);
    const live = week === 0 ? null : { at: at(day, c.liveTime), label: istLabel(at(day, c.liveTime)), link: c.liveLink ?? null, recordingUrl: task?.recordingUrl ?? null };
    return {
      week, ranked: isRankedWeek(week), opensAt, dueAt, opensLabel: istLabel(opensAt), dueLabel: istLabel(dueAt),
      task, live, help: help(week), checklist: week === 0 ? WEEK0_CHECKLIST : null,
    };
  });
  const demoAt = at(c.demoDay.date ?? addDays(c.startDate, 7 * c.weeks), c.demoDay.time ?? SEASON_TEMPLATE.demoTime);
  return { templateVersion: c.templateVersion, weeks, demoDay: { at: demoAt, label: istLabel(demoAt) } };
}
export type SeasonSchedule = ReturnType<typeof seasonSchedule>;

/** AC-13, AC-3: what stops a draft from being published. Empty means it can go live. */
export function publishProblems(c: SeasonConfig): string[] {
  const out: string[] = [];
  for (let w = 1; w <= c.weeks; w++) {
    const n = c.tasks.filter(t => t.week === w).length;
    if (n === 0) out.push(`Week ${w} has no build task.`);
    if (n > 1) out.push(`Week ${w} has more than one build task.`);
  }
  for (const w of new Set(c.tasks.filter(t => t.week > c.weeks).map(t => t.week))) out.push(`Week ${w} is outside this ${c.weeks}-week season.`);
  const s = seasonSchedule(c);
  for (const h of c.help) {
    const wk = s.weeks[h.week];
    const a = at(h.date, h.start).getTime();
    if (!wk) out.push(`A help session is set for week ${h.week}, which this season does not have.`);
    else if (a < wk.opensAt.getTime() || a > wk.dueAt.getTime()) out.push(`The week ${h.week} help session is not inside week ${h.week}.`);
  }
  for (const w of s.weeks) if (w.task && w.dueAt <= w.opensAt) out.push(`Week ${w.week} is due before it opens.`);
  return out;
}

/** AC-4: locked before it opens, open until its due time, then closed. */
export const weekStates = (s: SeasonSchedule, now: Date) => s.weeks.map(w => ({
  week: w.week,
  state: now < w.opensAt ? 'locked' as const : now <= w.dueAt ? 'open' as const : 'closed' as const,
}));

/** AC-10: drafts are staff-only; a published season is only for its own cohort (a season without a cohort is staff-only); nothing crosses institutions. */
export function seasonVisible(
  season: { tenantId: string; cohortId: string | null; publishedAt: Date | null },
  viewer: { tenantId: string; cohortIds: string[]; staff: boolean },
): boolean {
  if (season.tenantId !== viewer.tenantId) return false;
  if (viewer.staff) return true;
  if (!season.publishedAt) return false;
  return !!season.cohortId && viewer.cohortIds.includes(season.cohortId);
}
