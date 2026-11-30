'use client';
/**
 * Course cards with the details of the chosen course, shared by the sign-up page and the "Choose your course" page
 * (docs/REGISTRATION_REDESIGN_SPEC.md). The learner picks; the page decides nothing for them except the recommended default.
 */
import { buildCatalog, type CourseOption } from '@/lib/domain/courseCatalogCore';
import { TrackPicker } from '@/components/learn/TrackPicker';
import { useT } from '@/components/i18n/I18nProvider';
import { Tr } from '@/components/i18n/Tr';
import { Tv } from '@/components/i18n/Tv';

const SHOWN = 6; // level titles listed before "and N more"

export function CourseDetail({ course }: { course: CourseOption }) {
  const t = useT();
  const outline = course.outline ?? [];
  return (
    <section className="course-detail" aria-label={t('About this course')}>
      <div className="row gap-8 wrap" style={{ alignItems: 'baseline' }}>
        <h3 className="h4" style={{ margin: 0 }}><Tv v={course.title} /></h3>
        <span className="badge badge-info">{t('{n} levels', { n: course.levels })}</span>
      </div>
      {course.description && <p className="small text-2" style={{ margin: '6px 0 0' }}><Tv v={course.description} /></p>}
      {outline.length > 0 && (
        <ol className="course-outline">
          {outline.slice(0, SHOWN).map(l => <li key={l.idx}><span className="lvl-n">L{String(l.idx).padStart(2, '0')}</span> <Tv v={l.title} /></li>)}
          {outline.length > SHOWN && <li className="muted"><Tr>and</Tr> {outline.length - SHOWN} <Tr>more levels</Tr></li>}
        </ol>
      )}
      <p className="small" style={{ margin: '8px 0 0' }}><b><Tr>Level 1 opens as soon as you start.</Tr></b> <Tr>You earn points and a title at every level, and you can ask for help at any step.</Tr></p>
    </section>
  );
}

export function CoursePicker({ courses, slug, onPick, domainKey, onDomain, ack, onAck, error, disabled }: {
  courses: CourseOption[]; slug: string; onPick: (slug: string) => void; domainKey: string; onDomain: (key: string) => void;
  ack: boolean; onAck: (v: boolean) => void; error?: string; disabled?: boolean;
}) {
  const t = useT();
  const cat = buildCatalog(courses);
  const current = cat.domains.find(d => d.key === domainKey) ?? cat.domains.find(d => d.list.some(c => c.slug === slug));
  const domainActive = !!current && (current.list.some(c => c.slug === slug) || (current.tracked && slug === ''));
  const chosen = courses.find(c => c.slug === slug) ?? (domainActive ? current!.main : undefined);
  const chooseDomain = (key: string) => { const d = cat.domains.find(x => x.key === key); if (!d) return; onDomain(key); onAck(false); onPick(d.tracked ? '' : d.main.slug); };

  return (
    <fieldset className="stack gap-8" style={{ border: 0, padding: 0, margin: 0 }} aria-describedby={error ? 'course-h' : undefined}>
      <legend className="sr-only"><Tr>Choose your course</Tr></legend>
      <div className="course-grid" id="journeySlug" tabIndex={-1}>
        {cat.general.map(c => {
          const on = slug === c.slug && !domainActive;
          return (
            <label key={c.slug} className={`course-card${on ? ' on' : ''}`}>
              <input type="radio" name="course" value={c.slug} checked={on} disabled={disabled} onChange={() => { onDomain(''); onAck(false); onPick(c.slug); }} />
              <span className="course-body">
                <span className="course-title"><Tv v={c.title} />{c.isDefault && <span className="badge badge-gold"><Tr>Recommended</Tr></span>}</span>
                <span className="small text-2"><Tv v={c.description || t('{n} levels', { n: c.levels })} /></span>
                <span className="xs muted">{t('{n} levels', { n: c.levels })}</span>
              </span>
            </label>
          );
        })}
        {cat.domains.length > 0 && (
          <div className={`course-card${domainActive ? ' on' : ''}`}>
            <input type="radio" name="course" value="domain" aria-label={t('Data Analytics by industry domain')} checked={domainActive} disabled={disabled} onChange={() => chooseDomain((current ?? cat.domains[0]).key)} />
            <span className="course-body">
              <span className="course-title"><Tr>Data Analytics by industry domain</Tr><span className="badge badge-info">{cat.domains.length} <Tr>domains</Tr></span></span>
              <span className="small text-2"><Tr>45 days on one real enterprise problem from your industry: Databricks, Unity Catalog, bronze/silver/gold, Power BI, ML and go-live.</Tr></span>
              <label className="field-label" htmlFor="domainSelect" style={{ marginTop: 8 }}><Tr>Your industry domain</Tr></label>
              <select id="domainSelect" className="select" value={domainActive ? current!.key : ''} disabled={disabled} onChange={e => e.target.value && chooseDomain(e.target.value)}>
                {!domainActive && <option value="">{t('Choose a domain…')}</option>}
                {cat.domains.map(d => <option key={d.key} value={d.key}>{d.name} — {d.tracked ? t('4 tracks: Easy to Critical') : d.problem}</option>)}
              </select>
              {domainActive && current!.tracked && (
                <TrackPicker domain={current!.key} options={current!.list.map(c => ({ slug: c.slug, track: c.config!.track ?? 'hard' }))} value={slug} disabled={disabled}
                  onPick={s => { onAck(false); onPick(s); }} ack={ack} onAck={onAck} error={error} />
              )}
            </span>
          </div>
        )}
      </div>
      {error && !(domainActive && current!.tracked) && <div className="field-err" id="course-h" role="alert"><Tv v={error} /></div>}
      {chosen && <CourseDetail course={chosen} />}
    </fieldset>
  );
}
