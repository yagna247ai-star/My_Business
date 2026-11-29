import { requireCtx } from '@/lib/server/context';
import { listResources } from '@/lib/domain/resources';
import { guarded } from '@/lib/server/page';
import { Tr } from '@/components/i18n/Tr';
import { PlanBox } from '@/components/resources/PlanBox';

export const metadata = { title: 'Resources' };

const CHIP: Record<string, { bg: string; fg: string }> = {
  solid: { bg: '#dcfce7', fg: '#166534' }, done: { bg: '#ecfccb', fg: '#3f6212' }, revisit: { bg: '#fef3c7', fg: '#92400e' }, todo: { bg: '#f3f4f6', fg: '#4b5563' }, skipped: { bg: '#f3f4f6', fg: '#6b7280' },
};
const Chip = ({ s }: { s: string }) => <span className="small" style={{ background: CHIP[s]?.bg, color: CHIP[s]?.fg, borderRadius: 999, padding: '2px 10px', fontWeight: 600 }}>{s === 'todo' ? 'to do' : s}</span>;

async function Resources() {
  const ctx = await requireCtx();
  const journeys = await listResources(ctx);
  return (<>
    <section className="ph ph-plain"><h1 id="pageTitle"><Tr>Resources</Tr></h1><p className="desc"><Tr>One short, visual page for every level and every activity: what you learned, what you missed, and what to improve next time. Open the PDF to keep it, print it or share it. Only you can see these.</Tr></p></section>
    {!journeys.length && <p className="callout" style={{ marginTop: 18 }}><Tr>Start a journey and your Resources appear here as you learn.</Tr></p>}
    {journeys.map(j => (
      <section key={j.title} className="stack gap-12" style={{ marginTop: 22 }} aria-label={j.title}>
        <h2 className="h3">{j.title}</h2>
        {j.levels.map(l => (
          <article key={l.levelId} className="card card-pad stack gap-8">
            <div className="row gap-12 wrap" style={{ alignItems: 'center', justifyContent: 'space-between' }}>
              <div><b>{j.title} · <Tr>Level</Tr> {l.idx}</b><div className="small muted">{l.title}</div></div>
              {l.pack
                ? <div className="row gap-8" style={{ alignItems: 'center' }}><span className="small">{l.pack.ring.done}/{l.pack.ring.total} <Tr>done</Tr></span><a className="btn btn-primary btn-sm" href={`/api/v1/resources/levels/${l.levelId}/pdf`} target="_blank" rel="noopener noreferrer"><Tr>Open PDF</Tr></a></div>
                : <span className="small muted"><Tr>Opens when you reach it</Tr></span>}
            </div>
            {l.pack && <>
              <p className="small" style={{ margin: 0 }}>{l.pack.scenario}</p>
              <details>
                <summary className="small" style={{ cursor: 'pointer' }}><Tr>See the activities, what you learned, missed and should improve</Tr></summary>
                <div className="stack gap-12" style={{ marginTop: 10 }}>
                  <div className="grid gap-8" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
                    <div className="small"><b style={{ color: '#166534' }}><Tr>I learned</Tr></b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{l.pack.learned.length ? l.pack.learned.map(x => <li key={x}>{x}</li>) : <li className="muted"><Tr>Nothing yet</Tr></li>}</ul></div>
                    <div className="small"><b style={{ color: '#92400e' }}><Tr>I missed</Tr></b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{l.pack.missed.length ? l.pack.missed.map(m => <li key={m.text}>{m.text}<span className="muted"> · {m.why}</span></li>) : <li className="muted">{l.pack.noGaps ? <Tr>No gaps. Nice work.</Tr> : <Tr>Nothing missed so far</Tr>}</li>}</ul></div>
                    <div className="small"><b style={{ color: '#1d4ed8' }}><Tr>Improve next time</Tr></b><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{l.pack.improve.length ? l.pack.improve.map(i => <li key={i.action}>{i.action}<span className="muted"> · {i.how}</span></li>) : <li className="muted"><Tr>Keep going</Tr></li>}</ul></div>
                  </div>
                  <PlanBox levelId={l.levelId} actions={l.actions} suggestions={l.suggestions} />
                  <ul className="stack gap-8" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                    {l.activities.map(a => (
                      <li key={a.idx} className="row gap-8 wrap small" style={{ alignItems: 'center', justifyContent: 'space-between', borderTop: '1px solid var(--line, #e5e7eb)', paddingTop: 8 }}>
                        <span><b>{a.idx}. {a.title}</b> <Chip s={a.status} /> <span className="muted">· {a.did}</span></span>
                        {a.status !== 'todo' && <a href={`/api/v1/resources/levels/${l.levelId}/pdf?activity=${a.idx}`} target="_blank" rel="noopener noreferrer"><Tr>Open PDF</Tr></a>}
                      </li>
                    ))}
                  </ul>
                </div>
              </details>
            </>}
          </article>
        ))}
      </section>
    ))}
  </>);
}
export default guarded(Resources);
