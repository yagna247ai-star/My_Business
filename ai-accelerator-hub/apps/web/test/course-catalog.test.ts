/** docs/REGISTRATION_REDESIGN_SPEC.md AC-1 to AC-4, AC-6: the course list rules on the sign-up page and the course chooser. Pure. */
import { describe, it, expect } from 'vitest';
import { buildCatalog, initialSlug, courseState, courseError, mergeCourses, categoryOf, categoriesIn, filterByCategory, familyLabel, type CourseOption } from '@/lib/domain/courseCatalogCore';
import { forbidden } from '@/lib/server/errors';
import { guarded } from '@/lib/server/page';
import { NOT_ENROLLED_MESSAGE, notEnrolled } from '@/lib/domain/enrolmentErrors';

const c = (slug: string, o: Partial<CourseOption> = {}): CourseOption => ({ slug, title: slug, description: null, levels: 15, isDefault: false, config: null, ...o });
const dom = (slug: string, domain: string, name: string, track?: string): CourseOption => c(slug, { config: { family: 'data-analytics-domain', domain, name, problem: 'p', ...(track ? { track } : {}) } });

describe('buildCatalog (AC-1)', () => {
  it('keeps plain courses in order, and groups industry courses under one entry per domain', () => {
    const cat = buildCatalog([c('b'), c('a', { isDefault: true }), dom('bank-hard', 'bank', 'Banking', 'hard'), dom('bank-easy', 'bank', 'Banking', 'easy'), dom('gov', 'gov', 'Government'), dom('air', 'air', 'Airlines')]);
    expect(cat.general.map(x => x.slug)).toEqual(['b', 'a']); // input order is kept: the server already put the default first
    expect(cat.domains.map(d => d.name)).toEqual(['Airlines', 'Banking', 'Government']);
    const bank = cat.domains.find(d => d.key === 'bank')!;
    expect(bank.tracked).toBe(true); expect(bank.main.slug).toBe('bank-hard'); expect(bank.list).toHaveLength(2);
    expect(cat.domains.find(d => d.key === 'gov')!.tracked).toBe(false);
  });
  it('an empty list is an empty catalogue', () => { expect(buildCatalog([])).toEqual({ general: [], domains: [], families: [] }); });
});

describe('initialSlug (AC-2)', () => {
  const list = [c('x'), c('y', { isDefault: true }), c('z')];
  it('keeps a pick that is still listed', () => expect(initialSlug(list, 'z')).toBe('z'));
  it('falls back to the default, then the first, then empty', () => {
    expect(initialSlug(list, 'gone')).toBe('y');
    expect(initialSlug([c('x'), c('z')], '')).toBe('x');
    expect(initialSlug([], 'x')).toBe('');
  });
});

describe('courseState (AC-3): the course area is never hidden', () => {
  it('names each situation', () => {
    expect(courseState(null, false)).toBe('loading');
    expect(courseState([], true)).toBe('error');
    expect(courseState(null, true)).toBe('error');
    expect(courseState([], false)).toBe('empty');
    expect(courseState([c('a')], false)).toBe('ready');
  });
});

describe('courseError (AC-4)', () => {
  const list = [c('plain', { isDefault: true }), dom('bank-hard', 'bank', 'Banking', 'hard'), dom('bank-critical', 'bank', 'Banking', 'critical'), dom('gov', 'gov', 'Government')];
  it('lets the account be made when no course is open', () => expect(courseError([], '', false, '')).toBeNull());
  it('asks for a course when some are open and none is chosen', () => expect(courseError(list, '', false, '')).toMatch(/choose your course/i));
  it('asks for a track in a tracked domain with none chosen', () => expect(courseError(list, '', false, 'bank')).toMatch(/track/i));
  it('asks for the rules tick on a Critical track only', () => {
    expect(courseError(list, 'bank-critical', false, 'bank')).toMatch(/critical/i);
    expect(courseError(list, 'bank-critical', true, 'bank')).toBeNull();
    expect(courseError(list, 'bank-hard', false, 'bank')).toBeNull();
  });
  it('accepts a plain course', () => expect(courseError(list, 'plain', false, '')).toBeNull());
  it('rejects a slug that is not listed', () => expect(courseError(list, 'nope', false, '')).toMatch(/choose your course/i));
});

describe('not enrolled (AC-6)', () => {
  it('has its own code, status 403 and the old message', () => {
    const e = notEnrolled();
    expect(e.status).toBe(403); expect(e.code).toBe('NOT_ENROLLED'); expect(e.message).toBe(NOT_ENROLLED_MESSAGE);
  });
  it('guarded shows the course chooser for that code only', async () => {
    const choose = await guarded(async () => { throw notEnrolled(); })({}) as { type: unknown; props: Record<string, unknown> };
    const other = await guarded(async () => { throw forbidden(NOT_ENROLLED_MESSAGE); })({}) as { props: { message?: string } };
    expect(choose.props.message).toBeUndefined();
    expect(other.props.message).toBe(NOT_ENROLLED_MESSAGE); // a plain 403 still gets the no-access card (bug-audit test)
    expect(choose.type).not.toBe((other as unknown as { type: unknown }).type);
  });
});

describe('mergeCourses (AC-9): every institution sees the shared catalogue', () => {
  const own = [c('mine', { title: 'Mine', isDefault: true })];
  const shared = [c('mine', { title: 'Shared copy of mine' }), c('data', { title: 'Data', isDefault: true }), c('ai', { title: 'AI' })];
  it('adds the catalogue courses an institution does not have, and keeps its own default first', () => {
    const m = mergeCourses(own, shared);
    expect(m.map(x => x.slug)).toEqual(['mine', 'ai', 'data']);
    expect(m.find(x => x.slug === 'mine')!.title).toBe('Mine'); // its own copy wins
    expect(m.filter(x => x.isDefault).map(x => x.slug)).toEqual(['mine']);
  });
  it('an institution with no course of its own gets the whole catalogue, with the catalogue default', () => {
    const m = mergeCourses([], shared);
    expect(m.map(x => x.slug)).toEqual(['data', 'ai', 'mine']);
    expect(m[0].isDefault).toBe(true);
  });
  it('a course the institution has hidden (unpublished copy) is not offered again', () => {
    expect(mergeCourses([], shared, ['data']).map(x => x.slug)).toEqual(['ai', 'mine']);
  });
  it('nothing in either list is nothing', () => expect(mergeCourses([], [])).toEqual([]));
});

describe('filters (AC-11): Data Analytics and GenAI, and a domain filter per family', () => {
  const list = [c('ai-accelerator', { title: 'AI Accelerator: GenAI for work', isDefault: true }), c('data-analytics-journey', { title: 'Data Analytics Journey' }), dom('bank-hard', 'bank', 'Banking', 'hard'), dom('gov', 'gov', 'Government')];
  it('sorts each course into Data Analytics or GenAI', () => {
    expect(list.map(categoryOf)).toEqual(['genai', 'data', 'data', 'data']);
    expect(filterByCategory(list, 'genai').map(x => x.slug)).toEqual(['ai-accelerator']);
    expect(filterByCategory(list, 'all')).toHaveLength(4);
  });
  it('offers the category filter only when both are present, Data Analytics first', () => {
    expect(categoriesIn(list)).toEqual(['data', 'genai']);
    expect(categoriesIn(filterByCategory(list, 'data'))).toEqual(['data']);
  });
  it('any course family gets its own domain filter, labelled', () => {
    const gen = (slug: string, domain: string) => c(slug, { config: { family: 'genai-domain', domain, name: domain, problem: 'p' } });
    const cat = buildCatalog([...list, gen('g1', 'sales'), gen('g2', 'support')]);
    expect(cat.families.map(f => f.family)).toEqual(['data-analytics-domain', 'genai-domain']);
    expect(cat.families[1].domains.map(d => d.key)).toEqual(['sales', 'support']);
    expect(familyLabel('data-analytics-domain')).toBe('Data Analytics by industry domain');
    expect(familyLabel('genai-domain')).toBe('GenAI by domain');
    expect(cat.general.map(x => x.slug)).toEqual(['ai-accelerator', 'data-analytics-journey']);
  });
});
