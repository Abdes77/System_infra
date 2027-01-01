// permissions.md §2.17: a field that one role opens on the records that another role of the same
// holder gives. The cases by name, then every mix of a few rules against what the policies really
// give, built as the request path builds them.
import { type Expr, evaluate } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import {
  type AccessPolicy,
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
) => openedBeyond(giver, { linked })(held, [...held, given], places);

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

  it('a rule with a link is had only without a condition: it leads where the other roles read', () => {
    const via = { allow: true, via: [{ field: LINK }] };
    const linked = role({ read: via, ...HIDDEN });
    expect(give([role({ read: via }), role({ read: IN_NORTH })], [linked], shows)).toHaveLength(1);
    expect(give([role({ read: all })], [linked], shows)).toEqual([]);
  });

  it('a rule over the reader counts as written, but not for a portal role', () => {
    const own = {
      allow: true,
      when: { v: 1, root: { op: 'eq', left: { field: AREA }, right: { var: 'user.id' } } },
    };
    const giver = [role({ read: own }), role({ read: IN_NORTH })];
    expect(give(giver, [role({ read: own, ...HIDDEN })], shows)).toEqual([]);
    expect(give(giver, [role({ read: own, ...HIDDEN })], shows, 'anywhere', true)).toHaveLength(1);
  });

  it('a field that no role shows is not written either, until one shows it', () => {
    const edits = role({ read: all, update: all, ...HIDDEN });
    const creates = role({ create: all });
    expect(give([edits, creates], [edits], creates)).toEqual([]);
    // Now it is read, and written by the rule of the role that was there.
    const giver = [role({ read: all })];
    expect(give(giver, [edits, creates], shows)).toEqual([
      { roleId: shows.id, typeId: T, fieldId: PAY },
    ]);
    expect(give([role({ read: all, update: all })], [edits, creates], shows)).toEqual([]);
  });

  it('a field that is hidden as the record store applies the policy is not seen, and not named', () => {
    const applied = (policy: AccessPolicy): AccessPolicy[] => [
      { ...policy, types: { [T]: { ...policy.types[T], hidden: [PAY] } as never } },
    ];
    const judged = openedBeyond([role({ read: all })], { applied });
    expect(judged([keeps], [keeps, shows], 'anywhere')).toEqual([{ roleId: shows.id, typeId: T }]);
  });

  it('a role that changes: judged beside the others, not for itself', () => {
    const giver = [role({ read: IN_NORTH })];
    const [was, now] = [
      { ...shows, rules: { [T]: { read: IN_NORTH, ...HIDDEN } } },
      { ...shows, rules: { [T]: { read: IN_NORTH } } },
    ] as unknown as [RoleDef, RoleDef];
    expect(openedBeyond(giver)([was], [now], 'anywhere')).toEqual([]);
    expect(openedBeyond(giver)([keeps, was], [keeps, now], 'anywhere')).toHaveLength(1);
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

  // By what the giver reads, each part with its own time; together they are every seventh mix.
  const IN_SOUTH = over({ value: SOUTH });
  it.each([
    ['nothing', undefined, 4_000, 60],
    ['all', all, 13_000, 600],
    ['the north', IN_NORTH, 6_900, 400],
    ['the south', IN_SOUTH, 6_900, 400],
  ])(
    'with two roles held, read and written, by a giver who reads %s: what passes opens nothing, what is refused opens something',
    (_, reads, passed, refused) => {
      const rules = [undefined, all, IN_NORTH, IN_SOUTH];
      const roles = rules.flatMap((read) =>
        [undefined, all, IN_NORTH].flatMap((update) =>
          [{}, HIDDEN, LOCKED].map((s) =>
            role({ ...(read && { read }), ...(update && { update }), ...s }),
          ),
        ),
      );
      const scope = { user: { id: HOLDER }, now: new Date('2027-01-01T00:00:00Z') };
      const type = { id: T, key: 'deal', fields: [{ id: AREA, key: 'area', type: 'text' }] };
      const known = new Map<string, string[]>();
      /**
       * `read north` and so on: where the holder of `of` sees the field, and where they write it; with
       * `written`, also where only its being unread keeps them from writing it.
       */
      const may = (of: RoleDef[], written = false): string[] => {
        const key = `${written} ${of.map((x) => x.id).join()}`;
        // Before the policy is built: that is what costs the time, and most sets of roles come again.
        const had = known.get(key);
        if (had) return had;
        const entry = buildAccessPolicy(of, { ...at(NORTH), id: HOLDER }).types[T];
        const areas = (action: 'read' | 'update', marks: readonly string[]) => {
          const rule = entry?.[action];
          if (!rule?.allow || marks.includes(PAY)) return [];
          return [NORTH, SOUTH, id(23)].filter(
            (area) =>
              rule.when === undefined ||
              evaluate(
                rule.when as Expr,
                { type, row: { values: { [AREA]: area } } } as never,
                scope,
              ),
          );
        };
        const [hidden, readonly] = [entry?.hidden ?? [], entry?.readonly ?? []];
        const out = [
          ...areas('read', hidden).map((a) => `read ${a}`),
          ...areas('update', [...(written ? [] : hidden), ...readonly]).map((a) => `update ${a}`),
        ];
        known.set(key, out);
        return out;
      };
      const tally = { passed: 0, refused: 0 };
      let n = 0;
      for (const giver of roles)
        for (const given of roles) {
          if (!covers([giver], given).ok) continue;
          if (giver.rules[T]?.read !== reads) {
            // Another part's: its mixes are counted here too, so that the sevenths are the same.
            n += roles.length ** 2;
            continue;
          }
          const mine = may([giver]);
          const judged = openedBeyond([giver]);
          for (const one of roles)
            for (const two of roles) {
              n += 1;
              // Every seventh mix: all of them take minutes.
              if (n % 7 !== 0 || one === given || two === given || one.id >= two.id) continue;
              // That a role which writes comes to work once another one reads is not judged (§2.17):
              // the records it writes by itself. Those of a role that keeps the field back are.
              const works = [one, two, given]
                .filter((x) => !x.rules[T]?.fields)
                .flatMap((x) => may([x], true).filter((y) => y.startsWith('update')));
              const opened = judged([one, two], [one, two, given], 'anywhere');
              const before = [...may([one, two]), ...(opened.length > 0 ? [] : works)];
              const more = may([one, two, given]).filter((x) => ![...before, ...mine].includes(x));
              // The words of the failure are made only for a mix that is wrong: there are thousands.
              if (opened.length === 0 ? more.length > 0 : more.length === 0) {
                const mix = JSON.stringify([giver, one, two, given].map((x) => x.rules[T]));
                if (opened.length === 0) expect(more, mix).toEqual([]);
                else expect(more, mix).not.toEqual([]);
              }
              tally[opened.length > 0 ? 'refused' : 'passed'] += 1;
            }
        }
      expect(tally.passed).toBeGreaterThan(passed);
      expect(tally.refused).toBeGreaterThan(refused);
    },
  );
});
