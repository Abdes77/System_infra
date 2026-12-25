// The hardening pass of track T12D, the pure part (step T12DS09; design part 12, 5.4): `covers` and
// `expandTagRules` as somebody who wants more rights than they have would use them. First the rule
// shapes `delegation.test.ts` and the matrix do not have. Then the promise itself, on generated
// roles: whoever hands themself, or somebody with the same attributes, a role `covers` accepted,
// gains no record, no action and no field. That is judged by what the policies allow on records,
// by an evaluator of this file, never by comparing the roles.
import type { ExprNode } from '@erp/records/expr';
import type { AccessPolicy, AccessRule, SchemaView } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import { deepFreeze, Rng } from '../../config/test/gen.ts';
import {
  buildAccessPolicy,
  covers,
  expandTagRules,
  type FieldAccess,
  grantsOf,
  namedRule,
  type PolicyUser,
  type RoleDef,
  type RoleGrants,
  type TypeRule,
} from '../src/index.ts';

const id = (n: number) => `0190f500-0000-7000-8000-${String(n).padStart(12, '0')}`;
const T = id(1);
const U = id(2);
const STATUS = id(11);
const PAY = id(12);
const NOTE = id(13);
const LINK = id(14);
const BACK = id(15);
const RATE = id(21);

const ALLOW: AccessRule = { allow: true };
const DENY: AccessRule = { allow: false };
const when = (root: ExprNode): AccessRule => ({ allow: true, when: { v: 1, root } });
const via = (rule: AccessRule, ...fields: string[]): AccessRule => ({
  ...rule,
  via: fields.map((field) => ({ field })),
});
const eq = (field: string, value: string): ExprNode => ({
  op: 'eq',
  left: { field },
  right: { value },
});
const inVar = (name: string): ExprNode => ({
  op: 'in',
  left: { field: 'ownerId' },
  right: [{ var: name }],
});
const own: ExprNode = { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } };
const TODO = eq(STATUS, 'todo');
const DONE = eq(STATUS, 'done');

const role = (n: number, rules: Record<string, TypeRule>, grants: RoleGrants = {}): RoleDef => ({
  id: id(100 + n),
  grants,
  rules,
});
const field = (fieldId: string, key: string, tags?: string[]) => ({
  id: fieldId,
  key,
  type: 'text',
  ...(tags ? { tags } : {}),
});
const schemaWith = (payTags: string[] | undefined): SchemaView =>
  deepFreeze({
    types: [
      {
        id: T,
        key: 'task',
        storage: 'json',
        fields: [
          field(STATUS, 'status'),
          field(PAY, 'pay', payTags),
          field(NOTE, 'note', ['personal']),
          field(LINK, 'client'),
          field(BACK, 'parent'),
        ],
      },
      {
        id: U,
        key: 'client',
        storage: 'json',
        fields: [field(STATUS, 'state'), field(RATE, 'rate', ['financial'])],
      },
    ],
  } as unknown as SchemaView);
const SCHEMA = schemaWith(['financial']);
const expand = (given: RoleDef, schema = SCHEMA): RoleDef =>
  expandTagRules([given], schema)[0] as RoleDef;

const reasonsOf = (actor: RoleDef[], target: RoleDef): string[] => {
  const result = covers(deepFreeze(actor), deepFreeze(target));
  return result.ok ? [] : result.reasons.map((r) => r.path);
};
const read = `rules.${T}.read`;
const exported = `rules.${T}.actions.export`;
const approve = `rules.${T}.actions.approve`;

describe('covers: a target equal except for one extra field entry', () => {
  const plain = { read: ALLOW, update: ALLOW };
  const hiding = { ...plain, fields: { [PAY]: 'hidden' as const } };
  const locking = { ...plain, fields: { [PAY]: 'readonly' as const } };

  it('the extra entry in the target narrows it; the extra entry in the actor’s role does not cover it', () => {
    for (const same of [1, 2]) {
      // The id of the role held (1) or another (2): only an equal body is held as it stands.
      expect(reasonsOf([role(1, { [T]: plain })], role(same, { [T]: hiding }))).toEqual([]);
      expect(reasonsOf([role(1, { [T]: plain })], role(same, { [T]: locking }))).toEqual([]);
      expect(reasonsOf([role(1, { [T]: hiding })], role(same, { [T]: plain }))).toEqual([
        `rules.${T}.fields.${PAY}`,
      ]);
      expect(reasonsOf([role(1, { [T]: locking })], role(same, { [T]: plain }))).toEqual([
        `rules.${T}.fields.${PAY}`,
      ]);
      expect(reasonsOf([role(1, { [T]: hiding })], role(same, { [T]: locking }))).toEqual([
        `rules.${T}.fields.${PAY}`,
      ]);
    }
  });

  it('an entry of no known access, of an unknown field or inherited hides nothing for the actor', () => {
    const odd = { ...plain, fields: { [PAY]: 'secret' } } as unknown as TypeRule;
    expect(reasonsOf([role(1, { [T]: hiding })], role(2, { [T]: odd }))).toEqual([
      `rules.${T}.fields.${PAY}`,
    ]);
    const inherited = {
      ...plain,
      fields: Object.create({ [PAY]: 'hidden' }) as Record<string, FieldAccess>,
    };
    expect(covers([role(1, { [T]: hiding })], role(2, { [T]: inherited }))).toEqual({
      ok: false,
      reasons: [{ path: `rules.${T}.fields.${PAY}`, code: 'exceeds_own_rights' }],
    });
    expect(
      reasonsOf(
        [role(1, { [T]: plain })],
        role(2, { [T]: { ...plain, fields: { nope: 'hidden' } } }),
      ),
    ).toEqual([]);
  });

  it('a second role of the actor without the entry opens the field, on that type alone', () => {
    const actor = [role(1, { [T]: hiding, [U]: { read: ALLOW, fields: { [RATE]: 'hidden' } } })];
    const both = [...actor, role(2, { [T]: { read: ALLOW, update: ALLOW } })];
    const target = role(3, { [T]: plain, [U]: { read: ALLOW } });
    expect(reasonsOf(both, target)).toEqual([`rules.${U}.fields.${RATE}`]);
  });
});

describe('covers: a `customize` grant', () => {
  const config = {
    'config.edit.pages': true,
    'config.edit.data': true,
    'config.edit.workflows': true,
    'config.edit.roles': true,
    'config.publish': true,
  } as const;

  it('gives no record, no action and no other grant to hand out', () => {
    const actor = [role(1, {}, { customize: true })];
    expect(reasonsOf(actor, role(2, {}, { ...config, customize: true }))).toEqual([]);
    expect(
      reasonsOf(actor, role(2, { [T]: { read: ALLOW } }, { customize: true, manageMembers: true })),
    ).toEqual(['grants.manageMembers', exported, read]);
  });

  it('counts from an actor role that still carries tag rules, whose record rules do not', () => {
    const unexpanded = {
      ...role(1, { [T]: { read: ALLOW } }, { customize: true }),
      tagRules: { financial: 'hidden' as const },
    };
    expect(reasonsOf([unexpanded], role(2, {}, { 'config.publish': true }))).toEqual([]);
    expect(reasonsOf([unexpanded], role(2, { [T]: { read: ALLOW } }))).toEqual([exported, read]);
  });

  it('only `true` is a grant: a truthy value is none, on either side', () => {
    const truthy = role(1, {}, { customize: 'yes' } as unknown as RoleGrants);
    expect(reasonsOf([truthy], role(2, {}, { customize: true }))).toContain('grants.customize');
    expect(grantsOf([truthy]).customize).toBe(false);
    expect(reasonsOf([], role(2, {}, { customize: 1 } as unknown as RoleGrants))).toEqual([]);
  });
});

describe('covers: a named action with `via`', () => {
  const named = (rule: AccessRule): TypeRule => ({
    read: ALLOW,
    actions: { export: DENY, approve: rule },
  });

  it('is held by the same links with the same condition, or without any condition', () => {
    const target = role(2, { [T]: named(via(when(TODO), LINK)) });
    expect(reasonsOf([role(1, { [T]: named(via(when(TODO), LINK)) })], target)).toEqual([]);
    expect(reasonsOf([role(1, { [T]: named(ALLOW) })], target)).toEqual([]);
    for (const other of [
      via(when(DONE), LINK),
      via(when(TODO), BACK),
      via(when(TODO), LINK, BACK),
      via(ALLOW, LINK),
      when(TODO),
      DENY,
    ]) {
      const actor = role(1, { [T]: named(other) });
      expect(reasonsOf([actor], target), JSON.stringify(other)).toEqual([approve]);
    }
  });

  it('is not held by the read rule, by another key or by a malformed list of links', () => {
    const rule = via(ALLOW, LINK);
    const target = role(2, { [T]: named(rule) });
    const actors: TypeRule[] = [
      { read: rule, actions: { export: DENY } },
      { read: ALLOW, update: rule, actions: { export: ALLOW, approved: rule } },
      named({ allow: true, via: [] } as unknown as AccessRule),
      named({ allow: true, via: { field: LINK } } as unknown as AccessRule),
    ];
    for (const actor of actors) {
      expect(reasonsOf([role(1, { [T]: actor })], target), JSON.stringify(actor)).toContain(
        approve,
      );
    }
  });

  it('`export` with links beside a wider or an absent rule', () => {
    const linked = via(when(TODO), LINK);
    const exportsLinked = role(2, { [T]: { read: ALLOW, actions: { export: linked } } });
    expect(reasonsOf([role(1, { [T]: { read: ALLOW } })], exportsLinked)).toEqual([]);
    expect(reasonsOf([exportsLinked], role(3, { [T]: { read: ALLOW } }))).toEqual([exported]);
    // An absent rule is the read rule, whatever it is written as.
    expect(reasonsOf([exportsLinked], role(3, { [T]: { read: linked } }))).toEqual([]);
  });

  it('a variable in the condition of the links is compared by name', () => {
    const target = role(2, { [T]: named(via(when(inVar('user.colleagues')), LINK)) });
    const held = role(1, { [T]: named(via(when(inVar('user.colleagues')), LINK)) });
    const other = role(1, { [T]: named(via(when(inVar('user.groups')), LINK)) });
    expect(reasonsOf([held], target)).toEqual([]);
    expect(reasonsOf([other], target)).toEqual([approve]);
  });
});

describe('covers and tags: a tag removed, a role judged by the schema it goes live with', () => {
  const tagged = (tagRules: Record<string, FieldAccess>, rule: TypeRule): RoleDef => ({
    ...role(1, { [T]: rule }),
    tagRules,
  });
  const body = { read: ALLOW, update: ALLOW };

  it('the same role after the field lost its tag is no longer held', () => {
    const held = tagged({ financial: 'hidden' }, body);
    const after = expand(held, schemaWith(undefined));
    expect(reasonsOf([expand(held)], expand(held))).toEqual([]);
    expect(reasonsOf([expand(held)], after)).toEqual([`rules.${T}.fields.${PAY}`]);
    // A readonly tag is one step, and so is another tag in its place that the role does not name.
    const locked = tagged({ financial: 'readonly' }, body);
    expect(reasonsOf([expand(locked)], expand(locked, schemaWith(['other'])))).toEqual([
      `rules.${T}.fields.${PAY}`,
    ]);
  });

  it('a malformed tag map is neither held nor holds, even in the very same role', () => {
    for (const bad of [{ financial: 'visible' }, ['hidden'], null, 'hidden']) {
      const odd = expand(tagged(bad as unknown as Record<string, FieldAccess>, body));
      expect(reasonsOf([odd], odd), JSON.stringify(bad)).toEqual(['tagRules']);
      expect(reasonsOf([odd], role(2, { [T]: { read: ALLOW } }))).toEqual([exported, read]);
    }
  });
});

// ---------- the promise, on generated roles ----------

interface Sample {
  id: string;
  typeId: string;
  ownerId: string;
  status: string;
  link?: string;
  back?: string;
}
const ME = id(901);
const MATE = id(902);
const STRANGER = id(903);
const USERS: PolicyUser[] = [
  {
    id: ME,
    orgUnits: [],
    orgUnitsBelow: [],
    groups: [STRANGER],
    colleagues: [ME, MATE],
    primaryOrgUnit: null,
  },
  {
    id: STRANGER,
    orgUnits: [],
    orgUnitsBelow: [],
    groups: [],
    colleagues: [],
    primaryOrgUnit: null,
  },
];
const CLIENTS: Sample[] = [ME, MATE, STRANGER].flatMap((ownerId, i) =>
  ['todo', 'done'].map((status, j) => ({ id: id(700 + i * 2 + j), typeId: U, ownerId, status })),
);
const TASKS: Sample[] = [ME, MATE, STRANGER].flatMap((ownerId, i) =>
  ['todo', 'done', 'open'].flatMap((status, j) =>
    CLIENTS.map((client, k) => ({
      id: id(800 + i * 100 + j * 10 + k),
      typeId: T,
      ownerId,
      status,
      link: client.id,
    })),
  ),
);
const SAMPLES = [...TASKS, ...CLIENTS];
const byId = new Map(SAMPLES.map((s) => [s.id, s]));

/** The conditions of this file on a record: every value is set, so no comparison meets a null. */
function holds(node: ExprNode, r: Sample, user: PolicyUser): boolean {
  const n = node as { op: string; args: ExprNode[]; arg: ExprNode; left: never; right: never };
  type Operand = { field?: string; value?: unknown; var?: string };
  const value = (o: Operand): unknown => {
    if (o.field === 'ownerId') return r.ownerId;
    if (o.field === STATUS) return r.status;
    if (o.field !== undefined) throw new Error(`no value for ${o.field}`);
    if (o.var === 'user.id') return user.id;
    if (o.var !== undefined) throw new Error(`${o.var} is not expanded`);
    return o.value;
  };
  if (n.op === 'and') return n.args.every((a) => holds(a, r, user));
  if (n.op === 'or') return n.args.some((a) => holds(a, r, user));
  if (n.op === 'not') return !holds(n.arg, r, user);
  if (n.op === 'eq') return value(n.left) === value(n.right);
  if (n.op === 'in') return (n.right as Operand[]).some((o) => value(o) === value(n.left));
  throw new Error(`no operator ${n.op}`);
}
const readRule = (p: AccessPolicy, typeId: string): AccessRule => p.types[typeId]?.read ?? DENY;
function admits(p: AccessPolicy, rule: AccessRule, r: Sample, user: PolicyUser): boolean {
  if (rule.allow !== true) return false;
  if (rule.when === undefined && rule.via === undefined) return true;
  if (rule.when !== undefined && holds(rule.when.root, r, user)) return true;
  return (rule.via ?? []).some((branch) => {
    const linked = byId.get((branch.field === LINK ? r.link : r.back) ?? '');
    if (linked === undefined) return false;
    const target = readRule(p, linked.typeId);
    const plain =
      target.allow && (target.when ? holds(target.when.root, linked, user) : !target.via);
    return plain && (branch.when === undefined || holds(branch.when.root, r, user));
  });
}
/** Everything a policy gives this user: `<record> <action>` and `<type> <field> <how>`. */
function given(p: AccessPolicy, user: PolicyUser): Set<string> {
  const out = new Set<string>();
  for (const typeId of [T, U]) {
    const entry = p.types[typeId];
    if (entry === undefined) continue;
    const rules: Record<string, AccessRule> = {
      read: entry.read,
      update: entry.update,
      delete: entry.delete,
      export: namedRule(entry, 'export'),
      approve: namedRule(entry, 'approve'),
    };
    let isRead = false;
    let isWritten = false;
    for (const r of SAMPLES.filter((s) => s.typeId === typeId)) {
      // A record like this one could be made, whether or not its maker reads it then.
      if (admits(p, entry.create, r, user)) out.add(`${r.id} create`);
      if (!admits(p, entry.read, r, user)) continue;
      isRead = true;
      for (const [action, rule] of Object.entries(rules)) {
        if (!admits(p, rule, r, user)) continue;
        out.add(`${r.id} ${action}`);
        if (action === 'update') isWritten = true;
      }
    }
    for (const f of typeId === T ? [STATUS, PAY, NOTE] : [STATUS, RATE]) {
      if (isRead && !entry.hidden.includes(f)) out.add(`${typeId} ${f} seen`);
      if (isWritten && !entry.hidden.includes(f) && !entry.readonly.includes(f)) {
        out.add(`${typeId} ${f} written`);
      }
    }
  }
  return out;
}

describe('a covered role gives its giver nothing they do not have', () => {
  const pick = <V>(next: () => number, from: readonly V[]): V =>
    from[Math.floor(next() * from.length)] as V;
  const CONDITIONS: ExprNode[] = [
    TODO,
    DONE,
    own,
    inVar('user.colleagues'),
    inVar('user.groups'),
    { op: 'or', args: [TODO, DONE] },
    { op: 'or', args: [DONE, TODO] },
    { op: 'and', args: [TODO, own] },
    { op: 'not', arg: inVar('user.colleagues') },
    { op: 'or', args: [TODO, inVar('user.groups')] },
    eq('ownerId', ME),
    // The user id the policy of nobody in particular is built with: no user has it.
    eq('ownerId', '00000000-0000-7000-8000-000000000000'),
  ];
  function ruleOf(next: () => number, links: boolean): AccessRule {
    const n = next();
    if (n < 0.1) return DENY;
    if (n < 0.35) return ALLOW;
    const rule = when(pick(next, CONDITIONS));
    if (!links || next() < 0.6) return rule;
    return via(next() < 0.4 ? ALLOW : rule, LINK);
  }
  function typeRuleOf(next: () => number, typeId: string): TypeRule {
    const links = typeId === T;
    const rule: TypeRule = { read: ruleOf(next, links) };
    if (next() < 0.5) rule.update = ruleOf(next, links);
    if (next() < 0.2) rule.delete = ruleOf(next, links);
    if (next() < 0.2) rule.create = ruleOf(next, false);
    if (next() < 0.4) {
      rule.actions = {
        ...(next() < 0.7 ? { export: ruleOf(next, links) } : {}),
        ...(next() < 0.5 ? { approve: ruleOf(next, links) } : {}),
      };
    }
    const fields: Record<string, FieldAccess> = {};
    for (const f of typeId === T ? [STATUS, PAY, NOTE] : [RATE]) {
      const access = pick(next, ['hidden', 'readonly', undefined, undefined, undefined] as const);
      if (access) fields[f] = access;
    }
    if (Object.keys(fields).length > 0) rule.fields = fields;
    if (next() < 0.2) rule.tags = { personal: pick(next, ['hidden', 'readonly'] as const) };
    return rule;
  }
  function roleFrom(next: () => number, n: number): RoleDef {
    return expand({
      ...role(n, {
        ...(next() < 0.9 ? { [T]: typeRuleOf(next, T) } : {}),
        ...(next() < 0.6 ? { [U]: typeRuleOf(next, U) } : {}),
      }),
      ...(next() < 0.2
        ? { tagRules: { financial: pick(next, ['hidden', 'readonly'] as const) } }
        : {}),
    });
  }
  /** A target near a role of the actor, so that some are covered: one part taken away or changed. */
  function near(next: () => number, from: RoleDef, n: number): RoleDef {
    const target = structuredClone({ ...from, id: id(100 + n) });
    const rule = target.rules[pick(next, [T, U])] as
      | (TypeRule & Record<string, unknown>)
      | undefined;
    if (rule === undefined || next() < 0.2) return target;
    const part = pick(next, ['read', 'update', 'delete', 'create', 'fields', 'actions'] as const);
    if (part === 'fields') {
      const f = pick(next, [STATUS, PAY, NOTE, RATE]);
      const fields = { ...(rule.fields ?? {}) };
      if (next() < 0.5) delete fields[f];
      else fields[f] = pick(next, ['hidden', 'readonly'] as const);
      rule.fields = fields;
    } else if (part === 'actions') {
      if (next() < 0.3) delete rule.actions;
      else
        rule.actions = { ...rule.actions, [pick(next, ['export', 'approve'])]: ruleOf(next, true) };
    } else rule[part] = ruleOf(next, true);
    return target;
  }

  const ROUNDS = 2500;
  it('no record, action or field, for the giver and for somebody with the same attributes', () => {
    const random = new Rng(12_009);
    const next = () => random.next();
    const seen = { covered: 0, refused: 0, narrower: 0 };
    for (let round = 0; round < ROUNDS; round += 1) {
      const actor = Array.from({ length: 1 + Math.floor(next() * 3) }, (_, i) => roleFrom(next, i));
      const target = next() < 0.8 ? near(next, pick(next, actor), 50) : roleFrom(next, 50);
      const result = covers(actor, target);
      seen[result.ok ? 'covered' : 'refused'] += 1;
      if (!result.ok) continue;
      for (const user of USERS) {
        const mine = given(buildAccessPolicy(actor, user), user);
        const label = () => JSON.stringify({ round, user: user.id, actor, target }, null, 1);
        const alone = given(buildAccessPolicy([target], user), user);
        const gained = [...alone].filter((x) => !mine.has(x));
        if (gained.length > 0) expect.fail(`alone gives ${gained.join(', ')} ${label()}`);
        const together = given(buildAccessPolicy([...actor, target], user), user);
        const more = [...together].filter((x) => !mine.has(x));
        if (more.length > 0) expect.fail(`together gives ${more.join(', ')} ${label()}`);
        if (alone.size < mine.size) seen.narrower += 1;
      }
    }
    // The test is worth something only when both answers and real differences came up.
    expect(seen.covered).toBeGreaterThan(ROUNDS / 6);
    expect(seen.refused).toBeGreaterThan(ROUNDS / 6);
    expect(seen.narrower).toBeGreaterThan(ROUNDS / 12);
  }, 25_000);
});
