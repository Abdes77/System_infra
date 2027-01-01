// permissions.md §2.15: a write that changes a role somebody else has, judged by what it gives its
// holders and what it takes from them, wherever in the organisation they are.
import { describe, expect, it } from 'vitest';
import { coversPlacedChange, type RoleDef, type RoleGrants, type TypeRule } from '../src/index.ts';

const id = (n: number) => `0190f471-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [T, FIELD, LINK] = [id(1), id(2), id(3)];
const all = { allow: true };
const over = (right: object) => ({
  allow: true,
  when: { v: 1, root: { op: 'in', left: { field: FIELD }, right: [right] } },
});
const UNITS = over({ var: 'user.orgUnits' });
const NORTH = over({ value: 'north' });
const VIA = { allow: true, via: LINK };

const role = (rule: object, grants: RoleGrants = {}): RoleDef => ({
  id: id(9),
  grants,
  rules: { [T]: rule as TypeRule },
});
const FULL = role({ read: all, update: all });
const PLACED = role({ read: UNITS, update: UNITS });

/** Whether the actor may write the change, from `a` to `b` and back. */
const both = (actor: RoleDef, a: object | undefined, b: object | undefined, links = false) => {
  const [x, y] = [a, b].map((rule) => (rule === undefined ? undefined : role(rule)));
  return [coversPlacedChange([actor], x, y, links), coversPlacedChange([actor], y, x, links)];
};
const YES = [true, true];
const NO = [false, false];

describe('coversPlacedChange', () => {
  it.each<[string, object | undefined, object | undefined]>([
    ['a rule over the units', { read: all }, { read: all, update: UNITS }],
    ['another rule in its place', { read: UNITS }, { read: NORTH }],
    ['the whole role', undefined, { read: UNITS }],
    ['its read, which the update stands on', { update: UNITS }, { read: NORTH, update: UNITS }],
  ])('asks for everything of whom it changes: %s', (_name, a, b) => {
    expect(both(PLACED, a, b)).toEqual(NO);
    expect(both(FULL, a, b)).toEqual(YES);
  });

  it('leaves what the write does not change, and what depends on no place', () => {
    expect(both(PLACED, { read: UNITS }, { read: UNITS })).toEqual(YES);
    expect(both(PLACED, { read: UNITS }, { read: UNITS, update: NORTH })).toEqual(YES);
    // Nothing is read before a record is made.
    expect(both(PLACED, { create: UNITS }, { create: UNITS, read: NORTH })).toEqual(YES);
    expect(both(PLACED, { update: { allow: false } }, {})).toEqual(YES);
  });

  it('a link counts where some role depends on a place', () => {
    expect(both(PLACED, {}, { read: VIA })).toEqual(YES);
    expect(both(PLACED, {}, { read: VIA }, true)).toEqual(NO);
    expect(both(FULL, {}, { read: VIA }, true)).toEqual(YES);
  });

  it('a field that the role kept back and now opens counts', () => {
    const kept = (how: string) => ({ read: UNITS, fields: { [FIELD]: how } });
    expect(both(PLACED, kept('hidden'), { read: UNITS })).toEqual([false, true]);
    expect(both(PLACED, kept('hidden'), kept('readonly'))).toEqual([false, true]);
    expect(both(FULL, kept('hidden'), { read: UNITS })).toEqual(YES);
  });
});
