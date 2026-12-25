// The people lookup (docs/design/part-07.md 2.10, 4.1): the id and name of each member of a
// tenant, open to every member, for mentions, the `user` field and pickers. Read from the sign-in
// library's member list (`listTenantMembers`), never copied into a tenant table, and cached per
// tenant for 30 seconds in this process. Never an email, never a role: `members.*` (grant
// `manageMembers`) stays the only way to those.
import { isMember as libraryIsMember, listTenantMembers } from '../auth/index.ts';

/** One member as every member of the tenant may see them. */
export interface Person {
  id: string;
  /** The member's name; `''` when they have none (never their email in its place). */
  name: string;
}

export interface PeopleQuery {
  /** Matches the start of any word of the name, without regard to case or accents. */
  query?: string;
  /** Those of these user ids that are members of the tenant, in the order given. */
  ids?: readonly string[];
  /** 1 to `PEOPLE_LIMIT_MAX`; applies to `query` and to the plain list, not to `ids`. */
  limit?: number;
}

/** How long the member list of a tenant is kept. */
export const PEOPLE_CACHE_MS = 30_000;
export const PEOPLE_LIMIT_DEFAULT = 10;
export const PEOPLE_LIMIT_MAX = 20;
export const PEOPLE_QUERY_MAX = 80;
export const PEOPLE_IDS_MAX = 100;

/**
 * The member lists, per tenant: the shape of `ttlCache` of `middleware/cache.ts` plus `delete`,
 * so that a failed read is not kept. It holds the promise, so concurrent calls read once.
 */
const cache = new Map<string, { at: number; value: Promise<readonly Person[]> }>();

/** Forgets every cached member list (tests). */
export function clearPeopleCache(): void {
  cache.clear();
}

/**
 * The marks that folding drops: the accents of Latin, Greek and Cyrillic letters and the vowel
 * points of Hebrew and Arabic, which a writer may leave out. Every other mark stays: the vowel
 * signs of Devanagari or Thai are part of the name ("कि" is not "क").
 */
const ACCENT =
  /(?:[\u0300-\u036f]|[\u0591-\u05bd]|[\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7]|[\u064b-\u065f]|\u0670)/g;

/** Lower case without accents, so that "jose" finds "José". */
const fold = (text: string): string =>
  text.normalize('NFKD').replace(ACCENT, '').toLocaleLowerCase('und');

// Whole code points (flag `u`), so that a letter written as a surrogate pair counts as a letter.
// A mark belongs to the word it is written in, so what follows it is not the start of a word.
const STARTS_WITH_WORD_CHAR = /^[\p{L}\p{N}]/u;
const ENDS_IN_WORD = /[\p{L}\p{N}\p{M}]$/u;

/** Whether `q` (folded, not empty) starts at the start of a word of `name` (folded). */
function matchesWordStart(name: string, q: string): boolean {
  if (!STARTS_WITH_WORD_CHAR.test(q)) return false;
  for (let i = name.indexOf(q); i >= 0; i = name.indexOf(q, i + 1)) {
    if (!ENDS_IN_WORD.test(name.slice(0, i))) return true;
  }
  return false;
}

/** Sorted by name, members without a name last, ties by id. */
function byName(a: Person, b: Person): number {
  if ((a.name === '') !== (b.name === '')) return a.name === '' ? 1 : -1;
  return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || (a.id < b.id ? -1 : 1);
}

/** The tenant's members, sorted by name, from the cache or the sign-in library. */
function membersOf(tenantId: string): Promise<readonly Person[]> {
  const now = Date.now();
  const cached = cache.get(tenantId);
  if (cached && now - cached.at < PEOPLE_CACHE_MS) return cached.value;
  const value = listTenantMembers(tenantId).then((rows) =>
    rows.map((m) => ({ id: m.userId, name: m.name.trim() })).sort(byName),
  );
  const entry = { at: now, value };
  cache.set(tenantId, entry);
  // A failed read is not kept: the next call asks the library again.
  value.catch(() => {
    if (cache.get(tenantId) === entry) cache.delete(tenantId);
  });
  return value;
}

const clampLimit = (limit: number | undefined): number =>
  Math.min(PEOPLE_LIMIT_MAX, Math.max(1, Math.trunc(limit ?? PEOPLE_LIMIT_DEFAULT)));

/**
 * People of a tenant: with `ids`, those of them who are members, in the order given (unknown ids
 * left out, each id once); otherwise the members whose name matches `query` (members without a
 * name never match), or all of them, sorted by name, at most `limit`.
 */
export async function listPeople(tenantId: string, q: PeopleQuery = {}): Promise<Person[]> {
  const people = await membersOf(tenantId);
  if (q.ids !== undefined) {
    const byId = new Map(people.map((p) => [p.id, p]));
    const out: Person[] = [];
    for (const id of new Set(q.ids.slice(0, PEOPLE_IDS_MAX))) {
      const found = byId.get(id);
      if (found) out.push({ id: found.id, name: found.name });
    }
    return out;
  }
  const limit = clampLimit(q.limit);
  const text = fold((q.query ?? '').slice(0, PEOPLE_QUERY_MAX).trim());
  const found =
    text === ''
      ? people
      : people.filter((p) => p.name !== '' && matchesWordStart(fold(p.name), text));
  return found.slice(0, limit).map((p) => ({ id: p.id, name: p.name }));
}

/** All members whose name satisfies `test`: for names that are equal in another way than `query`. */
export async function findPeople(
  tenantId: string,
  test: (name: string) => boolean,
): Promise<Person[]> {
  const people = await membersOf(tenantId);
  return people.filter((p) => p.name !== '' && test(p.name)).map(({ id, name }) => ({ id, name }));
}

/** Whether the user is a member of the tenant now (asked of the sign-in library, never cached). */
export function isMember(tenantId: string, userId: string): Promise<boolean> {
  return libraryIsMember(tenantId, userId);
}
