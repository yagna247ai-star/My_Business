import { requirePerm } from '@/lib/server/context';
import { guarded } from '@/lib/server/page';
import { setupSnapshot, offerableCourses, mandatoryCourseCheck } from '@/lib/domain/setup';
import { setupStatus } from '@/lib/domain/setupCore';
import { SetupChecklist } from '@/components/settings/SetupChecklist';

export const metadata = { title: 'Setup' };
async function Setup() {
  const ctx = await requirePerm('institute:manage');
  const snap = await setupSnapshot(ctx);
  const status = setupStatus(snap);
  const offerable = status.steps.find(s => s.id === 'courses')!.state === 'blocked' ? [] : await offerableCourses(ctx);
  const check = ctx.superAdmin ? await mandatoryCourseCheck(ctx) : null;
  return (<>
    <section className="ph ph-plain"><h1 id="pageTitle">Set up {ctx.tenantName}</h1>
      <p className="desc">Six steps, in order. Each one opens the screen that does the work and shows what is still missing, read live from your data.</p></section>
    <div style={{ marginTop: 18 }}><SetupChecklist status={JSON.parse(JSON.stringify(status))} offerable={JSON.parse(JSON.stringify(offerable))} institution={ctx.tenantName} /></div>
    {check && (
      <section className="card card-pad stack gap-8" style={{ marginTop: 18, maxWidth: 820 }} aria-labelledby="whyT">
        <h2 className="h4" id="whyT" style={{ margin: 0 }}>Why is the AI-Powered Data Analytics course (not) offered? <span className="badge">Super Admin</span></h2>
        <p className="small text-2" style={{ margin: 0 }}>Catalogue institution setting: <b>{check.catalogue.setting ?? 'not set'}</b> → {check.catalogue.found ?? 'no institution with that short name'}. Offered at sign-up in {ctx.tenantName}: <b>{check.listedHere.length ? check.listedHere.join(', ') : 'no'}</b>.</p>
        {check.journeys.length === 0 && <p className="callout warn small">No journey in any institution has this slug or a title containing “AI-Powered Data Analytics”. It has to be loaded first.</p>}
        {check.journeys.map((j, i) => (
          <div key={i} className="card card-pad" style={{ padding: 12 }}>
            <b>{j.title}</b> <span className="muted small">· {j.institution} · {j.levels} levels · matched by {j.matchedBy}</span>
            {j.eligible ? <p className="small" style={{ margin: '4px 0 0', color: 'var(--success, #1a7f4b)' }}>Can be offered: published, active institution, Level 1 exists.</p>
              : <ul className="small" style={{ margin: '4px 0 0', paddingLeft: 18 }}>{j.problems.map(p => <li key={p}>{p}</li>)}</ul>}
          </div>
        ))}
      </section>
    )}
  </>);
}
export default guarded(Setup);
