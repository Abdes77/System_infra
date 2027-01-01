// permissions.md §2.17: a field that one role opens on the records that another role of the same
// holder gives. The cases by name, then every mix of a few rules against what the policies really
// give, built as the request path builds them.
import { type Expr, evaluate } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import {
  buildAccessPolicy,
  covers,
  openedBeyond,
  type RoleDef,
  type RolePlaces,
  type TypeRule,
  type UserAttributes,
} from '../src/index.ts';

const id = (n: number) => `0190f472-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [T, AREA, PAY, LINK] = [id(1), id(2), id(3), id(4)] as const;
const [GIVER, HOLDER] = [id(11), id(12)];
const [NORTH, SOUTH] = [id(21), id(22)];
const all = { allow: true };
const over = (right: object) => ({
  allow: true,
  when: { v: 1, root: { op: 'in', left: { field: AREA }, right: [right] } },
});
const UNITS = over({ var: 'user.orgUnits' });
const IN_NORTH = over({ value: NORTH });
const HIDDEN = { fields: { [PAY]: 'hidden' } };
const LOCKED = { fields: { [PAY]: 'readonly' } };

let made = 0;
const role = (rule: object): RoleDef => {
  made += 1;
  return { id: id(100 + made), grants: {}, rules: { [T]: rule as TypeRule } };
};
const at = (unit: string): UserAttributes => ({
  orgUnits: [unit],
  orgUnitsBelow: [unit],
  groups: [],
  colleagues: [],
  primaryOrgUnit: unit,
});
const placesOf = (giver: string, holder: string): RolePlaces => ({
  mine: at(giver),
  theirs: at(holder),
  theirId: HOLDER,
});
/** The fields that giving `given` beside `held` opens beyond what `giver` has. */
const give = (
  giver: RoleDef[],
  held: RoleDef[],
  given: RoleDef,
  places: RolePlaces = 'anywhere',
  linked = false,
) => openedBeyond(giver, held, [...held, given], places, { linked });

describe('openedBeyond', () => {
  const shows = role({ read: IN_NORTH });
  const keeps = role({ read: all, ...HIDDEN });

  it('names the role and the field', () => {
    expect(give([role({ read: IN_NORTH })], [keeps], shows)).toEqual([
      { roleId: shows.id, typeId: T, fieldId: PAY },
    ]);
  });

  it('is not for who reads every record, or has the other rule as written', () => {
    expect(give([role({ read: all })], [keeps], shows)).toEqual([]);
    const narrow = role({ read: IN_NORTH, ...HIDDEN });
    expect(give([role({ read: IN_NORTH })], [narrow], role({ read: all }))).toEqual([]);
  });

  it('opens nothing where the holder sees the field already, reads nothing, or still does not', () => {
    const giver = [role({ read: IN_NORTH })];
    expect(give(giver, [keeps, role({ read: IN_NORTH })], shows)).toEqual([]);
    expect(give(giver, [role({ update: all, ...HIDDEN })], shows)).toEqual([]);
    expect(give(giver, [keeps], role({ read: IN_NORTH, ...HIDDEN }))).toEqual([]);
    expect(give(giver, [keeps], role({ create: all }))).toEqual([]);
    expect(give(giver, [], shows)).toEqual([]);
  });

  it('makes no difference which of the two roles comes first', () => {
    // Who gives the second one does not see the field: it is not named to them.
    const giver = [role({ read: all, ...HIDDEN })];
    expect(give(giver, [shows], keeps)).toEqual([{ roleId: keeps.id, typeId: T }]);
    expect(give([role({ read: all })], [shows], keeps)).toEqual([]);
    // All of its records were the holder's already.
    expect(give(giver, [shows, role({ read: all })], keeps)).toEqual([]);
  });

  it('judges a rule over the units by where the holder is', () => {
    const placed = role({ read: UNITS, ...HIDDEN });
    const giver = [role({ read: UNITS })];
    const other = role({ read: UNITS });
    expect(give(giver, [placed], other, placesOf(NORTH, NORTH))).toEqual([]);
    expect(give(giver, [placed], other, placesOf(NORTH, SOUTH))).toHaveLength(1);
    expect(give(giver, [placed], other)).toHaveLength(1);
    expect(give([role({ read: all })], [placed], other)).toEqual([]);
  });

  it('judges what is kept from being written by the writing rules', () => {
    const edits = role({ read: all, update: all, ...LOCKED });
    const opens = role({ update: IN_NORTH });
    expect(give([role({ read: all, update: IN_NORTH })], [edits], opens)).toHaveLength(1);
    expect(give([role({ read: all, update: all })], [edits], opens)).toEqual([]);
  });

  it('a link counts as written, but not for a portal role nor beside a rule over a place', () => {
    const linked = role({ read: { allow: true, via: [{ field: LINK }] }, ...HIDDEN });
    const giver = [role({ read: { allow: true, via: [{ field: LINK }] } }), role({ read: UNITS })];
    expect(give(giver, [linked], shows)).toEqual([]);
    expect(give(giver, [linked], shows, 'anywhere', true)).toHaveLength(1);
    expect(give(giver, [linked], role({ read: UNITS }))).toHaveLength(1);
  });

  it('a role that changes: judged beside the others, not for itself', () => {
    const giver = [role({ read: IN_NORTH })];
    const [was, now] = [
      { ...shows, rules: { [T]: { read: IN_NORTH, ...HIDDEN } } },
      { ...shows, rules: { [T]: { read: IN_NORTH } } },
    ] as unknown as [RoleDef, RoleDef];
    expect(openedBeyond(giver, [was], [now], 'anywhere')).toEqual([]);
    expect(openedBeyond(giver, [keeps, was], [keeps, now], 'anywhere')).toHaveLength(1);
  });

  it('whatever passes shows the holder no record with the field that the giver does not read', () => {
    const rules = [undefined, all, UNITS, IN_NORTH];
    const sides = [{}, HIDDEN];
    const roles = rules.flatMap((read) => sides.map((s) => role({ ...(read && { read }), ...s })));
    /** The areas of the records on which the holder of `of` sees the field. */
    const sees = (of: RoleDef[], userId: string, unit: string): string[] => {
      const entry = buildAccessPolicy(of, { ...at(unit), id: userId }).types[T];
      if (!entry?.read.allow || entry.hidden.includes(PAY)) return [];
      const scope = { user: { id: userId }, now: new Date('2027-01-01T00:00:00Z') };
      const type = { id: T, key: 'deal', fields: [{ id: AREA, key: 'area', type: 'text' }] };
      const { when } = entry.read;
      return [NORTH, SOUTH].filter((area) => {
        const record = { type, row: { values: { [AREA]: area } } };
        return when === undefined || evaluate(when as Expr, record as never, scope) === true;
      });
    };
    const tally = { passed: 0, refused: 0 };
    for (const giver of roles)
      for (const held of roles)
        for (const given of roles)
          for (const [mine, theirs] of [
            [NORTH, SOUTH],
            [SOUTH, NORTH],
            [NORTH, NORTH],
          ] as const) {
            if (held === given || !covers([giver], given).ok) continue;
            // What the role itself gives by its holder's place is §2.15's to judge.
            if (given.rules[T]?.read === UNITS && giver.rules[T]?.read !== all) continue;
            const opened = give([giver], [held], given, placesOf(mine, theirs));
            tally[opened.length > 0 ? 'refused' : 'passed'] += 1;
            if (opened.length > 0) continue;
            const before = sees([held], HOLDER, theirs);
            const more = sees([held, given], HOLDER, theirs).filter((a) => !before.includes(a));
            expect(sees([giver], GIVER, mine)).toEqual(expect.arrayContaining(more));
          }
    expect(tally.passed).toBeGreaterThan(300);
    expect(tally.refused).toBeGreaterThan(10);
  });
});
