// The people lookup (step T07AS03): which names a query matches, `ids` in the order given, the
// limit, the 30-second cache per tenant, and that nothing but `id` and `name` comes back.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MemberRow } from '../../src/auth/index.ts';
import { clearPeopleCache, isMember, listPeople } from '../../src/notifications/people.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

const members = vi.hoisted(() => ({
  list: vi.fn<(tenantId: string) => Promise<MemberRow[]>>(),
  isMember: vi.fn<(tenantId: string, userId: string) => Promise<boolean>>(),
}));
vi.mock('../../src/auth/index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/auth/index.ts')>()),
  listTenantMembers: members.list,
  isMember: members.isMember,
}));

const row = (userId: string, name: string): MemberRow => ({
  memberId: `m-${userId}`,
  userId,
  name,
  email: `${userId}@example.test`,
  joinedAt: new Date('2026-01-01T00:00:00Z'),
});

const TENANT = 't-a';
const OTHER = 't-b';
const rows: Record<string, MemberRow[]> = {
  [TENANT]: [
    row('u1', 'Ann Lee'),
    row('u2', 'Mary Annabel'),
    row('u3', 'Joanne Smith'),
    row('u4', ''),
    row('u5', 'José Ortega'),
    row('u6', 'bob ANNEX'),
    row('u7', 'Jean-Anne Roy'),
  ],
  [OTHER]: [row('x1', 'Ann Other')],
};

beforeEach(() => {
  clearPeopleCache();
  members.list.mockReset();
  members.list.mockImplementation(async (tenantId) => rows[tenantId] ?? []);
  members.isMember.mockReset();
});
afterEach(() => {
  vi.useRealTimers();
});

const ids = (people: { id: string }[]) => people.map((p) => p.id);

describe('listPeople: query', () => {
  it('matches the start of any word of the name, in any case', async () => {
    expect(ids(await listPeople(TENANT, { query: 'ann' }))).toEqual(['u1', 'u6', 'u7', 'u2']);
    expect(ids(await listPeople(TENANT, { query: 'ANN' }))).toEqual(['u1', 'u6', 'u7', 'u2']);
  });

  it('does not match inside a word ("ann" does not find "Joanne")', async () => {
    const found = ids(await listPeople(TENANT, { query: 'ann' }));
    expect(found).not.toContain('u3');
    expect(ids(await listPeople(TENANT, { query: 'oanne' }))).toEqual([]);
  });

  it('matches across words and without accents', async () => {
    expect(ids(await listPeople(TENANT, { query: 'ann l' }))).toEqual(['u1']);
    expect(ids(await listPeople(TENANT, { query: 'jose' }))).toEqual(['u5']);
    expect(ids(await listPeople(TENANT, { query: '  lee ' }))).toEqual(['u1']);
  });

  it('never matches a member without a name, and never an email', async () => {
    expect(ids(await listPeople(TENANT, { query: 'u4' }))).toEqual([]);
    expect(ids(await listPeople(TENANT, { query: 'example' }))).toEqual([]);
  });

  it('matches names in letters outside the basic plane and keeps vowel signs apart', async () => {
    members.list.mockImplementation(async () => [
      row('j1', '𠮷田 太郎'),
      row('j2', '田中 𠮷'),
      row('h1', 'कमल शर्मा'),
      row('h2', 'किरण मीना'),
      row('a1', 'مُحَمَّد علي'),
    ]);
    clearPeopleCache();
    // A letter written as a surrogate pair starts a word like any other letter.
    expect(ids(await listPeople(TENANT, { query: '𠮷' })).sort()).toEqual(['j1', 'j2']);
    expect(ids(await listPeople(TENANT, { query: '太' }))).toEqual(['j1']);
    expect(ids(await listPeople(TENANT, { query: '郎' }))).toEqual([]);
    // A vowel sign is part of the name: "कि" is not "क", and "ना" does not start a word of "मीना".
    expect(ids(await listPeople(TENANT, { query: 'कि' }))).toEqual(['h2']);
    expect(ids(await listPeople(TENANT, { query: 'क' }))).toEqual(['h1', 'h2']);
    expect(ids(await listPeople(TENANT, { query: 'ना' }))).toEqual([]);
    expect(ids(await listPeople(TENANT, { query: 'मी' }))).toEqual(['h2']);
    // Arabic vowel points are optional in writing and are still ignored, as accents are.
    expect(ids(await listPeople(TENANT, { query: 'محمد' }))).toEqual(['a1']);
  });

  it('cuts the query at 80 characters', async () => {
    expect(ids(await listPeople(TENANT, { query: `ann${'x'.repeat(100)}` }))).toEqual([]);
  });
});

describe('listPeople: the plain list and the limit', () => {
  it('lists every member by name, members without a name last, at most 10 by default', async () => {
    const all = await listPeople(TENANT, {});
    expect(all.map((p) => p.name)).toEqual([
      'Ann Lee',
      'bob ANNEX',
      'Jean-Anne Roy',
      'Joanne Smith',
      'José Ortega',
      'Mary Annabel',
      '',
    ]);
    expect(all.find((p) => p.id === 'u4')).toEqual({ id: 'u4', name: '' });

    const many = Array.from({ length: 30 }, (_, i) => row(`p${i}`, `Person ${i}`));
    members.list.mockImplementation(async () => many);
    clearPeopleCache();
    expect(await listPeople(TENANT, {})).toHaveLength(10);
    expect(await listPeople(TENANT, { limit: 20 })).toHaveLength(20);
    expect(await listPeople(TENANT, { limit: 99 })).toHaveLength(20);
    expect(await listPeople(TENANT, { limit: 0 })).toHaveLength(1);
    expect(await listPeople(TENANT, { query: 'person', limit: 3 })).toHaveLength(3);
  });

  it('answers id and name only', async () => {
    for (const p of await listPeople(TENANT, {})) {
      expect(Object.keys(p).sort()).toEqual(['id', 'name']);
    }
    expect(JSON.stringify(await listPeople(TENANT, { ids: ['u1', 'u4'] }))).not.toContain('@');
  });
});

describe('listPeople: ids', () => {
  it('returns the members among the ids, in the order given, unknown ids left out', async () => {
    const found = await listPeople(TENANT, { ids: ['u5', 'nobody', 'u1', 'x1', 'u5', 'u4'] });
    expect(found).toEqual([
      { id: 'u5', name: 'José Ortega' },
      { id: 'u1', name: 'Ann Lee' },
      { id: 'u4', name: '' },
    ]);
  });

  it('is not cut by the limit and reads only the tenant asked for', async () => {
    const found = await listPeople(TENANT, {
      ids: ['u1', 'u2', 'u3', 'u5', 'u6', 'u7'],
      limit: 1,
    });
    expect(found).toHaveLength(6);
    expect(await listPeople(OTHER, { ids: ['u1', 'u2'] })).toEqual([]);
    expect(await listPeople(TENANT, { ids: ['x1'] })).toEqual([]);
  });
});

describe('listPeople: cache', () => {
  it('reads the member list once per tenant for 30 seconds', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await listPeople(TENANT, {});
    await listPeople(TENANT, { query: 'ann' });
    await listPeople(TENANT, { ids: ['u1'] });
    expect(members.list).toHaveBeenCalledTimes(1);
    await listPeople(OTHER, {});
    expect(members.list).toHaveBeenCalledTimes(2);

    rows[TENANT]?.push(row('u8', 'Annie New'));
    vi.advanceTimersByTime(29_000);
    expect(ids(await listPeople(TENANT, { query: 'annie' }))).toEqual([]);
    vi.advanceTimersByTime(1_000);
    expect(ids(await listPeople(TENANT, { query: 'annie' }))).toEqual(['u8']);
    expect(members.list).toHaveBeenCalledTimes(3);
    rows[TENANT]?.pop();
  });

  it('reads concurrent calls once and keeps no failed read', async () => {
    await Promise.all([listPeople(TENANT, {}), listPeople(TENANT, {})]);
    expect(members.list).toHaveBeenCalledTimes(1);

    clearPeopleCache();
    members.list.mockRejectedValueOnce(new Error('library down'));
    await expect(listPeople(TENANT, {})).rejects.toThrow('library down');
    expect(ids(await listPeople(TENANT, { query: 'lee' }))).toEqual(['u1']);
  });

  it('clearPeopleCache reads the members again', async () => {
    await listPeople(TENANT, {});
    clearPeopleCache();
    await listPeople(TENANT, {});
    expect(members.list).toHaveBeenCalledTimes(2);
  });
});

describe('isMember', () => {
  it('asks the sign-in library every time, never the people cache', async () => {
    members.isMember.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await isMember(TENANT, 'u1')).toBe(true);
    expect(await isMember(TENANT, 'u1')).toBe(false);
    expect(members.isMember).toHaveBeenCalledWith(TENANT, 'u1');
    expect(members.list).not.toHaveBeenCalled();
  });
});
