// The list of attack cases itself: complete, well formed, each case found by its id. Whether each
// case is run by a test is asked by `tadm-checks.mjs attacks`.
import { describe, expect, it } from 'vitest';
import { managedCase, managedCaseGroups } from './cases.ts';

const cases = managedCaseGroups.flatMap((g) => g.cases);
/** Went to track TADM2, whose spec has it word for word; its number is not given again. */
const MOVED = ['M8-6'];

describe('the attack cases of managed advertising', () => {
  it('has the eight points of Q41.1284 in their order, none of them empty', () => {
    expect(managedCaseGroups.map((g) => g.group)).toEqual([
      'foreign-ids',
      'hand-accounts',
      'pages',
      'swapped-ids',
      'lying-platform',
      'greedy-tenant',
      'leaks',
      'people',
    ]);
    for (const g of managedCaseGroups) expect(g.cases.length, g.group).toBeGreaterThan(0);
    expect(cases.length).toBeGreaterThanOrEqual(45);
  });

  it('numbers the cases of a point M<point>-1, M<point>-2, …, so that no id stands twice', () => {
    for (const [at, g] of managedCaseGroups.entries()) {
      const numbers = Array.from({ length: g.cases.length + MOVED.length }, (_, n) => n + 1);
      const ids = numbers.map((n) => `M${at + 1}-${n}`).filter((id) => !MOVED.includes(id));
      expect(g.cases.map((c) => c.id)).toEqual(ids.slice(0, g.cases.length));
    }
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
  });

  it.each(cases.map((c) => [c.id, c] as const))('%s has every member filled', (_id, c) => {
    expect(Object.keys(c).sort()).toEqual(['attempt', 'expect', 'given', 'id', 'step', 'title']);
    expect(c.title.trim()).not.toBe('');
    expect(c.step).toMatch(/^TADMS\d\d[a-z]?$/);
    for (const part of [c.given, c.attempt, c.expect]) {
      expect(part.length).toBeGreaterThan(0);
      for (const line of part) expect(line.trim()).not.toBe('');
    }
  });

  it('gives every title once', () => {
    expect(new Set(cases.map((c) => c.title)).size).toBe(cases.length);
  });

  it('finds a case by its id and throws for one it does not have', () => {
    for (const c of cases) expect(managedCase(c.id)).toBe(c);
    for (const id of [...MOVED, 'M0-1', 'M9-1', 'M1-999', 'm1-1', ' M1-1', '', 'constructor']) {
      expect(() => managedCase(id)).toThrow(`no attack case ${id}`);
    }
  });
});
