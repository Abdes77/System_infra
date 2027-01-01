// `access.viewers` (TUI02S10) without a database: the order and the pages of the members, the cursor,
// who joins or leaves meanwhile, how many are judged at once; and `condition` of `access.explain`,
// which says whether the comparisons shown are all that limits an action.
import { newId } from '@erp/db/id';
import { parseRoleCondition } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import { conditionKind, type Reader } from '../../src/access-explain.ts';
import {
  cursorPlace,
  JUDGED_AT_ONCE,
  type ViewerPlace,
  viewersCursor,
  viewersPage,
} from '../../src/access-viewers.ts';
import type { MemberRow } from '../../src/auth/index.ts';

const about = { tenantId: newId(), typeId: newId(), recordId: newId() };
const person = (name: string, userId = newId()): MemberRow => ({
  memberId: newId(),
  userId,
  name,
  email: `${userId}@example.test`,
  joinedAt: new Date(0),
});
const yes: Reader = { visible: true, roleIds: ['r'] };
const judge = async () => yes;
const isDefined = <T>(x: T | null): T => {
  if (x === null) throw new Error('nothing there');
  return x;
};
const pageOf = async (
  people: readonly MemberRow[],
  limit: number,
  cursor?: string | null,
  ask: (userId: string) => Promise<Reader | null> = judge,
) =>
  isDefined(
    await viewersPage({
      about,
      after: cursor ? isDefined(cursorPlace(cursor, about)) : undefined,
      limit,
      list: async () => people,
      judge: ask,
    }),
  );
const names = (page: { members: { name: string }[] }) => page.members.map((m) => m.name);

describe('the pages of access.viewers', () => {
  it('go by name in lower case by code units, then by id, whatever order the list has', async () => {
    const [low, high] = [newId(), newId()].sort() as [string, string];
    const people = ['b', 'Zoe', 'Émile', 'A', ''].map((n) => person(n));
    people.push(person('Same', high), person('same', low));
    const page = await pageOf(people, 20);
    expect(names(page)).toEqual(['', 'A', 'b', 'same', 'Same', 'Zoe', 'Émile']);
    expect(page.nextCursor).toBeNull();
    expect(await pageOf([...people].reverse(), 20)).toEqual(page);
    expect(page.members[1]).toEqual({
      userId: people[3]?.userId,
      name: 'A',
      email: people[3]?.email,
      visible: true,
      roleIds: ['r'],
    });
  });

  it('hold everybody once, with people of one name on both sides of an edge', async () => {
    const people = Array.from({ length: 23 }, (_, i) => person(i % 3 === 0 ? 'Kim' : `P${i % 5}`));
    for (const limit of [1, 2, 7, 22, 23]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page = await pageOf(people, limit, cursor);
        expect(page.members.length).toBeLessThanOrEqual(limit);
        seen.push(...page.members.map((m) => m.userId));
        cursor = page.nextCursor;
        pages += 1;
      } while (cursor !== null);
      expect(pages).toBe(Math.ceil(23 / limit));
      expect(seen).toHaveLength(23);
      expect(new Set(seen)).toEqual(new Set(people.map((p) => p.userId)));
    }
  });

  it('neither repeat nor leave out others when somebody joins or leaves in between', async () => {
    const people = ['a', 'c', 'e', 'g'].map((n) => person(n));
    const first = await pageOf(people, 2);
    expect(names(first)).toEqual(['a', 'c']);
    // `c`, the place of the cursor, is gone; somebody came before it and somebody after.
    const now = [person('b'), person('d'), ...people.filter((p) => p.name !== 'c')];
    const second = await pageOf(now, 2, first.nextCursor);
    expect(names(second)).toEqual(['d', 'e']);
    expect(names(await pageOf(now, 2, second.nextCursor))).toEqual(['g']);
    // Everybody after the place left: an empty last page.
    expect(await pageOf([person('a')], 2, first.nextCursor)).toEqual({
      members: [],
      nextCursor: null,
    });
  });

  it('do not hold somebody who left while they were judged, and go on from the same place', async () => {
    const people = ['a', 'b', 'c'].map((n) => person(n));
    const now = [...people];
    const input = { about, limit: 2, list: async () => [...now] };
    const page = await viewersPage({
      ...input,
      judge: async (userId) => {
        const at = now.findIndex((p) => p.userId === userId && p.name === 'b');
        if (at >= 0) now.splice(at, 1);
        return yes;
      },
    });
    expect(names(isDefined(page))).toEqual(['a']);
    expect(names(await pageOf(now, 2, page?.nextCursor))).toEqual(['c']);
    // Back under another membership they are somebody new: what was judged was the old one.
    const again = await viewersPage({
      ...input,
      limit: 1,
      judge: async () => {
        now.splice(0, 1, person('a', people[0]?.userId));
        return yes;
      },
    });
    expect(again?.members).toEqual([]);
  });

  it('judge the members of the page alone, at most two at once', async () => {
    const people = Array.from({ length: 9 }, (_, i) => person(`p${i}`));
    let running = 0;
    let most = 0;
    const asked: string[] = [];
    const page = await pageOf(people, 5, null, async (userId) => {
      asked.push(userId);
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1;
      return { visible: null, roleIds: [userId] };
    });
    expect(most).toBe(JUDGED_AT_ONCE);
    expect(JUDGED_AT_ONCE).toBeLessThanOrEqual(4);
    expect(asked.sort()).toEqual(page.members.map((m) => m.userId).sort());
    expect(page.members.map((m) => m.roleIds)).toEqual(page.members.map((m) => [m.userId]));
  });

  it('are refused as a whole when one member cannot be judged, and judge nobody after it', async () => {
    const people = Array.from({ length: 9 }, (_, i) => person(`p${i}`));
    let asked = 0;
    const failing = pageOf(people, 9, null, async () => {
      asked += 1;
      throw new Error('busy');
    });
    await expect(failing).rejects.toThrow('busy');
    expect(asked).toBeLessThanOrEqual(JUDGED_AT_ONCE);
    const gone = await viewersPage({
      about,
      limit: 9,
      list: async () => people,
      judge: async () => null,
    });
    expect(gone).toBeNull();
  });
});

describe('the cursor of access.viewers', () => {
  const place: ViewerPlace = { name: 'æ "quoted" 名', id: newId() };
  const made = viewersCursor(place, about);
  const raw = (data: unknown) => Buffer.from(JSON.stringify(data), 'utf8').toString('base64url');
  const parts = JSON.parse(Buffer.from(made, 'base64url').toString('utf8'));

  it('gives its place back for the record it was made for, and for no other', () => {
    expect(cursorPlace(made, about)).toEqual(place);
    for (const other of [
      { ...about, tenantId: newId() },
      { ...about, typeId: newId() },
      { ...about, recordId: newId() },
    ]) {
      expect(cursorPlace(made, other)).toBeNull();
    }
  });

  it('is refused when it cannot be read', () => {
    for (const bad of [
      '',
      ' ',
      'not a cursor!',
      'AAAA',
      `${made}=`,
      made.slice(0, -4),
      raw(null),
      raw([]),
      raw('x'),
      raw({ ...parts, v: 2 }),
      raw({ ...parts, extra: 1 }),
      raw({ ...parts, n: 1 }),
      raw({ ...parts, id: '' }),
      raw({ ...parts, id: null }),
      raw({ v: 1, q: parts.q, n: 'x' }),
    ]) {
      expect(cursorPlace(bad, about), JSON.stringify(bad)).toBeNull();
    }
    expect(cursorPlace(raw(parts), about)).toEqual(place);
  });
});

describe('condition of access.explain', () => {
  const FIELD = newId();
  const eq = { op: 'eq', left: { field: FIELD }, right: { value: 'x' } };
  const branch = { field: FIELD, holds: null };
  const kind = (rule: Record<string, unknown>, branches: (typeof branch)[] = []) =>
    conditionKind({ allow: true, ...rule } as never, branches);
  const when = (root: unknown) => ({ when: { v: 1, root } });
  const via = { via: [{ field: FIELD }] };

  it('is none without a condition and a link, and for a rule that allows nothing', () => {
    expect(kind({})).toBe('none');
    expect(conditionKind(undefined, [])).toBe('none');
    expect(conditionKind({ allow: false, ...when(eq) } as never, [])).toBe('none');
  });

  it('is lines when the comparisons and links are all of it', () => {
    expect(kind(when(eq))).toBe('lines');
    expect(kind(when({ op: 'not', arg: { op: 'and', args: [eq, eq] } }))).toBe('lines');
    expect(kind(via, [branch])).toBe('lines');
    expect(kind({ ...via, ...when(eq) }, [branch])).toBe('lines');
  });

  it('is other for a rule that never or always holds, or that nobody can read', () => {
    // An empty group is a condition the configuration takes.
    expect(() => parseRoleCondition({ v: 1, root: { op: 'or', args: [] } })).not.toThrow();
    for (const root of [
      { op: 'or', args: [] },
      { op: 'and', args: [] },
      { op: 'not', arg: { op: 'and', args: [] } },
      { op: 'and', args: [{ op: 'or', args: [] }] },
      // A comparison is shown, and it does not decide.
      { op: 'and', args: [eq, { op: 'or', args: [] }] },
      { op: 'or', args: [eq, { op: 'not', arg: { op: 'or', args: [] } }] },
      { op: 'nothing known' },
      null,
    ]) {
      expect(kind(when(root)), JSON.stringify(root)).toBe('other');
    }
    expect(kind({ when: 'text' })).toBe('other');
    expect(kind({ when: null })).toBe('other');
    // Beside a link the condition must hold too: with an empty `or` the rule never does, and the
    // link shown would say a yes that is none.
    expect(kind({ ...via, ...when({ op: 'or', args: [] }) }, [branch])).toBe('other');
    expect(kind({ ...via, ...when({ op: 'and', args: [] }) }, [branch])).toBe('other');
    // Links the engine refused are in no line.
    expect(kind(via)).toBe('other');
    expect(kind({ via: [] })).toBe('other');
  });
});
