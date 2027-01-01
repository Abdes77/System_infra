// K2 of the move of a member (permissions.md §2.15): who may put somebody into a unit or a group. Every
// kind of rule the member may hold, for every action, against every kind of the mover's, for every
// change of a place in the organisation, on a policy built as the request path builds it: when
// `coversMovedMember` lets the move pass, no record that the member comes to reach or loses is one the
// mover does not reach. Then the cases by name, with what is refused.
import { type Expr, evaluate } from '@erp/records/expr';
import type { AccessRule } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  buildAccessPolicy,
  coversMovedMember,
  coversPlacedRole,
  type OrgChange,
  type RoleDef,
  type RoleGrants,
  type TypeRule,
  type UserAttributes,
} from '../../src/index.ts';

const id = (n: number) => `0190f470-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [T, U, F, G, LINK] = [id(1), id(2), id(3), id(4), id(5)] as const;
const [FRIEND, MOVER, OTHER] = [id(11), id(12), id(13)] as const;
const [NORTH, SOUTH, BELOW, TEAM, CLUB] = [id(21), id(22), id(23), id(31), id(32)] as const;

const ALLOW: AccessRule = { allow: true };
const over = (root: object): AccessRule => ({ allow: true, when: { v: 1, root } as Expr });
const left = { field: 'ownerId' };
const inVar = (name: string) => ({ op: 'in', left, right: [{ var: name }] });
const RULES: Record<string, AccessRule | undefined> = {
  nothing: undefined,
  everything: ALLOW,
  'own records': over({ op: 'eq', left, right: { var: 'user.id' } }),
  'of the units': over(inVar('user.orgUnits')),
  'of the units below': over(inVar('user.orgUnitsBelow')),
  'of the primary unit': over({ op: 'eq', left, right: { var: 'user.primaryOrgUnit' } }),
  'of the groups': over(inVar('user.groups')),
  'of colleagues': over(inVar('user.colleagues')),
  'not of the groups': over({ op: 'not', arg: inVar('user.groups') }),
};

const nowhere: UserAttributes = {
  orgUnits: [],
  orgUnitsBelow: [],
  groups: [],
  colleagues: [FRIEND],
  primaryOrgUnit: null,
};
/** Each change, with a place before and after that differ by it and nothing else. */
const CHANGES: Record<OrgChange, [UserAttributes, UserAttributes]> = {
  units: [
    nowhere,
    { ...nowhere, orgUnits: [NORTH], orgUnitsBelow: [NORTH, BELOW], colleagues: [FRIEND, OTHER] },
  ],
  below: [
    { ...nowhere, orgUnits: [NORTH], orgUnitsBelow: [NORTH] },
    { ...nowhere, orgUnits: [NORTH], orgUnitsBelow: [NORTH, BELOW], colleagues: [FRIEND, OTHER] },
  ],
  primary: [
    { ...nowhere, primaryOrgUnit: SOUTH },
    { ...nowhere, primaryOrgUnit: NORTH },
  ],
  groups: [
    { ...nowhere, groups: [CLUB] },
    { ...nowhere, groups: [TEAM], colleagues: [FRIEND, OTHER] },
  ],
  colleagues: [nowhere, { ...nowhere, colleagues: [FRIEND, OTHER] }],
};

const role = (n: number, rules: Record<string, TypeRule>, grants: RoleGrants = {}): RoleDef => ({
  id: id(100 + n),
  grants,
  rules,
});
/** The owners a record may have: people, units and groups stand in for each other. */
const OWNERS = [FRIEND, MOVER, OTHER, NORTH, SOUTH, BELOW, TEAM, CLUB];
type Place = UserAttributes;
/** The owners whose records the holder of `roles` reaches by `action`: read first, then the action. */
function reached(roles: RoleDef[], userId: string, place: Place, action: string): Set<string> {
  const entry = buildAccessPolicy(roles, { ...place, id: userId }).types[T];
  const scope = { user: { id: userId }, now: new Date('2026-12-31T00:00:00Z') };
  const type = { id: T, key: 'task', fields: [] };
  const admits = (rule: AccessRule | undefined, ownerId: string): boolean =>
    rule?.allow === true &&
    (rule.when === undefined ||
      evaluate(rule.when, { type, row: { ownerId, values: {} } } as never, scope));
  return new Set(
    OWNERS.filter((o) => admits(entry?.read, o) && admits(entry?.[action as 'update'], o)),
  );
}
const NAMES = Object.keys(RULES);
/** One role that reads and updates, or one for each. */
const holding = (read: string, update: string, split: boolean): RoleDef[] => {
  const rule = (action: string, name: string): TypeRule =>
    RULES[name] === undefined ? {} : { [action]: RULES[name] };
  return split
    ? [role(1, { [T]: rule('read', read) }), role(2, { [T]: rule('update', update) })]
    : [role(1, { [T]: { ...rule('read', read), ...rule('update', update) } })];
};
const PAIRS = NAMES.flatMap((read) => NAMES.map((update) => [read, update] as const));

describe('a move that passes opens and closes only what the mover reaches', () => {
  it.each(PAIRS)('the member reads: %s, updates: %s', (read, update) => {
    const wrong: string[] = [];
    let passed = 0;
    for (const split of [false, true]) {
      const theirs = holding(read, update, split);
      for (const [mineRead, mineUpdate] of PAIRS) {
        const own = holding(mineRead, mineUpdate, false);
        for (const [change, [before, after]] of Object.entries(CHANGES)) {
          const passes = coversMovedMember(own, theirs, new Set([change as OrgChange])).ok;
          if (passes) passed += 1;
          const label = `${change}, the mover reads ${mineRead}, updates ${mineUpdate}`;
          for (const action of ['read', 'update']) {
            const was = reached(theirs, FRIEND, before, action);
            const is = reached(theirs, FRIEND, after, action);
            const all = reached(own, MOVER, nowhere, action);
            const beyond = OWNERS.some((o) => was.has(o) !== is.has(o) && !all.has(o));
            if (beyond && passes) wrong.push(`${label}: ${action}`);
          }
          // Who reaches everything moves anybody.
          if (mineRead === 'everything' && mineUpdate === 'everything' && !passes) {
            wrong.push(`${label}: refused`);
          }
        }
      }
    }
    expect(wrong).toEqual([]);
    expect(passed).toBeGreaterThan(0);
  });
});

describe('a role over a place, for somebody in it', () => {
  const PLACES: Place[] = [
    nowhere,
    ...Object.values(CHANGES).flat(),
    { ...nowhere, orgUnits: [SOUTH], orgUnitsBelow: [SOUTH], groups: [TEAM, CLUB] },
  ];
  it.each(NAMES)('%s: what passes gives and takes no more than the giver reaches', (name) => {
    const target = holding(name, 'nothing', false)[0] as RoleDef;
    let passed = 0;
    for (const mine of PLACES) {
      for (const theirs of PLACES) {
        // Each is a colleague of their own.
        const giver = { ...mine, colleagues: [MOVER, ...mine.colleagues.slice(1)] };
        const places = { mine: giver, theirs, theirId: FRIEND };
        if (!coversPlacedRole([target], target, places)) continue;
        passed += 1;
        const all = reached([target], MOVER, giver, 'read');
        const got = [...reached([target], FRIEND, theirs, 'read')];
        // One's own records are one's own (permissions.md §2.14).
        expect(got.filter((o) => o !== FRIEND && !all.has(o) && o !== MOVER)).toEqual([]);
      }
    }
    expect(passed).toBeGreaterThan(0);
    const names = name.startsWith('of ') || name.startsWith('not ');
    expect(coversPlacedRole([target], target, 'anywhere')).toBe(!names);
  });
});

describe('a role over a place, beside others', () => {
  const colleagues = RULES['of colleagues'] as AccessRule;
  const via: AccessRule = { allow: true, via: [{ field: LINK }] } as AccessRule;
  const links = role(1, { [T]: { read: via } });
  const opens = role(2, { [U]: { read: colleagues } });
  const apart = { ...nowhere, colleagues: [FRIEND, OTHER] };
  const mine = { ...nowhere, colleagues: [MOVER] };
  const places = { mine, theirs: apart, theirId: FRIEND };

  it('a link leads where the other roles of the member read', () => {
    expect(coversPlacedRole([links, opens], links, places)).toBe(true);
    expect(coversPlacedRole([links, opens], links, places, [links, opens])).toBe(false);
    const near = { ...places, mine: { ...mine, colleagues: [MOVER, OTHER] } };
    expect(coversPlacedRole([links, opens], links, near, [links, opens])).toBe(true);
    expect(coversPlacedRole([links], links, near, [links, opens])).toBe(false);
    expect(coversPlacedRole([links, opens], links, 'anywhere', [links, opens])).toBe(false);
    const all = role(3, { [T]: { read: ALLOW }, [U]: { read: ALLOW } });
    expect(coversPlacedRole([all], links, 'anywhere', [links, opens])).toBe(true);
  });

  it("one's own id counts only beside a field", () => {
    const constant = over({
      op: 'in',
      left: { value: FRIEND },
      right: [{ var: 'user.colleagues' }],
    });
    const named = role(1, { [T]: { read: constant } });
    expect(coversPlacedRole([named], named, { mine, theirs: nowhere, theirId: FRIEND })).toBe(
      false,
    );
    const right = [{ var: 'user.colleagues' }, { field: 'ownerId' }];
    const mixed = over({ op: 'in', left: { value: FRIEND }, right });
    const both = role(1, { [T]: { read: mixed } });
    expect(coversPlacedRole([both], both, { mine, theirs: nowhere, theirId: FRIEND })).toBe(false);
  });
});

describe('what is refused', () => {
  const reasons = (own: RoleDef[], held: RoleDef[], ...changes: OrgChange[]) => {
    const res = coversMovedMember(own, held, new Set(changes));
    return res.ok ? [] : res.reasons.map((r) => r.path);
  };
  const colleagues = RULES['of colleagues'] as AccessRule;
  const via: AccessRule = { allow: true, via: [{ field: LINK }] } as AccessRule;

  it('the same rule and the same role of the mover do not count', () => {
    const held = role(1, { [T]: { read: colleagues } });
    expect(reasons([held], [held], 'groups')).toEqual([
      `rules.${T}.actions.export`,
      `rules.${T}.read`,
    ]);
  });

  it('a link is followed to what another role of the member opens', () => {
    const links = role(1, { [T]: { read: via } });
    const opens = role(2, { [U]: { read: colleagues } });
    const reader = role(3, { [U]: { read: ALLOW } });
    expect(reasons([reader], [links], 'units')).toEqual([]);
    expect(reasons([reader], [links, opens], 'units')).toEqual([
      `rules.${T}.actions.export`,
      `rules.${T}.read`,
    ]);
    expect(reasons([reader, role(4, { [T]: { read: ALLOW } })], [links, opens], 'units')).toEqual(
      [],
    );
  });

  it('a named action by its own rule', () => {
    const held = role(1, { [T]: { read: ALLOW, actions: { export: colleagues } } });
    const reads = role(2, { [T]: { read: ALLOW, actions: { export: { allow: false } } } });
    const exports = role(4, { [T]: { read: RULES['own records'], actions: { export: ALLOW } } });
    expect(reasons([exports as RoleDef], [held], 'groups')).toEqual([`rules.${T}.actions.export`]);
    expect(reasons([reads], [held], 'groups')).toEqual([`rules.${T}.actions.export`]);
    expect(reasons([role(3, { [T]: { read: ALLOW } })], [held], 'groups')).toEqual([]);
  });

  it('a field the member sees or writes on those records and the mover does not', () => {
    const held = role(1, { [T]: { read: colleagues, update: colleagues } });
    const hides = (how: 'hidden' | 'readonly') =>
      role(2, { [T]: { read: ALLOW, update: ALLOW, fields: { [F]: how } } });
    expect(reasons([hides('hidden')], [held], 'groups')).toEqual([`rules.${T}.fields.${F}`]);
    expect(reasons([hides('readonly')], [held], 'groups')).toEqual([`rules.${T}.fields.${F}`]);
    const less = role(1, { [T]: { read: colleagues, fields: { [F]: 'hidden' } } });
    expect(reasons([hides('hidden')], [less], 'groups')).toEqual([]);
  });

  it('fields as all roles of the member together show them', () => {
    const hiding = role(1, { [T]: { read: colleagues, fields: { [F]: 'hidden' } } });
    const showing = role(2, { [T]: { read: RULES['own records'] } } as Record<string, TypeRule>);
    const mover = role(3, { [T]: { read: ALLOW, fields: { [F]: 'hidden' } } });
    expect(reasons([mover], [hiding], 'groups')).toEqual([]);
    expect(reasons([mover], [hiding, showing], 'groups')).toContain(`rules.${T}.fields.${F}`);
  });

  it('a condition that names a field hidden from the mover', () => {
    const secret = over({
      op: 'in',
      left: { field: G },
      right: [{ var: 'user.groups' }],
    });
    const held = role(1, { [T]: { read: secret, fields: { [G]: 'hidden' } } });
    const mover = role(2, { [T]: { read: ALLOW, fields: { [G]: 'hidden' } } });
    expect(reasons([mover], [held], 'groups')).toEqual([
      `rules.${T}.actions.export`,
      `rules.${T}.read`,
    ]);
    expect(reasons([role(3, { [T]: { read: ALLOW } })], [held], 'groups')).toEqual([]);
  });

  it('nothing for a rule that does not allow, a malformed one, or no change', () => {
    const denied = { [T]: { read: { ...colleagues, allow: false } as AccessRule } };
    expect(reasons([], [role(1, denied)], 'groups')).toEqual([]);
    expect(reasons([], [role(1, { [T]: null as never })], 'groups')).toEqual([]);
    expect(reasons([], [role(1, { [T]: { read: colleagues } })])).toEqual([]);
  });
});
