// F-A3 (review A of chain F): an upgrade never gives a role more than it had. When the template
// removes a type rule the tenant changed, staff choose per changed unit between the tenant's value
// and "drop"; dropping one unit of a rule that stands for another used to leave its absence, and
// an absent field entry, tag or `export` allows. Proven on made-up rules and choices by the policy
// the roles give (`expandTagRules`, `buildAccessPolicy`), record by record: which records each
// action reaches, which fields are seen and written. A failure names its case.
import {
  type AccessPolicy,
  buildAccessPolicy,
  expandTagRules,
  namedRule,
  type RoleDef,
} from '@erp/permissions';
import type { SchemaView } from '@erp/records';
import { describe, expect, it } from 'vitest';
import { applyPatch, diffBody, isObjectPatch, rebasePatch } from '../src/index.ts';
import { Rng } from './gen.ts';

type Obj = Record<string, unknown>;
const id = (n: number): string => `0190f1a3-0007-7000-8000-${String(n).padStart(12, '0')}`;
const TYPE = id(1);
const FIELDS = [id(11), id(12), id(13)];
const TAGS = ['money', 'health'];
/** The first field carries both tags, the second one of them, the third none. */
const FIELD_TAGS = [TAGS, [TAGS[0]], []];
const ROLE = id(30);
const USER = { id: id(40) };
const SCHEMA = {
  types: [{ id: TYPE, fields: FIELDS.map((f, i) => ({ id: f, tags: FIELD_TAGS[i] })) }],
} as unknown as SchemaView;
/** The records of the model: the values of the one field the conditions compare. */
const STATES = ['open', 'closed', 'lost'];
const ACTIONS = ['read', 'create', 'update', 'delete'] as const;
const NAMED = ['export', 'approve'];

const when = (state: string) => ({
  v: 1,
  root: { op: 'eq', left: { field: FIELDS[2] }, right: { value: state } },
});
const bodyOf = (rule?: Obj): Obj => ({
  name: { en: 'Clerk' },
  grants: {},
  order: 1,
  rules: rule ? { [TYPE]: rule } : {},
});

/** The states of `STATES` a condition of the policy holds for; a shape not known here fails. */
function holds(node: unknown, state: string): boolean {
  const n = node as { op: string; args?: unknown[]; right?: { value?: unknown } };
  if (n.op === 'eq') return n.right?.value === state;
  if (n.op === 'and') return (n.args ?? []).every((a) => holds(a, state));
  if (n.op === 'or') return (n.args ?? []).some((a) => holds(a, state));
  throw new Error(`the model does not know the operator ${n.op}`);
}

/** Everything the role body allows, as names: `export:open`, `see:<field>`, `write:<field>`. */
function allowed(body: Obj): Set<string> {
  const role = { id: ROLE, grants: {}, rules: body.rules } as unknown as RoleDef;
  const policy: AccessPolicy = buildAccessPolicy(expandTagRules([role], SCHEMA), USER);
  const out = new Set<string>();
  const type = policy.types[TYPE];
  if (!type) return out;
  const reaches = (rule: { allow: boolean; when?: unknown }, state: string): boolean =>
    rule.allow && (!rule.when || holds((rule.when as { root: unknown }).root, state));
  for (const state of STATES) {
    for (const action of ACTIONS) if (reaches(type[action], state)) out.add(`${action}:${state}`);
    // A named action needs `read` as well.
    for (const key of NAMED) {
      if (reaches(type.read, state) && reaches(namedRule(type, key), state)) {
        out.add(`${key}:${state}`);
      }
    }
  }
  const some = (action: string) => [...out].some((x) => x.startsWith(`${action}:`));
  for (const f of FIELDS) {
    if (type.hidden.includes(f)) continue;
    if (some('read')) out.add(`see:${f}`);
    if ((some('create') || some('update')) && !type.readonly.includes(f)) out.add(`write:${f}`);
  }
  return out;
}

const access = (rng: Rng): Obj =>
  rng.chance(0.3)
    ? { allow: false }
    : rng.chance(0.4)
      ? { allow: true, when: when(rng.pick(STATES)) }
      : { allow: true };
const marks = (rng: Rng, keys: readonly string[]): Obj =>
  Object.fromEntries(
    keys.filter(() => rng.chance(0.6)).map((k) => [k, rng.pick(['hidden', 'readonly'])]),
  );
function ruleOf(rng: Rng): Obj {
  const rule: Obj = {};
  for (const action of ACTIONS) if (rng.chance(0.8)) rule[action] = access(rng);
  if (rng.chance(0.6)) rule.fields = marks(rng, FIELDS);
  if (rng.chance(0.5)) rule.tags = marks(rng, TAGS);
  if (rng.chance(0.5)) {
    rule.actions = Object.fromEntries(
      NAMED.filter(() => rng.chance(0.6)).map((k) => [k, access(rng)]),
    );
  }
  return rule;
}
/** The rule after a few edits of the tenant: a member taken from another rule, or removed. */
function edited(rng: Rng, rule: Obj): Obj {
  const out = structuredClone(rule);
  const other = ruleOf(rng);
  for (const key of [...ACTIONS, 'fields', 'tags', 'actions']) {
    if (!rng.chance(0.5)) continue;
    if (other[key] === undefined) delete out[key];
    else out[key] = other[key];
  }
  return out;
}

const CASES = process.env.KF9_FULL === '1' ? 40_000 : 4_000;
const rulesOf = (body: unknown): Obj => (body as Obj).rules as Obj;

describe('an upgrade never gives a role more than it had (F-A3)', () => {
  it('a rule the template removed: whatever units staff drop', () => {
    const rng = new Rng(0xfa_03);
    let partial = 0;
    const narrowed = new Set<string>();
    for (let i = 0; i < CASES; i++) {
      const from = bodyOf(ruleOf(rng));
      const mine = bodyOf(edited(rng, rulesOf(from)[TYPE] as Obj));
      const patch = diffBody('role', from as never, mine as never);
      if (patch === null) continue;
      const to = bodyOf();
      const kept = rebasePatch('role', from as never, to as never, patch);
      const units = kept.units.map((u) => u.unit);
      const given = kept.units.filter(() => rng.chance(0.5));
      const dropped = given.map((u) => u.unit);
      // A rule changed as a whole (an empty `fields` that went) is no `gone` unit: `template`.
      const choices = Object.fromEntries(
        given.map((u) => [u.unit, u.status === 'gone' ? ('drop' as const) : ('template' as const)]),
      );
      const { patch: next } = rebasePatch('role', from as never, to as never, patch, choices);
      const result = applyPatch('role', to as never, next).body as unknown as Obj;
      const before = allowed(mine);
      const wider = [...allowed(result)].filter((x) => !before.has(x));
      expect(wider, `case ${i}: ${JSON.stringify({ from, mine, dropped, result })}`).toEqual([]);
      if (next !== null) expect(isObjectPatch('role', next), `case ${i}`).toBe(true);
      if (dropped.length === units.length) expect(next, `case ${i}`).toBeNull();
      else if (dropped.length > 0) {
        partial += 1;
        for (const u of dropped) narrowed.add(u.split('/')[3] as string);
      }
    }
    // The cases reach what they are for: rules that stand with a unit of every sort dropped.
    expect(partial).toBeGreaterThan(CASES / 4);
    expect([...narrowed].sort()).toEqual([...ACTIONS, 'actions', 'fields', 'tags'].sort());
  });

  it('a rule both changed: an export the template leaves to `read` never exceeds both sides', () => {
    const rng = new Rng(0xfa_13);
    let mixed = 0;
    for (let i = 0; i < CASES; i++) {
      const from = bodyOf(ruleOf(rng));
      const fromRule = rulesOf(from)[TYPE] as Obj;
      const mine = bodyOf(edited(rng, fromRule));
      const to = bodyOf(edited(rng, fromRule));
      const patch = diffBody('role', from as never, mine as never);
      if (patch === null) continue;
      // An `export` the template states is its word, and staff see it; this is about its absence.
      const stated = (rulesOf(to)[TYPE] as Obj).actions as Obj | undefined;
      if (stated?.export !== undefined) continue;
      const units = rebasePatch('role', from as never, to as never, patch).units;
      const taken = units.map((u) => u.unit).filter(() => rng.chance(0.5));
      const actions = `/rules/${TYPE}/actions`;
      // The tenant's own named actions that stay are the tenant's word: `export` follows `read`.
      if (units.some((u) => u.unit === actions) && !taken.includes(actions)) continue;
      const choices = Object.fromEntries(taken.map((u) => [u, 'template' as const]));
      const { patch: next } = rebasePatch('role', from as never, to as never, patch, choices);
      const result = applyPatch('role', to as never, next).body as unknown as Obj;
      const sides = new Set([...allowed(mine), ...allowed(to)]);
      const wider = [...allowed(result)].filter((x) => x.startsWith('export:') && !sides.has(x));
      expect(wider, `case ${i}: ${JSON.stringify({ from, mine, to, taken, result })}`).toEqual([]);
      if (taken.length > 0 && taken.length < units.length) mixed += 1;
    }
    expect(mixed).toBeGreaterThan(CASES / 10);
  });
});

describe('the narrowest value of a dropped unit (F-A3)', () => {
  const upgrade = (from: Obj, change: (rule: Obj) => void, drop: string): unknown => {
    const mine = structuredClone(from);
    change(mine);
    const patch = diffBody('role', bodyOf(from) as never, bodyOf(mine) as never);
    const { patch: next } = rebasePatch('role', bodyOf(from) as never, bodyOf() as never, patch, {
      [`/rules/${TYPE}/${drop}`]: 'drop',
    });
    return rulesOf(applyPatch('role', bodyOf() as never, next).body)[TYPE];
  };
  const ALL = { read: { allow: true }, update: { allow: true }, delete: { allow: true } };
  const noDelete = (rule: Obj) => {
    rule.delete = { allow: false };
  };
  const kept = { ...ALL, delete: { allow: false } };

  it('a field is hidden, also one the tenant had opened', () => {
    const field = FIELDS[0] as string;
    const from = { ...ALL, fields: { [field]: 'hidden' } };
    for (const fields of [{ [field]: 'readonly' }, undefined]) {
      const result = upgrade(
        from,
        (rule) => {
          if (fields) rule.fields = fields;
          else delete rule.fields;
          noDelete(rule);
        },
        `fields/${field}`,
      );
      expect(result).toEqual({ ...kept, fields: { [field]: 'hidden' } });
    }
  });

  it('every tag is hidden: the tenant`s, or the template`s where the tenant has none', () => {
    const from = { ...ALL, tags: { money: 'readonly' } };
    const swap = (rule: Obj) => {
      rule.tags = { health: 'readonly' };
      noDelete(rule);
    };
    expect(upgrade(from, swap, 'tags')).toEqual({ ...kept, tags: { health: 'hidden' } });
    const open = (rule: Obj) => {
      delete rule.tags;
      noDelete(rule);
    };
    expect(upgrade(from, open, 'tags')).toEqual({ ...kept, tags: { money: 'hidden' } });
  });

  it('nothing is exported and no named action is allowed', () => {
    const from = { ...ALL, actions: { export: { allow: false } } };
    const add = (rule: Obj) => {
      rule.actions = { export: { allow: false }, approve: { allow: true } };
      noDelete(rule);
    };
    expect(upgrade(from, add, 'actions')).toEqual({
      ...kept,
      actions: { export: { allow: false } },
    });
  });
});

describe('a block that comes back keeps whom it was for (F-A3)', () => {
  it('its `roles` and `visibleWhen` are the tenant`s, also when staff dropped those units', () => {
    const [ROOT, NOTE] = [id(50), id(51)];
    const note = (more: Obj): Obj => ({
      id: NOTE,
      type: 'text',
      v: 1,
      settings: { text: { en: 'Pay' } },
      ...more,
    });
    const page = (children: Obj[]): Obj => ({
      title: { en: 'Home' },
      root: { id: ROOT, type: 'stack', v: 1, settings: {}, children },
    });
    const from = page([note({})]);
    const condition = {
      v: 1,
      root: { op: 'eq', left: { var: 'user.id' }, right: { value: USER.id } },
    };
    const mine = page([
      note({ settings: { text: { en: 'Pay slip' } }, roles: [ROLE], visibleWhen: condition }),
    ]);
    const to = page([]);
    const patch = diffBody('page', from as never, mine as never);
    const { patch: next, units } = rebasePatch('page', from as never, to as never, patch, {
      [`node:${NOTE}/roles`]: 'drop',
      [`node:${NOTE}/visibleWhen`]: 'drop',
    });
    expect(units.map((u) => [u.unit, u.status, u.take])).toEqual([
      [`node:${NOTE}/roles`, 'gone', 'drop'],
      [`node:${NOTE}/settings/text`, 'gone', 'tenant'],
      [`node:${NOTE}/visibleWhen`, 'gone', 'drop'],
    ]);
    const root = (applyPatch('page', to as never, next).body as unknown as Obj).root as Obj;
    expect(root.children).toEqual((mine.root as Obj).children);
  });
});
