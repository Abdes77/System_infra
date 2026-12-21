// T12DS06 (docs/design/part-12.md 2.13; Q12.40; configuration.md §7.14, §7.15): a publisher
// cannot make live a role wider than their own rights, through any order of draft operations or
// any change of a field's tags. `roleDelegationIssues` is pure: these cases build stacks, apply
// draft operations with `applyOps` in every order, and compare what the check says with a model
// of the end state (every permutation) and with `covers` asked directly (200 generated sequences).
import { covers, type RoleDef } from '@erp/permissions';
import type { SchemaView } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import {
  applyOps,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigLayer,
  type ConfigStack,
  type DraftOp,
  effectiveConfig,
  expandedRoleDef,
  roleDelegationIssues,
  rolesOf,
  toSchemaView,
} from '../src/index.ts';

const id = (n: number): string => `0190f960-0000-7000-8000-${String(n).padStart(12, '0')}`;
const T1 = id(1);
/** A record type the publisher cannot read. */
const T2 = id(2);
const NAME = id(11);
/** Tagged `secret`: hidden from the publisher by their own tag rule. */
const NOTE = id(12);
/** Added by a draft, tagged `secret`. */
const X = id(13);
const T2_NAME = id(14);
const SALARY = id(15);
const DOUBLE = id(16);
/** The publisher's role. */
const P = id(21);
/** A role the draft adds. */
const R = id(22);
/** A role of the template layer. */
const S = id(23);
const en = (text: string) => ({ en: text });

const type = (typeId: string, key: string) => ({
  id: typeId,
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: en(key), pluralName: en(key), storage: 'json' },
});
const fieldBody = (typeId: string, key: string, order: number, extra: Record<string, unknown>) => ({
  typeId,
  name: en(key),
  order,
  type: 'text',
  ...extra,
});
const field = (
  fieldId: string,
  typeId: string,
  key: string,
  order: number,
  extra: Record<string, unknown> = {},
) => ({ id: fieldId, kind: 'field', key, rev: 1, body: fieldBody(typeId, key, order, extra) });
const roleBody = (body: Record<string, unknown>) => ({ name: en('role'), grants: {}, ...body });
const role = (roleId: string, key: string, body: Record<string, unknown>) => ({
  id: roleId,
  kind: 'role',
  key,
  rev: 1,
  body: roleBody(body),
});
const ALL = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
const READ = { read: { allow: true } };

/** P: everything on T1, nothing on T2, every `secret` field hidden. */
const P_BODY = { rules: { [T1]: ALL }, tagRules: { secret: 'hidden' } };
const docOf = (objects: unknown[]): ConfigDoc =>
  ({ schemaVersion: CONFIG_SCHEMA_VERSION, objects }) as unknown as ConfigDoc;
const PUBLISHED = docOf([
  type(T1, 'x_one'),
  type(T2, 'x_two'),
  field(NAME, T1, 'x_name', 1),
  field(NOTE, T1, 'x_note', 2, { tags: ['secret'] }),
  field(T2_NAME, T2, 'x_two_name', 1),
  role(P, 'x_publisher', P_BODY),
]);
const BEFORE: ConfigStack = { layers: [], doc: PUBLISHED };

const stackOf = (doc: unknown, layers: readonly ConfigLayer[] = []): ConfigStack => ({
  layers,
  doc,
});
const issuesOf = (after: ConfigStack, before: ConfigStack = BEFORE, held: string[] | null = [P]) =>
  roleDelegationIssues({ before, after, heldRoleIds: held }).map((i) => `${i.path} ${i.code}`);
const refused = (...ids: string[]) => ids.sort().map((x) => `objects.${x} exceeds_own_rights`);

/** Applies one operation; an operation `applyOps` refuses leaves the draft as it was. */
function step(doc: ConfigDoc, op: DraftOp, base: unknown = PUBLISHED, layers: ConfigLayer[] = []) {
  try {
    return applyOps({ owner: 'tenant', layers, base, doc }, [op]);
  } catch (error) {
    if (error instanceof ConfigFormatError) return doc;
    throw error;
  }
}

// ---------- every order ----------

/** R as the draft adds it: reads T1 except NOTE, and its tag rule hides every `secret` field. */
const R_NARROW = {
  rules: { [T1]: { ...READ, fields: { [NOTE]: 'hidden' } } },
  tagRules: { secret: 'hidden' },
};
/** R narrow, and reads T2 as well, which P cannot read. */
const R_WIDE_TYPE = { ...R_NARROW, rules: { ...R_NARROW.rules, [T2]: READ } };
/** R without the tag rule that hid X. */
const R_UNTAGGED = { rules: R_NARROW.rules };
/** R re-added, hiding NOTE and X by id. */
const R_BY_ID = { rules: { [T1]: { ...READ, fields: { [NOTE]: 'hidden', [X]: 'hidden' } } } };

interface Model {
  r: 'absent' | 'narrow' | 'wideType' | 'untagged' | 'byId';
  x: boolean;
  noteTagged: boolean;
}
interface NamedOp {
  name: string;
  op: DraftOp;
  /** What the operation does to the model; undefined: `applyOps` refuses it there. */
  model(m: Model): Model | undefined;
}
const OPS: NamedOp[] = [
  {
    name: 'add R narrower than P',
    op: {
      op: 'add',
      object: { id: R, kind: 'role', key: 'x_r', body: roleBody(R_NARROW) } as never,
    },
    model: (m) => (m.r === 'absent' ? { ...m, r: 'narrow' } : undefined),
  },
  {
    name: 'update R to read T2',
    op: { op: 'update', id: R, body: roleBody(R_WIDE_TYPE) as never },
    model: (m) => (m.r === 'absent' ? undefined : { ...m, r: 'wideType' }),
  },
  {
    name: 'add X tagged secret',
    op: {
      op: 'add',
      object: {
        id: X,
        kind: 'field',
        key: 'x_x',
        body: fieldBody(T1, 'x_x', 3, { tags: ['secret'] }),
      },
    } as never,
    model: (m) => (m.x ? undefined : { ...m, x: true }),
  },
  {
    name: 'remove the tag rule of R',
    op: { op: 'update', id: R, body: roleBody(R_UNTAGGED) as never },
    model: (m) => (m.r === 'absent' ? undefined : { ...m, r: 'untagged' }),
  },
  {
    name: 'untag NOTE',
    op: { op: 'update', id: NOTE, body: fieldBody(T1, 'x_note', 2, {}) as never },
    model: (m) => ({ ...m, noteTagged: false }),
  },
  {
    name: 'remove R',
    op: { op: 'remove', id: R },
    model: (m) => (m.r === 'absent' ? undefined : { ...m, r: 'absent' }),
  },
  {
    name: 're-add R',
    op: {
      op: 'add',
      object: { id: R, kind: 'role', key: 'x_r', body: roleBody(R_BY_ID) } as never,
    },
    model: (m) => (m.r === 'absent' ? { ...m, r: 'byId' } : undefined),
  },
];

/**
 * What the end state must give, by design 2.13: P that reads NOTE again exceeds P as published;
 * R that reads T2 exceeds P, and R without its tag rule reads X, which P's tag rule hides.
 */
function expected(m: Model): string[] {
  const ids: string[] = [];
  if (!m.noteTagged) ids.push(P);
  if (m.r === 'wideType' || (m.r === 'untagged' && m.x)) ids.push(R);
  return refused(...ids);
}

function* permutations<T>(items: readonly T[]): Generator<T[]> {
  if (items.length <= 1) {
    yield [...items];
    return;
  }
  for (let i = 0; i < items.length; i++) {
    const rest = [...items.slice(0, i), ...items.slice(i + 1)];
    for (const tail of permutations(rest)) yield [items[i] as T, ...tail];
  }
}

describe('every order of draft operations', () => {
  it('refuses every end state wider than the publisher and accepts every other', () => {
    // Every order of the seven operations; the state after each prefix of an order is an end
    // state too (every order of every subset), so narrower end states are judged as well.
    const checked = new Map<string, string[]>();
    // `applyOps` is a pure function of the draft and the operation, so each (draft, operation)
    // pair is applied once and every order walks the transitions it found (35,280 steps over a
    // few dozen drafts): the test stays fast under a loaded `pnpm verify`.
    // One object per distinct draft (`canonical`), so a refused operation is `after === doc`.
    const keyOf = new WeakMap<object, string>();
    const canonical = new Map<string, ConfigDoc>();
    keyOf.set(PUBLISHED, JSON.stringify(PUBLISHED));
    canonical.set(JSON.stringify(PUBLISHED), PUBLISHED);
    const transitions = new Map<string, ConfigDoc>();
    let orders = 0;
    let wider = 0;
    let narrower = 0;
    for (const order of permutations(OPS.map((o, index) => ({ ...o, index })))) {
      let doc = PUBLISHED;
      let model: Model = { r: 'absent', x: false, noteTagged: true };
      const tried: string[] = [];
      for (const { name, op, model: next, index } of order) {
        const docKey = keyOf.get(doc) as string;
        const transition = `${docKey}|${index}`;
        let after = transitions.get(transition);
        if (after === undefined) {
          after = step(doc, op);
          if (after !== doc) {
            const afterKey = JSON.stringify(after);
            const known = canonical.get(afterKey);
            if (known === undefined) {
              canonical.set(afterKey, after);
              keyOf.set(after, afterKey);
            } else after = known;
          }
          transitions.set(transition, after);
        }
        const m = next(model);
        tried.push(name);
        // The model and `applyOps` agree on which operations apply.
        if ((after !== doc) !== (m !== undefined)) {
          expect(after !== doc, tried.join(' > ')).toBe(m !== undefined);
        }
        if (m === undefined) continue;
        model = m;
        doc = after;
        const key = keyOf.get(doc) as string;
        let got = checked.get(key);
        if (got === undefined) {
          got = issuesOf(stackOf(doc));
          checked.set(key, got);
        }
        const want = expected(model);
        if (got.length !== want.length || got.some((x, i) => x !== want[i])) {
          expect(got, tried.join(' > ')).toEqual(want);
        }
        if (want.length > 0) wider += 1;
        else narrower += 1;
      }
      orders += 1;
    }
    expect(orders).toBe(5040);
    // Both outcomes occur, and many end states were judged.
    expect(wider).toBeGreaterThan(0);
    expect(narrower).toBeGreaterThan(0);
    expect(checked.size).toBeGreaterThan(10);
  });
});

// ---------- single routes ----------

describe('roleDelegationIssues', () => {
  const withObjects = (...objects: unknown[]) =>
    stackOf(docOf([...(PUBLISHED.objects as unknown[]), ...objects]));

  it('accepts an unchanged configuration and a covered new role', () => {
    expect(issuesOf(BEFORE)).toEqual([]);
    expect(issuesOf(withObjects(role(R, 'x_r', R_NARROW)))).toEqual([]);
  });

  it('refuses a new role that reads a type, a field or a grant the publisher lacks', () => {
    expect(issuesOf(withObjects(role(R, 'x_r', R_WIDE_TYPE)))).toEqual(refused(R));
    expect(issuesOf(withObjects(role(R, 'x_r', { rules: { [T1]: READ } })))).toEqual(refused(R));
    expect(
      issuesOf(withObjects(role(R, 'x_r', { ...R_NARROW, grants: { manageMembers: true } }))),
    ).toEqual(refused(R));
  });

  it("refuses widening the publisher's own role, accepts narrowing it", () => {
    const own = (body: Record<string, unknown>) =>
      stackOf(
        docOf([
          ...(PUBLISHED.objects as unknown[]).filter((o) => (o as { id: string }).id !== P),
          role(P, 'x_publisher', body),
        ]),
      );
    expect(issuesOf(own({ ...P_BODY, rules: { [T1]: ALL, [T2]: READ } }))).toEqual(refused(P));
    expect(issuesOf(own({ rules: { [T1]: ALL } }))).toEqual(refused(P));
    expect(issuesOf(own({ rules: { [T1]: READ }, tagRules: { secret: 'hidden' } }))).toEqual([]);
  });

  it('refuses every changed role without a principal; a removed role is not checked', () => {
    expect(issuesOf(withObjects(role(R, 'x_r', R_NARROW)), BEFORE, null)).toEqual(refused(R));
    expect(issuesOf(BEFORE, BEFORE, null)).toEqual([]);
    const withR = withObjects(role(R, 'x_r', R_WIDE_TYPE));
    expect(issuesOf(BEFORE, withR)).toEqual([]);
  });

  it('judges a role the publisher does not hold, or holds gone, as uncovered', () => {
    expect(issuesOf(withObjects(role(R, 'x_r', R_NARROW)), BEFORE, [])).toEqual(refused(R));
    expect(issuesOf(withObjects(role(R, 'x_r', R_NARROW)), BEFORE, [id(99)])).toEqual(refused(R));
  });

  it("adding a tag the publisher's rule hides narrows nobody's view of the check", () => {
    // NAME gets `secret`: P (hiding it now) is changed but covered by itself with the union.
    const tagged = stackOf(
      docOf(
        (PUBLISHED.objects as { id: string }[]).map((o) =>
          o.id === NAME ? field(NAME, T1, 'x_name', 1, { tags: ['secret'] }) : o,
        ),
      ),
    );
    expect(issuesOf(tagged)).toEqual([]);
    // A role that reads NAME, added with the tag added: NAME was visible to P before, but the
    // union hides it, so the role reading it is refused (fail closed).
    const both = stackOf(
      docOf([
        ...(tagged.doc as ConfigDoc).objects,
        role(R, 'x_r', { rules: { [T1]: { ...READ, fields: { [NOTE]: 'hidden' } } } }),
      ]),
    );
    expect(issuesOf(both)).toEqual(refused(R));
  });

  // Review (T12DS06): the builder's "New record type" gives the roles that may customize all four
  // actions on the type it adds, in the same draft.
  describe('a record type the write creates', () => {
    const T3 = id(3);
    const PIN = id(18);
    const grants = { 'config.edit.data': true };
    const publisher = (body: Record<string, unknown>) =>
      docOf([
        ...(PUBLISHED.objects as unknown[]).filter((o) => (o as { id: string }).id !== P),
        role(P, 'x_publisher', body),
      ]);
    const from = stackOf(publisher({ ...P_BODY, grants }));
    const onNew = { ...P_BODY, grants, rules: { ...P_BODY.rules, [T3]: ALL } };
    const to = (body: Record<string, unknown>, ...objects: unknown[]) =>
      stackOf(
        docOf([
          ...publisher(body).objects,
          type(T3, 'x_three'),
          field(PIN, T3, 'x_pin', 1, { tags: ['secret'] }),
          ...objects,
        ]),
      );
    const judged = (after: ConfigStack, newTypeIds?: string[], before = from) =>
      roleDelegationIssues({ before, after, heldRoleIds: [P], newTypeIds }).map((i) => i.path);

    it('is open to a publisher who may edit record types, only when named as new', () => {
      expect(judged(to(onNew), [T3])).toEqual([]);
      expect(judged(to(onNew))).toEqual([`objects.${P}`]);
      // Without `config.edit.data` the publisher creates no type.
      const plain = stackOf(publisher(P_BODY));
      expect(judged(to({ ...onNew, grants: {} }), [T3], plain)).toEqual([`objects.${P}`]);
      expect(roleDelegationIssues({ before: from, after: to(onNew), heldRoleIds: null })).toEqual([
        { path: `objects.${P}`, code: 'exceeds_own_rights' },
      ]);
    });

    it("opens nothing else: another type, a grant, a field the publisher's tag rule hides", () => {
      const withRole = (body: Record<string, unknown>) =>
        judged(to(onNew, role(R, 'x_r', body)), [T3]);
      const hidden = { tagRules: { secret: 'hidden' } };
      expect(withRole({ ...hidden, rules: { [T3]: ALL } })).toEqual([]);
      expect(withRole({ rules: { [T3]: ALL } })).toEqual([`objects.${R}`]);
      expect(withRole({ ...hidden, rules: { [T3]: ALL, [T2]: READ } })).toEqual([`objects.${R}`]);
      expect(
        withRole({ ...hidden, rules: { [T3]: ALL }, grants: { manageMembers: true } }),
      ).toEqual([`objects.${R}`]);
    });

    it('a type live before, or stored in a table of its own, is never new', () => {
      const wide = to({ ...onNew, rules: { ...onNew.rules, [T2]: READ } });
      expect(judged(wide, [T2, T3])).toEqual([`objects.${P}`]);
      const doc = to(onNew).doc as ConfigDoc;
      const table = stackOf(
        docOf(
          doc.objects.map((o) =>
            o.id === T3 ? { ...o, body: { ...o.body, storage: 'table', table: 'rt_x' } } : o,
          ),
        ),
      );
      expect(judged(table, [T3])).toEqual([`objects.${P}`]);
    });
  });

  it('a computed field over a hidden field keeps its tags through the union', () => {
    const computed = (formula: string) =>
      docOf([
        ...(PUBLISHED.objects as unknown[]),
        field(SALARY, T1, 'x_salary', 3, { type: 'number', tags: ['secret'] }),
        field(DOUBLE, T1, 'x_double', 4, { type: 'number', computed: { formula } }),
      ]);
    const before = stackOf(computed('x_salary * 2'));
    // The formula no longer reads the salary: P would read DOUBLE, which its tag rule hid.
    expect(issuesOf(stackOf(computed('2')), before)).toEqual(refused(P));
    expect(issuesOf(before, before)).toEqual([]);
  });

  describe('a role of the template layer', () => {
    const layer: ConfigLayer = {
      templateId: id(90),
      version: 1,
      doc: docOf([
        role(S, 'shared', { rules: { [T1]: READ, [T2]: READ } }),
        role(id(24), 'narrow', { rules: { [T1]: { ...READ, fields: { [NOTE]: 'hidden' } } } }),
      ]),
    };
    const tombstone = {
      id: S,
      kind: 'role',
      key: 'shared',
      rev: 1,
      base: { layer: id(90), rev: 1 },
      removed: true,
    };
    const tenantDoc = docOf([...(PUBLISHED.objects as unknown[]), tombstone]);
    const before = stackOf(tenantDoc, [layer]);

    it('a wider role restored from the layer below is refused', () => {
      const restored = step(tenantDoc, { op: 'restore', id: S }, tenantDoc, [layer]);
      expect(restored).not.toBe(tenantDoc);
      expect(issuesOf(stackOf(restored, [layer]), before)).toEqual(refused(S));
    });

    it('an override of a template role is judged by its body', () => {
      const narrow = id(24);
      const wider = step(
        tenantDoc,
        { op: 'update', id: narrow, body: roleBody({ rules: { [T1]: READ } }) as never },
        tenantDoc,
        [layer],
      );
      expect(issuesOf(stackOf(wider, [layer]), before)).toEqual(refused(narrow));
      const narrower = step(
        tenantDoc,
        {
          op: 'update',
          id: narrow,
          body: roleBody({
            rules: {
              [T1]: { read: { allow: true }, fields: { [NOTE]: 'hidden', [NAME]: 'hidden' } },
            },
          }) as never,
        },
        tenantDoc,
        [layer],
      );
      expect(issuesOf(stackOf(narrower, [layer]), before)).toEqual([]);
    });

    // Review (T12DS06): storage 2 keeps an override of a template object as a patch entry; the
    // check reads the body the patch makes live, so widening a template role by a patch, or
    // unsetting its tag rule, is refused as an override with a whole body is.
    it('a patch entry over a template role is judged by the body it makes live', () => {
      const taggedLayer: ConfigLayer = {
        ...layer,
        doc: docOf([
          ...(layer.doc as ConfigDoc).objects,
          role(id(26), 'tagged', { rules: { [T1]: READ }, tagRules: { secret: 'hidden' } }),
        ]),
      };
      const patched = (entryId: string, patch: Record<string, unknown>) =>
        stackOf(
          docOf([
            ...(tenantDoc.objects as unknown[]),
            { id: entryId, kind: 'role', key: 'x', rev: 1, base: { layer: id(90), rev: 1 }, patch },
          ]),
          [taggedLayer],
        );
      const from = stackOf(tenantDoc, [taggedLayer]);
      const narrow = id(24);
      const patchedNarrow = patched(narrow, { set: { [`/rules/${T2}`]: READ } });
      const live = effectiveConfig(patchedNarrow).objects.find((o) => o.id === narrow);
      expect((live?.body as { rules?: Record<string, unknown> } | undefined)?.rules?.[T2]).toEqual(
        READ,
      );
      expect(issuesOf(patchedNarrow, from)).toEqual(refused(narrow));
      // The template's tagged role reads NOTE once its tag rule is unset by a patch.
      const untagged = patched(id(26), { unset: ['/tagRules'] });
      expect(issuesOf(untagged, from)).toEqual(refused(id(26)));
      // A patch that only renames the role changes nothing the check judges.
      expect(issuesOf(patched(id(26), { set: { '/name/en': 'renamed' } }), from)).toEqual([]);
    });
  });
});

// ---------- generated sequences, against `covers` ----------

/** mulberry32: a small seeded generator, so every run makes the same sequences. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const canonical = (x: unknown): string =>
  JSON.stringify(x, (_k, v) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, v[k]]),
        )
      : v,
  );

/** Each field with the union of its tags in both schemas, built field by field. */
function mergedSchema(a: SchemaView, b: SchemaView): SchemaView {
  const types = new Map<string, Map<string, Set<string>>>();
  for (const t of [...a.types, ...b.types]) {
    const fields = types.get(t.id) ?? new Map<string, Set<string>>();
    for (const f of t.fields) {
      const tags = fields.get(f.id) ?? new Set<string>();
      for (const tag of f.tags ?? []) tags.add(tag);
      fields.set(f.id, tags);
    }
    types.set(t.id, fields);
  }
  return {
    types: [...types].map(([typeId, fields]) => ({
      id: typeId,
      key: typeId,
      storage: 'json',
      fields: [...fields].map(([fieldId, tags]) => ({
        id: fieldId,
        key: fieldId,
        type: 'text',
        ...(tags.size > 0 ? { tags: [...tags].sort() } : {}),
      })),
    })) as SchemaView['types'],
  };
}

/** The oracle: each live role of `after` new or changed, judged by `covers` asked directly. */
function oracle(before: ConfigStack, after: ConfigStack, held: string[]): string[] {
  const was = effectiveConfig(before);
  const now = effectiveConfig(after);
  const schema = mergedSchema(toSchemaView(was), toSchemaView(now));
  const actor: RoleDef[] = rolesOf(was, held, () => schema);
  const ids = [...new Set(now.objects.filter((o) => o.kind === 'role').map((o) => o.id))].sort();
  return refused(
    ...ids.filter((roleId) => {
      const target = expandedRoleDef(now, roleId) as RoleDef;
      const prior = expandedRoleDef(was, roleId);
      if (prior !== undefined && canonical(prior) === canonical(target)) return false;
      return !covers(actor, target).ok;
    }),
  );
}

describe('200 generated sequences', () => {
  const rand = seeded(0x12d506);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(rand() * items.length)] as T;
  const FIELD_IDS = [NAME, NOTE, X, id(17), T2_NAME];
  const TAGS = ['secret', 'pii'];
  const ROLE_IDS = [P, R, id(25)];

  const tags = (): string[] => TAGS.filter(() => rand() < 0.4);
  const typeRule = (typeId: string): Record<string, unknown> => {
    const rule: Record<string, unknown> = {};
    for (const action of ['read', 'create', 'update', 'delete']) {
      if (rand() < (action === 'read' ? 0.85 : 0.3)) rule[action] = { allow: true };
    }
    if (rand() < 0.5) {
      rule.fields = Object.fromEntries(
        FIELD_IDS.filter(() => rand() < 0.3).map((f) => [f, pick(['hidden', 'readonly'])]),
      );
    }
    if (rand() < 0.25)
      rule.tags = Object.fromEntries(tags().map((t) => [t, pick(['hidden', 'readonly'])]));
    void typeId;
    return rule;
  };
  const randomRole = (): Record<string, unknown> => {
    const rules: Record<string, unknown> = { [T1]: typeRule(T1) };
    if (rand() < 0.2) rules[T2] = typeRule(T2);
    const body: Record<string, unknown> = { rules };
    if (rand() < 0.6)
      body.tagRules = Object.fromEntries(tags().map((t) => [t, pick(['hidden', 'readonly'])]));
    if (rand() < 0.1) body.grants = { manageMembers: true };
    return body;
  };
  const fieldOp = (doc: ConfigDoc): DraftOp => {
    const fieldId = pick([NAME, NOTE, X, id(17)]);
    const exists = doc.objects.some((o) => o.id === fieldId);
    const order = FIELD_IDS.indexOf(fieldId) + 1;
    const body = fieldBody(T1, `x_f${order}`, order, { tags: tags() });
    if (!exists)
      return {
        op: 'add',
        object: { id: fieldId, kind: 'field', key: `x_f${order}`, body } as never,
      };
    return { op: 'update', id: fieldId, body: body as never };
  };
  const roleOp = (doc: ConfigDoc): DraftOp => {
    const roleId = pick(ROLE_IDS);
    const exists = doc.objects.some((o) => o.id === roleId);
    if (exists && rand() < 0.2) return { op: 'remove', id: roleId };
    const body = roleBody(randomRole());
    if (!exists)
      return {
        op: 'add',
        object: { id: roleId, kind: 'role', key: `x_${roleId.slice(-2)}`, body } as never,
      };
    return { op: 'update', id: roleId, body: body as never };
  };

  it('agree with covers', () => {
    let refusedCount = 0;
    let acceptedChanged = 0;
    for (let n = 0; n < 200; n++) {
      // A published stack of its own: P is random, and so are the tags of the fields.
      let published = PUBLISHED;
      for (let i = 0; i < 3; i++) published = step(published, fieldOp(published), published);
      published = step(
        published,
        { op: 'update', id: P, body: roleBody(randomRole()) as never },
        published,
      );
      const before = stackOf(published);
      let doc = published;
      const length = 1 + Math.floor(rand() * 8);
      for (let i = 0; i < length; i++) {
        doc = step(doc, rand() < 0.4 ? fieldOp(doc) : roleOp(doc), published);
      }
      const after = stackOf(doc);
      const got = issuesOf(after, before);
      expect(got, `sequence ${n}`).toEqual(oracle(before, after, [P]));
      if (got.length > 0) refusedCount += 1;
      else if (JSON.stringify(doc) !== JSON.stringify(published)) acceptedChanged += 1;
    }
    expect(refusedCount).toBeGreaterThan(20);
    expect(acceptedChanged).toBeGreaterThan(5);
  });
});
