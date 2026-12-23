// Which account a finished request acts on, read back from the request alone (Q41.708).
import { parseJson, readJson } from './json.ts';
import type { WireRequest } from './wire.ts';

const ACCOUNT_KEYS = ['account_id', 'act', 'ad_account_id'];
/** What stands under these is a person's words or Meta's cursor, also when it looks like JSON. */
const FREE_TEXT = ['q', 'name', 'after', 'before'];
/** Edges of a business: the business id before them is the account of our manager's requests. */
const BUSINESS_EDGES = ['adaccount', 'owned_ad_accounts', 'client_pages'];

function tryJson(text: string): unknown {
  try {
    return parseJson(text);
  } catch {
    return undefined;
  }
}

/** The names `fields` asks for, as text or as a JSON list, without what stands inside brackets. */
function topFields(fields: string): string[] {
  const list = tryJson(fields);
  let depth = 0;
  let top = '';
  for (const c of Array.isArray(list) ? list.join(',') : fields) {
    if (c === '{' || c === '(') depth += 1;
    if (depth === 0) top += c;
    if (c === '}' || c === ')') depth -= 1;
  }
  return top.split(',').map((name) => name.trim().split('.')[0] ?? '');
}

/**
 * The digits of the account or business; null when the request names only another object. Throws
 * when it names two, and when its address or body cannot be read: then nobody can say.
 */
export function accountOf(request: WireRequest): string | null {
  const url = new URL(request.url);
  const found = new Set<string>();

  /** Only whole values under the account's own names count, never a part of a text. */
  const visit = (key: string, value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) visit(key, item);
    } else if (typeof value === 'object' && value !== null) {
      for (const [name, inner] of Object.entries(value)) visit(name, inner);
    } else if (ACCOUNT_KEYS.includes(key)) {
      const id = /^(?:act_)?(\d+)$/.exec(String(value))?.[1];
      if (id !== undefined) found.add(id);
    }
  };

  const path = decodeURIComponent(url.pathname).split('/').filter(Boolean);
  for (const segment of path) {
    const id = /^act_(\d+)$/.exec(segment)?.[1];
    if (id !== undefined) found.add(id);
  }
  const [, first = '', edge] = path;
  if (/^\d+$/.test(first)) {
    // `identityState` reads the Pages of the business as fields of the business itself.
    const asked = url.searchParams.getAll('fields').flatMap(topFields);
    const business =
      edge === undefined
        ? asked.some((name) => name === 'client_pages' || name === 'pending_client_pages')
        : BUSINESS_EDGES.includes(edge);
    if (business) found.add(first);
  }

  for (const [name, text] of url.searchParams) {
    visit(name, text);
    if (!FREE_TEXT.includes(name)) visit(name, tryJson(text));
  }
  const { body } = request;
  if (body !== undefined) visit('', typeof body === 'string' ? parseJson(body) : readJson(body));

  if (found.size > 1) throw new TypeError('the request names more than one account');
  return [...found][0] ?? null;
}
