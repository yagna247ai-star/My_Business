/**
 * Course choice rules for the sign-up page and the course chooser (docs/REGISTRATION_REDESIGN_SPEC.md). Pure.
 * The server decides what is open; these only arrange it and say what is still missing.
 */
export const DOMAIN_FAMILY = 'data-analytics-domain'; // domain courses are grouped under one "by industry" choice

export type CourseConfig = { family: string; domain: string; name: string; problem: string; track?: string };
export type CourseOption = {
  slug: string; title: string; description: string | null; levels: number; isDefault: boolean;
  config?: CourseConfig | null; outline?: { idx: number; title: string }[];
};
export type DomainGroup = { key: string; name: string; problem: string; tracked: boolean; main: CourseOption; list: CourseOption[] };
export type Catalog = { general: CourseOption[]; domains: DomainGroup[] };

/** Plain courses stay in the order the server gave (default first). Industry courses become one entry per domain. */
export function buildCatalog(courses: CourseOption[]): Catalog {
  const general = courses.filter(c => c.config?.family !== DOMAIN_FAMILY);
  const by = new Map<string, CourseOption[]>();
  for (const c of courses.filter(x => x.config?.family === DOMAIN_FAMILY)) by.set(c.config!.domain, [...(by.get(c.config!.domain) ?? []), c]);
  const domains = [...by.entries()].map(([key, list]) => {
    // The Hard track (or the only course) names the domain.
    const main = list.find(c => !c.config!.track || c.config!.track === 'hard') ?? list[0];
    return { key, name: main.config!.name, problem: main.config!.problem, tracked: list.some(c => c.config!.track), main, list };
  }).sort((a, b) => a.name.localeCompare(b.name));
  return { general, domains };
}

/** Keep the learner's pick if it is still listed; otherwise the default, otherwise the first. */
export function initialSlug(courses: CourseOption[], current: string): string {
  if (courses.some(c => c.slug === current)) return current;
  return (courses.find(c => c.isDefault) ?? courses[0])?.slug ?? '';
}

export type CourseState = 'loading' | 'error' | 'empty' | 'ready';
/** What the course area shows. It is never hidden, so a missing list is always explained. */
export function courseState(courses: CourseOption[] | null, failed: boolean): CourseState {
  if (failed) return 'error';
  if (courses === null) return 'loading';
  return courses.length === 0 ? 'empty' : 'ready';
}

/** What is still missing before the learner can go on; null when nothing. No open course is not an error: the account can still be made. */
export function courseError(courses: CourseOption[], slug: string, ack: boolean, domainKey: string): string | null {
  if (courses.length === 0) return null;
  const cat = buildCatalog(courses);
  const group = cat.domains.find(d => d.key === domainKey);
  if (group?.tracked && !group.list.some(c => c.slug === slug)) return 'Choose your track.';
  const chosen = courses.find(c => c.slug === slug);
  if (!chosen) return 'Choose your course.';
  if (chosen.config?.track === 'critical' && !ack) return 'Tick the box to confirm the rules for the Critical track.';
  return null;
}
