import { route, body } from '@/lib/server/http';
import { requireCtx, hasPerm } from '@/lib/server/context';
import { forbidden } from '@/lib/server/errors';
import { requireModuleOn } from '@/lib/domain/customize';
import { adminGetIdea, adminSetIdeaStatus, setIdeaStatusSchema } from '@/lib/domain/ideas';
const gate = async () => {
  const ctx = await requireCtx(); await requireModuleOn(ctx, 'feedback.ideas');
  if (!hasPerm(ctx, 'institute:manage')) throw forbidden();
  return ctx;
};
export const GET = route(async (_req, p) => adminGetIdea(await gate(), p.id));
export const PATCH = route(async (req, p) => { const ctx = await gate(); return adminSetIdeaStatus(ctx, p.id, await body(req, setIdeaStatusSchema)); }, { limit: { name: 'admin-idea', max: 120, windowMs: 60_000 } });
