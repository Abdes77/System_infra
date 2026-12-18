// The allowed origins of a widget channel (docs/design/part-36.md 4.3; autobuild/SPEC.md QINB.30,
// "Decisions taken by default"): exact origins compared as scheme, host and port, at most
// `MAX_ALLOWED_ORIGINS` per channel; `https://` only, `http://` only under `APP_ENV=test` (the
// local test sites). `https://example.com` does not allow `https://www.example.com` or
// `http://example.com`. An empty list allows nothing.
//
// Ported from the owner's repository (`packages/channels/widget/src/origins.ts`, see
// THIRD_PARTY.md): `http:` is refused outside tests, and the option `allowHttp` names that rule.

/** The most allowed origins of one widget channel. */
export const MAX_ALLOWED_ORIGINS = 10;
/** The longest origin text read. */
export const MAX_ORIGIN_LENGTH = 300;

export interface OriginOptions {
  /** Whether `http://` origins count; default only under `APP_ENV=test`. */
  allowHttp?: boolean;
}

const isTestEnv = (): boolean => (process.env.APP_ENV ?? '').trim().toLowerCase() === 'test';

/** `scheme://host[:port]` in lower case without a default port, or null when it is not one. */
export function normalizeOrigin(
  value: string | null | undefined,
  options: OriginOptions = {},
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (trimmed === '' || trimmed === 'null' || trimmed.length > MAX_ORIGIN_LENGTH) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  const allowHttp = options.allowHttp ?? isTestEnv();
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) return null;
  if (url.username !== '' || url.password !== '') return null;
  // An origin has no path; tolerate a trailing slash in a stored setting.
  if (url.pathname !== '/' || url.search !== '' || url.hash !== '') return null;
  if (trimmed.includes('?') || trimmed.includes('#')) return null;
  return url.origin.toLowerCase();
}

/** Whether `origin` is one of `allowed`, both normalized. */
export function isOriginAllowed(
  origin: string | null | undefined,
  allowed: readonly string[],
  options: OriginOptions = {},
): boolean {
  const normalized = normalizeOrigin(origin, options);
  if (normalized === null) return false;
  return allowed.some((entry) => normalizeOrigin(entry, options) === normalized);
}
