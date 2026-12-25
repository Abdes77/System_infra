// F-A3 (review A of chain F): an upgrade never gives a role more than it had. When the template
// removes a type rule the tenant changed, staff choose per changed unit between the tenant's value
// and "drop"; dropping one unit of a rule that stands for another used to leave its absence, and
// an absent field entry, tag or `export` allows. Proven on made-up rules and choices by the policy
// the roles give (`expandTagRules`, `buildAccessPolicy`), record by record: which records each
// action reaches, which fields are seen and written there. A failure names its case.
import {
  type AccessPolicy,
  buildAccessPolicy,
  expandTagRules,
  namedRule,
  type RoleDef,
} from '@erp/permissions';
import type { AccessRule, SchemaView } from '@erp/records';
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
const STATES = ['open', 'closed', 'lost', 'open via a', 'closed via a', 'closed via b'];
const LINKS: Record<string, string> = { a: id(21), b: id(22) };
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
function holds(node: unknown, record: string): boolean {
  const [state = ''] = record.split(' ');
  const n = node as { op: string; args?: unknown[]; right?: { value?: unknown } };
  if (n.op === 'eq') return n.right?.value === state;
  if (n.op === 'and') return (n.args ?? []).every((a) => holds(a, record));
  if (n.op === 'or') return (n.args ?? []).some((a) => holds(a, record));
  throw new Error(`the model does not know the operator ${n.op}`);
}

/** Everything the role body allows, as names: `export:open`, `see:<field>`, `write:<field>`. */
function allowed(body: Obj): Set<string> {
  const role = { ...body, id: ROLE, grants: {} } as unknown as RoleDef;
  const policy: AccessPolicy = buildAccessPolicy(expandTagRules([role], SCHEMA), USER);
  const out = new Set<string>();
  const type = policy.types[TYPE];
  if (!type) return out;
  const meets = (when: unknown, record: string): boolean =>
    !when || holds((when as { root: unknown }).root, record);
  // By the condition, or by a link the record has together with the condition of that branch.
  const reaches = (rule: AccessRule, record: string): boolean =>
    rule.allow &&
    (meets(rule.when, record) ||
      (rule.via ?? []).some(
        (b) => LINKS[record.split(' ')[2] ?? ''] === b.field && meets(b.when, record),
      ));
  for (const state of STATES) {
    for (const action of ACTIONS) if (reaches(type[action], state)) out.add(`${action}:${state}`);
    // A named action needs `read` as well.
    for (const key of NAMED) {
      if (reaches(type.read, state) && reaches(namedRule(type, key), state)) {
        out.add(`${key}:${state}`);
      }
    }
  }
  // An update reaches what is read too; a field is seen and written record by record.
  for (const state of STATES) {
    const reads = out.has(`read:${state}`);
    for (const action of ['update', 'delete']) {
      if (reads && out.has(`${action}:${state}`)) out.add(`${action} of the read:${state}`);
    }
    for (const f of FIELDS) {
      if (type.hidden.includes(f)) continue;
      if (reads) out.add(`see:${f}:${state}`);
      if (type.readonly.includes(f)) continue;
      if (out.has(`create:${state}`)) out.add(`create with:${f}:${state}`);
      if (reads && out.has(`update:${state}`)) out.add(`write:${f}:${state}`);
    }
  }
  return out;
}

const access = (rng: Rng): Obj =>
  rng.chance(0.3)
    ? { allow: false }
    : {
        allow: true,
        ...(rng.chance(0.4) ? { when: when(rng.pick(['open', 'closed', 'lost'])) } : {}),
        ...(rng.chance(0.25) ? { via: [{ field: rng.pick(Object.values(LINKS)) }] } : {}),
      };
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

/** A role with tag rules of its own at times, as well as the rule. */
const roleOf = (rng: Rng, rule: Obj): Obj => ({
  ...bodyOf(rule),
  ...(rng.chance(0.3) ? { tagRules: marks(rng, TAGS) } : {}),
});
/** The role after edits of one side; at times the rule is gone, or the tag rules are others. */
function bothEdited(rng: Rng, from: Obj): Obj {
  const rule = (from.rules as Obj)[TYPE] as Obj;
  const out: Obj = { ...from, rules: rng.chance(0.1) ? {} : { [TYPE]: edited(rng, rule) } };
  if (rng.chance(0.2)) {
    if (rng.chance(0.4)) delete out.tagRules;
    else out.tagRules = marks(rng, TAGS);
  }
  return out;
}

const BOTH = process.env.KF9_FULL === '1' ? 100_000 : 20_000;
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
  }, 120_000);

  // The review's fuzz: both sides changed the role, no choice, then made-up choices.
  it('a role both changed: never more than the tenant`s and the template`s together', () => {
    const rng = new Rng(0xfa_13);
    let conflicts = 0;
    let merged = 0;
    let setBack = 0;
    let answered = 0;
    for (let i = 0; i < BOTH; i++) {
      const from = roleOf(rng, ruleOf(rng));
      const mine = bothEdited(rng, from);
      const to = bothEdited(rng, from);
      const patch = diffBody('role', from as never, mine as never);
      const shown = rebasePatch('role', from as never, to as never, patch);
      const sides = new Set([...allowed(mine), ...allowed(to)]);
      const choices: Record<string, 'template' | 'drop'> = {};
      for (const u of shown.units) {
        if (rng.chance(0.4)) choices[u.unit] = u.status === 'gone' ? 'drop' : 'template';
      }
      for (const picked of [undefined, choices]) {
        const { patch: next, units } = rebasePatch(
          'role',
          from as never,
          to as never,
          patch,
          picked,
        );
        const result = applyPatch('role', to as never, next).body as unknown as Obj;
        const wider = [...allowed(result)].filter((x) => !sides.has(x));
        if (wider.length > 0) {
          expect(wider, `case ${i}: ${JSON.stringify({ from, mine, to, picked, result })}`).toEqual(
            [],
          );
        }
        // Every unit the answer shows can be answered, and what was set back is said.
        for (const u of units) {
          const asked = picked?.[u.unit];
          if (asked !== undefined && u.take !== asked && !u.setBack) {
            expect.fail(`case ${i}: ${u.unit} was set back without a word`);
          }
          if (u.setBack) setBack += 1;
          if (picked && u.unit === `/rules/${TYPE}` && u.take === 'tenant') {
            const all = { ...picked, [`/rules/${TYPE}`]: 'template', '/tagRules': 'template' };
            if (!mine.tagRules && !to.tagRules) delete (all as Obj)['/tagRules'];
            const given = rebasePatch('role', from as never, to as never, patch, all as never);
            const body = applyPatch('role', to as never, given.patch).body as unknown as Obj;
            expect((body.rules as Obj)[TYPE], `case ${i}`).toEqual((to.rules as Obj)[TYPE]);
            answered += 1;
          }
        }
        if (next !== null && !isObjectPatch('role', next)) expect.fail(`case ${i}: patch shape`);
      }
      if (shown.units.some((u) => u.unit === `/rules/${TYPE}` && u.status === 'both'))
        conflicts += 1;
      else if (shown.units.length > 0) merged += 1;
    }
    // Most upgrades still merge unit by unit; the others are shown as one unit.
    expect(conflicts).toBeGreaterThan(100);
    expect(setBack).toBeGreaterThan(100);
    expect(answered).toBeGreaterThan(500);
    expect(merged).toBeGreaterThan(BOTH / 3);
  }, 240_000);
});

describe('units that lean on each other are shown as one (F-A3)', () => {
  const RULE = `/rules/${TYPE}`;
  const run = (from: Obj, mine: Obj, to: Obj, choices?: Record<string, 'template'>) => {
    const patch = diffBody('role', bodyOf(from) as never, bodyOf(mine) as never);
    const done = rebasePatch('role', bodyOf(from) as never, bodyOf(to) as never, patch, choices);
    const body = applyPatch('role', bodyOf(to) as never, done.patch).body;
    return { units: done.units, rule: rulesOf(body)[TYPE] };
  };
  const open = { allow: true, when: when('open') };
  const approve = { approve: { allow: true } };

  it('an export the tenant leaves to `read` does not follow a wider one of the template', () => {
    const from = { read: open };
    const mine = { read: open, actions: approve };
    const to = { read: { allow: true }, actions: { export: { allow: false } } };
    const { units, rule } = run(from, mine, to);
    expect(rule).toEqual(mine);
    expect(units.map((u) => [u.unit, u.status, u.take])).toEqual([
      [RULE, 'both', 'tenant'],
      [`${RULE}/actions`, 'both', 'tenant'],
    ]);
    expect(units[0]).toMatchObject({ base: from, template: to, tenant: mine });
    // Staff may give the whole rule to the template.
    const given = run(from, mine, to, { [RULE]: 'template' });
    expect(given.rule).toEqual(to);
    expect(given.units.map((u) => u.take)).toContain('template');
  });

  it('a choice that brings the conflict is set back, said so, and the rule can be answered', () => {
    const from = { read: open, actions: { export: { allow: false } } };
    const mine = { read: { allow: true }, actions: { export: { allow: false }, ...approve } };
    const to = { read: open, actions: { approve: { allow: false } } };
    // Without choices nothing is in conflict, so the whole rule is no unit yet.
    expect(run(from, mine, to).units.map((u) => u.unit)).toEqual([
      `${RULE}/actions`,
      `${RULE}/read`,
    ]);
    // The template's actions leave the export to `read`, which would be the tenant's wider one.
    const picked = { [`${RULE}/actions`]: 'template' } as const;
    const { units, rule } = run(from, mine, to, picked);
    expect(rule).toEqual(mine);
    expect(units.map((u) => [u.unit, u.take, u.setBack])).toEqual([
      [RULE, 'tenant', undefined],
      [`${RULE}/actions`, 'tenant', true],
      [`${RULE}/read`, 'tenant', undefined],
    ]);
    const given = run(from, mine, to, { ...picked, [RULE]: 'template' });
    expect(given.rule).toEqual({ read: open, actions: to.actions });
    expect(given.units.every((u) => u.take === 'template' && !u.setBack)).toBe(true);
  });

  it('a field one side hides by its entry and the other by its tag stays hidden', () => {
    const [field] = FIELDS as [string];
    const from = {
      read: { allow: true },
      fields: { [field]: 'hidden' },
      tags: { money: 'hidden' },
    };
    const mine = { read: { allow: true }, fields: { [field]: 'hidden' } };
    const to = { read: { allow: true }, tags: { money: 'hidden' } };
    const { units, rule } = run(from, mine, to);
    expect(rule).toEqual(mine);
    expect(units.map((u) => u.unit)).toEqual([RULE, `${RULE}/tags`]);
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
