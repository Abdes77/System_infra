// `access.viewers`: "who can see this record?" (TUI02S10). The members of the workspace in the order
// of their names, a page at a time, each judged by the engine of `access.explain` (`readersOf` of
// `access-explain.ts`). This file only pages: it reads no role, no rule and no record.
import { createHash } from 'node:crypto';
import type { Reader } from './access-explain.ts';
import {
  type ClientAuth,
  findMember,
  listTenantMembers,
  MemberError,
  type MemberRow,
} from './auth/index.ts';

/**
 * How many members are judged at once. Each asks for one place of the tenant's database work at a
 * time, and a tenant has four (`db.concurrent`): one call leaves half of them to everybody else.
 */
export const JUDGED_AT_ONCE = 2;

/** The record asked about, in its workspace: a cursor counts for it alone. */
export interface ViewersAbout {
  tenantId: string;
  typeId: string;
  recordId: string;
}

/** A place in the order: the member's name in lower case, then their id. */
export interface ViewerPlace {
  name: string;
  id: string;
}

export interface Viewer extends Reader {
  userId: string;
  name: string;
  email: string;
}

const placeOf = (m: Pick<MemberRow, 'userId' | 'name'>): ViewerPlace => ({
  name: m.name.toLowerCase(),
  id: m.userId,
});

/** By name, then id, both by code units: the same order in every language and on every server. */
function compare(a: ViewerPlace, b: ViewerPlace): number {
  if (a.name !== b.name) return a.name < b.name ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

const fingerprint = (about: ViewersAbout): string =>
  createHash('sha256')
    .update(JSON.stringify([about.tenantId, about.typeId, about.recordId]))
    .digest('base64url')
    .slice(0, 22);

/** The cursor of the page after `place`. */
export function viewersCursor(place: ViewerPlace, about: ViewersAbout): string {
  const data = { v: 1, q: fingerprint(about), n: place.name, id: place.id };
  return Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
}

/** The place a cursor holds; null when it cannot be read or was given for another record. */
export function cursorPlace(cursor: string, about: ViewersAbout): ViewerPlace | null {
  if (!/^[A-Za-z0-9_-]+$/.test(cursor)) return null;
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
  const c = data as Record<string, unknown>;
  if (Object.keys(c).sort().join() !== 'id,n,q,v') return null;
  if (c.v !== 1 || c.q !== fingerprint(about)) return null;
  if (typeof c.n !== 'string' || typeof c.id !== 'string' || c.id === '') return null;
  return { name: c.n, id: c.id };
}

/**
 * The members of the workspace now, for a caller whom the sign-in library still knows as one of them
 * (else `MemberError`, as `members.list` refuses). Read by the member id and not by a count of rows
 * (`listMembers`): somebody who leaves meanwhile moves nobody else out of the list.
 */
export async function membersNow(
  headers: Headers,
  tenantId: string,
  callerId: string,
  auth?: ClientAuth,
): Promise<MemberRow[]> {
  const caller = await findMember(headers, tenantId, callerId, auth);
  if (caller === null) throw new MemberError('forbidden', 'not_a_member', 'userId');
  return listTenantMembers(tenantId, auth);
}

export interface ViewersPageInput {
  about: ViewersAbout;
  /** The place the page before ended at. */
  after?: ViewerPlace | undefined;
  limit: number;
  /** The members now, as the caller may see them; asked again once the page is judged. */
  list: () => Promise<readonly MemberRow[]>;
  /** What the engine says of one member; null when the record's type is gone. */
  judge: (userId: string) => Promise<Reader | null>;
}

/**
 * One page, or null when the record's type is no longer published. Whoever left while the page was
 * judged is not on it: the page is then shorter, and the next one begins where it would have.
 */
export async function viewersPage(
  input: ViewersPageInput,
): Promise<{ members: Viewer[]; nextCursor: string | null } | null> {
  const { about, after, limit, list, judge } = input;
  const following = [...(await list())]
    .map((member) => ({ member, place: placeOf(member) }))
    .filter(({ place }) => after === undefined || compare(place, after) > 0)
    .sort((a, b) => compare(a.place, b.place));
  const page = following.slice(0, limit);
  const last = page.at(-1);

  const verdicts: (Reader | null)[] = [];
  let next = 0;
  const work = async () => {
    try {
      while (next < page.length) {
        const i = next++;
        verdicts[i] = await judge(page[i]?.member.userId as string);
      }
    } catch (error) {
      next = page.length; // the answer is refused: nobody else is judged for it
      throw error;
    }
  };
  await Promise.all(Array.from({ length: JUDGED_AT_ONCE }, work));

  const still = new Set((await list()).map((m) => m.memberId));
  const members: Viewer[] = [];
  for (const [i, { member }] of page.entries()) {
    const verdict = verdicts[i];
    if (!verdict) return null;
    if (!still.has(member.memberId)) continue;
    const { userId, name, email } = member;
    members.push({ userId, name, email, visible: verdict.visible, roleIds: verdict.roleIds });
  }
  const isMore = last !== undefined && following.length > page.length;
  return { members, nextCursor: isMore ? viewersCursor(last.place, about) : null };
}
