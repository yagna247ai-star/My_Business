/**
 * Vendor-agnostic LangChain & HTTP error classifier (spec §3.2, P0 T3/T4).
 * Maps rate limits, auth/permission errors, and transient outages without importing any vendor SDK.
 */
import type { GatewayErrorKind } from './types';

function extractStatus(err: unknown): number | null {
  if (!err || typeof err !== 'object') return null;
  const e = err as Record<string, unknown>;
  for (const field of ['status', 'statusCode', 'httpStatus']) {
    if (typeof e[field] === 'number') return e[field] as number;
  }
  if (e.response && typeof e.response === 'object') {
    const s = (e.response as Record<string, unknown>).status;
    if (typeof s === 'number') return s;
  }
  if (e.cause) return extractStatus(e.cause);
  return null;
}

function extractMessage(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && 'message' in err) return String((err as { message: unknown }).message);
  return String(err);
}

export function classifyGatewayError(err: unknown): GatewayErrorKind {
  const status = extractStatus(err);
  const msg = extractMessage(err);
  const name = err instanceof Error ? err.name : '';

  if (
    status === 429 ||
    /RateLimit/i.test(name) ||
    /\b429\b|rate[\s_-]?limit|too many requests|RESOURCE_EXHAUSTED|quota exceeded/i.test(msg)
  ) {
    return 'rate_limit';
  }

  if (
    status === 401 ||
    status === 403 ||
    /AuthenticationError|PermissionDenied/i.test(name) ||
    /\b(401|403)\b|invalid[\s_-]?api[\s_-]?key|API_KEY_INVALID|PERMISSION_DENIED|UNAUTHENTICATED|unauthorized|authentication failed/i.test(
      msg,
    )
  ) {
    return 'auth';
  }

  return 'unavailable';
}
