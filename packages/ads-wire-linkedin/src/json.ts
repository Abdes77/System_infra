// Reading an answer's JSON without losing a digit, and the end of the old paging.

type Reviver = (key: string, value: unknown, context: { source?: string }) => unknown;
/** TypeScript's library does not know the reviver's third argument; Node 22 gives it. */
const parse = JSON.parse as (text: string, reviver: Reviver) => unknown;

/** A number that is not a safe integer in plain digits stays its source text: `12.50`, a long id. */
const exact: Reviver = (_, value, { source }) =>
  typeof value !== 'number' ||
  source === undefined ||
  (Number.isSafeInteger(value) && /^-?[0-9]+$/.test(source))
    ? value
    : source;

/** `{ ok: false }` for bytes that are not UTF-8, for no JSON, and for JSON too deep to read. */
export function readJson(body: Uint8Array): { ok: true; value: unknown } | { ok: false } {
  try {
    return {
      ok: true,
      value: parse(new TextDecoder('utf-8', { fatal: true }).decode(body), exact),
    };
  } catch {
    return { ok: false };
  }
}

export function isObject(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** The rows of a list. An answer without them throws, which `parsing` makes class unknown. */
export function elementsOf(answer: unknown): unknown[] {
  if (isObject(answer) && Array.isArray(answer.elements)) return answer.elements;
  throw new TypeError('The answer has no elements');
}

/**
 * New paging (`pageSize`, `pageToken`): `metadata.nextPageToken`; absent, null or empty is null.
 * Anything else that is no text throws, so a list never ends early in silence, and so does the token
 * of the page that was `asked` for: such a list would never end.
 */
export function nextPageToken(answer: unknown, asked: string | null): string | null {
  const metadata = (isObject(answer) ? answer.metadata : null) ?? {};
  const token = isObject(metadata) ? (metadata.nextPageToken ?? '') : metadata;
  if (typeof token !== 'string') throw new TypeError('The token of the next page is no text');
  if (token === asked) throw new TypeError('The next page is the same page');
  return token === '' ? null : token;
}

/**
 * Old paging (`start`, `count`; page roles, lead forms, leads): the next `start`, or null at the
 * end. LinkedIn may give fewer rows than asked, so its own `paging` decides too.
 */
export function nextStart(answer: unknown, start: number, asked: number): string | null {
  if (!isObject(answer) || !Array.isArray(answer.elements)) return null;
  const rows = answer.elements.length;
  if (rows === 0) return null;
  const { count, total, links } = isObject(answer.paging) ? answer.paging : {};
  const full = typeof count === 'number' && count > 0 ? Math.min(asked, count) : asked;
  const linked = Array.isArray(links) && links.some((l) => isObject(l) && l.rel === 'next');
  const next = start + rows;
  return rows >= full || linked || (typeof total === 'number' && next < total) ? `${next}` : null;
}

/** The cursor of the old paging as the `start` to ask for. */
export function startOf(cursor: string | null): number {
  if (cursor === null) return 0;
  const start = /^[0-9]+$/.test(cursor) ? Number(cursor) : Number.NaN;
  if (!Number.isSafeInteger(start)) throw new TypeError('The cursor is not a number');
  return start;
}
