// Where pages live in the address (docs/ARCHITECTURE.md §9): a page is `/p/<pageId>` with its
// parameters in the query string; a drawer is the query parameter `drawer=<pageId>` with its own
// parameters as `drawer.<name>`; a modal window is `modal=<pageId>` with `modal.<name>`. Values are read by the type the page declares; a value that does
// not fit its type counts as null, as an unfit `page.<name>` does in an expression.
import type { PageParam, ParamType } from '@erp/config';
import type { ScopeValue } from '@erp/records/expr';

export interface RuntimeLocation {
  pathname: string;
  query: URLSearchParams;
}

/** Parameters as a route has them; one it knows and has no value for counts as null. */
export type RouteParams = Readonly<Record<string, string | undefined>>;

/** The query parameter that names the page shown in the drawer. */
export const DRAWER_PARAM = 'drawer';
/** The prefix of the drawer page's parameters in the query string. */
export const DRAWER_PARAM_PREFIX = 'drawer.';

/** The query parameter that names the page shown in the modal window. */
export const MODAL_PARAM = 'modal';
/** The prefix of the modal page's parameters in the query string. */
export const MODAL_PARAM_PREFIX = 'modal.';

const PAGE_PATH = /^\/p\/([^/]+)\/?$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Splits a path with its query string (`/p/x?a=1`) into path and query. */
export function parseHref(href: string): RuntimeLocation {
  const url = new URL(href, 'http://runtime.invalid');
  return { pathname: url.pathname, query: url.searchParams };
}

/** The page id of `/p/<pageId>`; null for any other path. */
export function pageIdOf(pathname: string): string | null {
  const match = PAGE_PATH.exec(pathname);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

function realDate(raw: string): boolean {
  const m = DATE.exec(raw);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** A query-string value read as a parameter of `type`; null when absent or unfit. */
export function coerceParam(type: ParamType, raw: string | null): ScopeValue {
  if (raw === null) return null;
  switch (type) {
    case 'text':
      return raw;
    case 'number': {
      if (raw.trim() === '') return null;
      const n = Number(raw);
      return Number.isFinite(n) ? n : null;
    }
    case 'boolean':
      return raw === 'true' ? true : raw === 'false' ? false : null;
    case 'date':
      return realDate(raw) ? raw : null;
    case 'id':
      return UUID.test(raw) ? raw : null;
    default:
      return null;
  }
}

/**
 * The declared parameters of a page, read from the query string (`prefix` for the drawer). A name in
 * `given` (what the route gives) is read from there alone, whatever the query says.
 */
export function readParams(
  params: readonly PageParam[],
  query: URLSearchParams,
  prefix = '',
  given: RouteParams = {},
): Record<string, ScopeValue> {
  const out: Record<string, ScopeValue> = {};
  for (const p of params) {
    const raw = Object.hasOwn(given, p.name) ? given[p.name] : query.get(prefix + p.name);
    out[p.name] = coerceParam(p.type, raw ?? null);
  }
  return out;
}

/** A value as it is written into the query string; null for nothing to write. */
export function encodeParam(value: ScopeValue | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return null;
}

function appendParams(
  query: URLSearchParams,
  params: Readonly<Record<string, ScopeValue>>,
  prefix: string,
): void {
  for (const [name, value] of Object.entries(params)) {
    const encoded = encodeParam(value);
    if (encoded !== null) query.set(prefix + name, encoded);
  }
}

function hrefOf(pathname: string, query: URLSearchParams): string {
  const search = query.toString();
  return search ? `${pathname}?${search}` : pathname;
}

/** `/p/<pageId>` with the given parameters; null values are left out. */
export function pageHref(
  pageId: string,
  params: Readonly<Record<string, ScopeValue>> = {},
): string {
  const query = new URLSearchParams();
  appendParams(query, params, '');
  return hrefOf(`/p/${encodeURIComponent(pageId)}`, query);
}

/** The address without the query parts of `param` and its parameters; the rest is kept as is. */
function withoutPart(location: RuntimeLocation, param: string, prefix: string): URLSearchParams {
  const query = new URLSearchParams();
  for (const [key, value] of location.query) {
    if (key === param || key.startsWith(prefix)) continue;
    query.append(key, value);
  }
  return query;
}

/**
 * The current address with the drawer replaced: `pageId` null closes it. The open page, its
 * parameters and the modal part stay as they are.
 */
export function drawerHref(
  location: RuntimeLocation,
  pageId: string | null,
  params: Readonly<Record<string, ScopeValue>> = {},
): string {
  const query = withoutPart(location, DRAWER_PARAM, DRAWER_PARAM_PREFIX);
  if (pageId !== null) {
    query.set(DRAWER_PARAM, pageId);
    appendParams(query, params, DRAWER_PARAM_PREFIX);
  }
  return hrefOf(location.pathname, query);
}

/**
 * The current address with the modal window replaced: `pageId` null closes it. The open page, its
 * parameters and the drawer part stay as they are.
 */
export function modalHref(
  location: RuntimeLocation,
  pageId: string | null,
  params: Readonly<Record<string, ScopeValue>> = {},
): string {
  const query = withoutPart(location, MODAL_PARAM, MODAL_PARAM_PREFIX);
  if (pageId !== null) {
    query.set(MODAL_PARAM, pageId);
    appendParams(query, params, MODAL_PARAM_PREFIX);
  }
  return hrefOf(location.pathname, query);
}
