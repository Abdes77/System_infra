// The platform's default design pack (QDSN.3) for the admin app: `GET /api/design/default` of the
// staff instance, read without a session so the sign-in page shows it too.
import { DEFAULT_DESIGN_PACK_KEY, isDesignPackKey } from '@erp/config/design';
import { queryOptions } from '@tanstack/react-query';

/**
 * The key of the platform's default pack. A refused, failed or late read, or a key no pack has,
 * gives `default`; it never throws.
 */
export async function loadPlatformDesign(timeoutMs = 3000): Promise<string> {
  try {
    const res = await fetch('/api/design/default', { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return DEFAULT_DESIGN_PACK_KEY;
    const design = ((await res.json()) as { design?: unknown } | null)?.design;
    return isDesignPackKey(design) ? design : DEFAULT_DESIGN_PACK_KEY;
  } catch {
    return DEFAULT_DESIGN_PACK_KEY;
  }
}

/**
 * The platform default as `Root` reads it: once per page load, kept while the page lives. The
 * Design page puts the key `design.platformSet` answered here, so the app switches in place.
 */
export const platformDesignQuery = () =>
  queryOptions({
    queryKey: ['design', 'platform'] as const,
    queryFn: () => loadPlatformDesign(),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });

/** True for the key of `platformDesignQuery` only, the one query a session's end keeps. */
export function isPlatformDesignKey(key: readonly unknown[]): boolean {
  return key.length === 2 && key[0] === 'design' && key[1] === 'platform';
}
