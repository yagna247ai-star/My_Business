// docs/RESOURCES_MODULE_SPEC.md: the Recall Card PDF of one level, or of one activity with ?activity=N. Owner only, never cached.
import { NextRequest } from 'next/server';
import { route } from '@/lib/server/http';
import { requireCtx } from '@/lib/server/context';
import { badRequest } from '@/lib/server/errors';
import { levelPdf } from '@/lib/domain/resources';

export const maxDuration = 60;
export const GET = route(async (req: NextRequest, p) => {
  const raw = req.nextUrl.searchParams.get('activity');
  const activity = raw == null ? undefined : Number(raw);
  if (activity != null && (!Number.isInteger(activity) || activity < 1 || activity > 12)) throw badRequest('Choose an activity from 1 to 12.');
  const { bytes, filename } = await levelPdf(await requireCtx(), p.levelId, activity);
  return new Response(Buffer.from(bytes), { headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${filename}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
}, { limit: { name: 'resources-pdf', max: 40, windowMs: 60_000 } });
