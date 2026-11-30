import { requirePerm } from '@/lib/server/context';
import { guarded } from '@/lib/server/page';
import { setupSnapshot, offerableCourses } from '@/lib/domain/setup';
import { setupStatus } from '@/lib/domain/setupCore';
import { SetupChecklist } from '@/components/settings/SetupChecklist';

export const metadata = { title: 'Setup' };
async function Setup() {
  const ctx = await requirePerm('institute:manage');
  const snap = await setupSnapshot(ctx);
  const status = setupStatus(snap);
  const offerable = status.steps.find(s => s.id === 'courses')!.state === 'blocked' ? [] : await offerableCourses(ctx);
  return (<>
    <section className="ph ph-plain"><h1 id="pageTitle">Set up {ctx.tenantName}</h1>
      <p className="desc">Six steps, in order. Each one opens the screen that does the work and shows what is still missing, read live from your data.</p></section>
    <div style={{ marginTop: 18 }}><SetupChecklist status={JSON.parse(JSON.stringify(status))} offerable={JSON.parse(JSON.stringify(offerable))} institution={ctx.tenantName} /></div>
  </>);
}
export default guarded(Setup);
