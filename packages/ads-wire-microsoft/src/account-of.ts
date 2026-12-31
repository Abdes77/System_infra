// The account a finished request acts on, read back from the request itself. The transport compares
// it with the account it was asked to work in, so this file trusts nothing that built the request.
import { idFrom, isObject, refuse } from './request.ts';
import type { WireRequest } from './wire.ts';

const ACCOUNT_MEMBERS = ['accountid', 'accountids'];
const PARENT_MEMBER = 'parentcustomerid';

/** Every member of `value` at any depth, its name in lower case. */
function* members(value: unknown): Generator<[string, unknown]> {
  if (Array.isArray(value)) {
    for (const entry of value) yield* members(entry);
  } else if (isObject(value)) {
    for (const [name, inner] of Object.entries(value)) {
      yield [name.toLowerCase(), inner];
      yield* members(inner);
    }
  }
}

/** The names in the text of a valid JSON value. JSON.parse keeps only the last of two alike. */
function namesIn(text: string): string[] {
  return [...text.matchAll(/("[^"\\]*(?:\\.[^"\\]*)*")\s*(:?)/g)]
    .filter(([, , colon]) => colon === ':')
    .map(([, name]) => String(JSON.parse(name as string)).toLowerCase());
}

function bodyMembers(body: string | Uint8Array): [string, unknown][] {
  let found: [string, unknown][];
  let names: string[];
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const text = typeof body === 'string' ? body : decoder.decode(body);
    found = [...members(JSON.parse(text))];
    names = namesIn(text);
  } catch {
    return refuse('unreadable_body', null, 'The body of the request is not JSON.');
  }
  if (names.length !== found.length) {
    refuse('unreadable_body', null, 'The body of the request names a member twice.');
  }
  return found;
}

function idsOf(value: unknown): string[] {
  if (value === null) return [];
  return (Array.isArray(value) ? value : [value]).map(
    (id) => idFrom(id) ?? refuse('bad_id', null, 'The request names an account that is no id.'),
  );
}

function onlyOne(ids: string[]): string | null {
  if (new Set(ids).size > 1) refuse('two_accounts', null, 'The request names two accounts.');
  return ids[0] ?? null;
}

/** null: the request names no account. Throws for two accounts and for a body it cannot read. */
export function accountOf(request: WireRequest): string | null {
  const inHeaders = Object.entries(request.headers)
    .filter(([name]) => name.toLowerCase() === 'customeraccountid')
    .map(([, value]) => value);
  const inBody = request.body === undefined ? [] : bodyMembers(request.body);
  const named = (names: string[]) =>
    inBody.filter(([name]) => names.includes(name)).flatMap(([, value]) => idsOf(value));

  const account = onlyOne([...inHeaders.flatMap(idsOf), ...named(ACCOUNT_MEMBERS)]);
  if (account !== null || !new URL(request.url).hostname.startsWith('clientcenter.'))
    return account;
  return onlyOne(named([PARENT_MEMBER]));
}
