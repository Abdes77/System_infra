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

  it('refuses every changed or removed role without a principal', () => {
    expect(issuesOf(withObjects(role(R, 'x_r', R_NARROW)), BEFORE, null)).toEqual(refused(R));
    expect(issuesOf(BEFORE, BEFORE, null)).toEqual([]);
    expect(issuesOf(BEFORE, withObjects(role(R, 'x_r', R_NARROW)), null)).toEqual(refused(R));
  });

  // T12D repair, finding 2: what a role gave before counts as well as what it gives after.
  it('refuses stripping or removing a role wider than the publisher, accepts a covered one', () => {
    const wide = withObjects(role(R, 'x_r', R_WIDE_TYPE));
    const narrow = withObjects(role(R, 'x_r', R_NARROW));
    const empty = withObjects(role(R, 'x_r', { rules: {} }));
    expect(issuesOf(BEFORE, wide)).toEqual(refused(R));
    expect(issuesOf(narrow, wide)).toEqual(refused(R));
    expect(issuesOf(empty, wide)).toEqual(refused(R));
    const manager = withObjects(role(R, 'x_r', { grants: { manageMembers: true }, rules: {} }));
    expect(issuesOf(empty, manager)).toEqual(refused(R));
    expect(issuesOf(BEFORE, narrow)).toEqual([]);
    expect(issuesOf(empty, narrow)).toEqual([]);
    // Whoever holds the role covers it.
    expect(issuesOf(BEFORE, wide, [P, R])).toEqual([]);
    expect(issuesOf(empty, wide, [P, R])).toEqual([]);
  });

  it('a tag that hides a field from a role wider than the publisher strips it', () => {
    const wide = { rules: { [T1]: READ, [T2]: READ }, tagRules: { pii: 'hidden' } };
    const at = (tags?: string[]) =>
      stackOf(
        docOf([
          ...(PUBLISHED.objects as { id: string }[]).filter((o) => o.id !== T2_NAME),
          field(T2_NAME, T2, 'x_two_name', 1, tags ? { tags } : {}),
          role(R, 'x_r', wide),
        ]),
      );
    expect(issuesOf(at(['pii']), at())).toEqual(refused(R));
    expect(issuesOf(at(['pii']), at(), [P, R])).toEqual([]);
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

// ---------- a condition over a field whose value the write changes (T12D repair, finding 1) ----------

describe('a role whose condition names a field with another formula', () => {
  const REGION = id(31);
  const AREA = id(32);
  const INPUT = id(33);
  const LINK = id(34);
  const REGION_2 = id(35);
  /** A link of T1 to itself. */
  const SELF = id(36);
  const north = (fieldId: string) => ({
    v: 1,
    root: { op: 'eq', left: { field: fieldId }, right: { value: 'north' } },
  });
  const when = (fieldId: string) => ({ allow: true, when: north(fieldId) });
  /** T1 with `region` and `input` plain, `area` computed from `input`; T2 with a link to T1. */
  const world = (body: Record<string, unknown>, over: Record<string, unknown[]> = {}) => {
    const objects: { id: string }[] = [
      type(T1, 'x_one'),
      type(T2, 'x_two'),
      field(REGION, T1, 'x_region', 1),
      field(INPUT, T1, 'x_input', 2),
      field(AREA, T1, 'x_area', 3, { computed: { formula: 'x_input' } }),
      field(SELF, T1, 'x_self', 4, { type: 'reference', targetTypeId: T1 }),
      field(T2_NAME, T2, 'x_two_name', 1),
      field(LINK, T2, 'x_link', 2, { type: 'reference', targetTypeId: T1 }),
      role(P, 'x_publisher', { grants: { 'config.edit.data': true }, ...body }),
    ];
    return stackOf(docOf(objects.flatMap((o) => (over[o.id] ?? [o]) as { id: string }[])));
  };
  const north1 = { computed: { formula: '"north"' } };
  const regionComputed = { [REGION]: [field(REGION, T1, 'x_region', 1, north1)] };
  const inputComputed = { [INPUT]: [field(INPUT, T1, 'x_input', 2, north1)] };
  const change = (body: Record<string, unknown>, over: Record<string, unknown[]>, held = [P]) =>
    issuesOf(world(body, over), world(body), held);

  it('is refused when the plain field becomes computed, or its formula changes', () => {
    const own = { rules: { [T1]: { read: when(REGION) } } };
    expect(change(own, regionComputed)).toEqual(refused(P));
    const area = { rules: { [T1]: { read: when(AREA) } } };
    const formula = { [AREA]: [field(AREA, T1, 'x_area', 3, north1)] };
    expect(change(area, formula)).toEqual(refused(P));
    // A computed field that becomes a plain one.
    expect(issuesOf(world(own), world(own, regionComputed))).toEqual(refused(P));
    // Nested in `and`, `not` and with the operands the other way round.
    const nested = {
      v: 1,
      root: {
        op: 'and',
        args: [
          { op: 'not', arg: { op: 'empty', arg: { field: REGION } } },
          { op: 'not', arg: { op: 'empty', arg: { field: T2_NAME } } },
        ],
      },
    };
    expect(
      change({ rules: { [T1]: { read: { allow: true, when: nested } } } }, regionComputed),
    ).toEqual(refused(P));
  });

  it('is refused when what the formula reads changes, at any depth or by another field of its key', () => {
    const area = { rules: { [T1]: { read: when(AREA) } } };
    expect(change(area, inputComputed)).toEqual(refused(P));
    // The formula text stays; the field it names goes and another one takes its key.
    const taken = { [INPUT]: [field(REGION_2, T1, 'x_input', 2)] };
    expect(change(area, taken)).toEqual(refused(P));
  });

  it('is refused for a role the publisher does not hold, and without a principal', () => {
    const own = { rules: { [T1]: { read: when(REGION) } } };
    const other = role(R, 'x_r', { rules: { [T1]: { read: when(REGION) } } });
    const at = (over: Record<string, unknown[]>, body: Record<string, unknown>) =>
      world(body, { ...over, [T2]: [type(T2, 'x_two'), other] });
    expect(issuesOf(at(regionComputed, own), at({}, own))).toEqual(refused(P, R));
    expect(issuesOf(at(regionComputed, own), at({}, own), null)).toEqual(refused(P, R));
    // Whoever reads every record may change the formula.
    const all = { rules: { [T1]: { ...READ, actions: { export: { allow: true } } } } };
    expect(issuesOf(at(regionComputed, all), at({}, all))).toEqual([]);
  });

  it('is judged per action: each of the four, export and every other named action', () => {
    const on = (rule: Record<string, unknown>) => change({ rules: { [T1]: rule } }, regionComputed);
    const yes = { allow: true };
    expect(on({ read: yes })).toEqual([]);
    for (const action of ['create', 'update', 'delete']) {
      expect(on({ read: yes, [action]: when(REGION) }), action).toEqual(refused(P));
    }
    expect(on({ read: yes, actions: { export: when(REGION) } })).toEqual(refused(P));
    expect(on({ read: yes, actions: { approve: when(REGION) } })).toEqual(refused(P));
    // A rule that does not allow gives nothing.
    expect(on({ read: yes, update: { allow: false, when: north(REGION) } })).toEqual([]);
  });

  it('is refused for a rule through a link to a type whose read condition names the field', () => {
    const linked = {
      rules: {
        [T1]: { read: when(REGION) },
        [T2]: { read: { allow: true, via: [{ field: LINK }] } },
      },
    };
    expect(change(linked, regionComputed)).toEqual(refused(P));
    // The type read through the link is open to the publisher, the linking one is not.
    const other = role(R, 'x_r', linked);
    const own = { rules: { [T1]: READ } };
    const at = (over: Record<string, unknown[]>, body: Record<string, unknown>) =>
      world(body, { ...over, [T2]: [type(T2, 'x_two'), other] });
    expect(issuesOf(at(regionComputed, own), at({}, own))).toEqual(refused(R));
    const both = { rules: { [T1]: READ, [T2]: READ } };
    expect(issuesOf(at(regionComputed, both), at({}, both))).toEqual([]);
  });

  // Repairs 17 of chain E.
  it('is refused for a link that asks to update the linked record, whose update condition names the field', () => {
    const linked = {
      rules: {
        [T1]: { read: { allow: true }, update: when(REGION) },
        [T2]: { read: { allow: true, via: [{ field: LINK, action: 'update' }] } },
      },
    };
    const at = (over: Record<string, unknown[]>, body: Record<string, unknown>) =>
      world(body, { ...over, [T2]: [type(T2, 'x_two'), role(R, 'x_r', linked)] });
    const own = { rules: { [T1]: ALL } };
    expect(issuesOf(at(regionComputed, own), at({}, own))).toEqual(refused(R));
    const both = { rules: { [T1]: ALL, [T2]: READ } };
    expect(issuesOf(at(regionComputed, both), at({}, both))).toEqual([]);
  });

  describe('a role that reads through a link to a type another role opens wider', () => {
    /** S reads T2 through its link to T1; R is what the write changes. */
    const via = (action?: string) => ({
      [T2]: { read: { allow: true, via: [{ field: LINK, ...(action ? { action } : {}) }] } },
    });
    const at = (
      rules: Record<string, unknown> | null,
      own: Record<string, unknown>,
      follows: Record<string, unknown> = via(),
    ) =>
      world(own, {
        [T2]: [
          type(T2, 'x_two'),
          role(S, 'x_s', { rules: follows }),
          ...(rules === null ? [] : [role(R, 'x_r', { rules })]),
        ],
      });
    const own = { rules: { [T1]: ALL } };
    const both = { rules: { [T1]: ALL, [T2]: READ } };
    const change = (
      from: Record<string, unknown> | null,
      to: Record<string, unknown> | null,
      by: Record<string, unknown> = own,
      follows?: Record<string, unknown>,
      unheldRoleIds?: string[],
    ) =>
      roleDelegationIssues({
        before: at(from, by, follows),
        after: at(to, by, follows),
        heldRoleIds: [P],
        unheldRoleIds,
      }).map((i) => `${i.path} ${i.code}`);

    it('is judged when the condition goes, changes, or a rule comes', () => {
      expect(change({ [T1]: { read: when(REGION) } }, { [T1]: READ })).toEqual(refused(S));
      expect(change({ [T1]: { read: when(REGION) } }, { [T1]: { read: when(INPUT) } })).toEqual(
        refused(S),
      );
      expect(change({}, { [T1]: READ })).toEqual(refused(S));
      expect(
        change({ [T1]: READ }, { [T1]: { ...READ, update: { allow: true } } }, own, via('update')),
      ).toEqual(refused(S));
    });

    it('is not judged when nothing opens, or by who reads every record of its type', () => {
      expect(change({ [T1]: READ }, { [T1]: { read: when(REGION) } })).toEqual([]);
      expect(change({ [T1]: READ }, { [T1]: {} })).toEqual([]);
      expect(change({ [T1]: READ }, null)).toEqual([]);
      expect(change({ [T1]: READ }, { [T1]: { ...READ, delete: { allow: true } } })).toEqual([]);
      expect(change({ [T1]: { read: when(REGION) } }, { [T1]: READ }, both)).toEqual([]);
    });

    it('a rule with links of its own gives a link nothing, until they go', () => {
      const back = { [T1]: { read: { ...when(REGION), via: [{ field: SELF }] } } };
      const plain = { [T1]: { read: when(REGION) } };
      const bare = { [T1]: { read: { allow: true, via: [{ field: SELF }] } } };
      const none = { [T1]: { read: { allow: false } } };
      expect(change(back, plain)).toEqual(refused(S));
      expect(change(bare, { [T1]: READ })).toEqual(refused(S));
      expect(change(plain, back)).toEqual([]);
      expect(change(none, back)).toEqual([]);
      expect(change(none, bare)).toEqual([]);
    });

    it('the update rule counts for a link that asks it only', () => {
      const updates = { [T1]: { ...READ, update: { allow: true } } };
      expect(change({ [T1]: READ }, updates)).toEqual([]);
      expect(change({ [T1]: READ }, updates, own, via('update'))).toEqual(refused(S));
    });

    it('a tag or a named action called `via` is no link', () => {
      const named = {
        [T1]: {
          read: when(REGION),
          tags: { via: 'hidden', when: 'hidden' },
          actions: { via: { allow: true }, approve: { allow: true } },
        },
      };
      const all = {
        rules: { [T1]: { ...ALL, actions: named[T1]?.actions }, [T2]: READ },
      };
      expect(change(named, { [T1]: READ }, all)).toEqual([]);
      const ones = { rules: { [T1]: all.rules[T1] } };
      expect(change(named, { [T1]: { read: when(INPUT) } }, ones)).toEqual(refused(S));
    });

    it('a role that arrives for other people counts whole', () => {
      const at2 = (audience: string | undefined) =>
        world(own, {
          [T2]: [
            type(T2, 'x_two'),
            role(S, 'x_s', { rules: via() }),
            role(R, 'x_r', { rules: { [T1]: READ }, ...(audience ? { audience } : {}) }),
          ],
        });
      expect(issuesOf(at2(undefined), at2('portal'))).toEqual(refused(S));
    });

    it('the role that opens it is named alone when it is refused itself', () => {
      const none = { rules: { [T1]: { update: { allow: true } } } };
      expect(change({}, { [T1]: READ }, none)).toEqual(refused(R));
    });

    it('a new role counts unless the caller proves that nobody has its id', () => {
      expect(change(null, { [T1]: READ })).toEqual(refused(S));
      expect(change(null, { [T1]: READ }, own, undefined, [R])).toEqual([]);
      // Only a role that arrives can be without holders.
      expect(change({}, { [T1]: READ }, own, undefined, [R])).toEqual(refused(S));
    });
  });

  it("counts another default, what a default reads, and the creator's unit", () => {
    const own = { rules: { [T1]: { read: when(REGION) } } };
    const starts = (formula: string) => ({
      [REGION]: [field(REGION, T1, 'x_region', 1, { defaultValue: { formula } })],
    });
    expect(change(own, starts('"north"'))).toEqual(refused(P));
    expect(issuesOf(world(own), world(own, starts('"north"')))).toEqual(refused(P));
    expect(issuesOf(world(own, starts('"south"')), world(own, starts('"north"')))).toEqual(
      refused(P),
    );
    expect(
      issuesOf(
        world(own, { ...starts('x_input'), ...inputComputed }),
        world(own, starts('x_input')),
      ),
    ).toEqual(refused(P));
    // A calculated field over one with another default.
    const area = { rules: { [T1]: { read: when(AREA) } } };
    const input = field(INPUT, T1, 'x_input', 2, { defaultValue: { formula: '"north"' } });
    expect(change(area, { [INPUT]: [input] })).toEqual(refused(P));
    expect(issuesOf(world(own, starts('"a"')), world(own, starts('"a"')))).toEqual([]);
    const unit = (extra: object) => ({
      [REGION]: [field(REGION, T1, 'x_region', 1, { type: 'orgUnit', ...extra })],
    });
    const filled = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: REGION } } } };
    // A required legal entity takes the default one.
    const entity = (extra: object) => ({
      [REGION]: [field(REGION, T1, 'x_region', 1, { type: 'legalEntity', ...extra })],
    });
    const byEntity = { rules: { [T1]: { read: { allow: true, when: filled } } } };
    expect(
      issuesOf(world(byEntity, entity({ required: true })), world(byEntity, entity({}))),
    ).toEqual(refused(P));
    const byUnit = { rules: { [T1]: { read: { allow: true, when: filled } } } };
    expect(
      issuesOf(world(byUnit, unit({ orgUnitDefault: 'creator' })), world(byUnit, unit({}))),
    ).toEqual(refused(P));
  });

  it('leaves a role alone when no field its conditions name changes', () => {
    const own = { rules: { [T1]: { read: when(REGION) } } };
    expect(change(own, inputComputed)).toEqual([]);
    const renamed = field(REGION, T1, 'x_region', 7, { name: en('Region'), indexed: true });
    expect(change(own, { [REGION]: [renamed] })).toEqual([]);
    const same = world(own, regionComputed);
    expect(issuesOf(same, same)).toEqual([]);
  });

  it('counts a field that the store starts to number', () => {
    const filled = {
      v: 1,
      root: { op: 'not', arg: { op: 'empty', arg: { field: REGION } } },
    };
    const own = { rules: { [T1]: { read: { allow: true, when: filled } } } };
    const numbered = field(REGION, T1, 'x_region', 1, { autoNumber: { prefix: 'N', digits: 3 } });
    expect(change(own, { [REGION]: [numbered] })).toEqual(refused(P));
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

/**
 * The oracle: each role new, changed or removed, its bodies on both sides judged by `covers` asked
 * directly: the one after with the tags of both sides, the one before with its own.
 */
function oracle(before: ConfigStack, after: ConfigStack, held: string[]): string[] {
  const was = effectiveConfig(before);
  const now = effectiveConfig(after);
  const schema = mergedSchema(toSchemaView(was), toSchemaView(now));
  const actor: RoleDef[] = rolesOf(was, held, () => schema);
  const actorWas: RoleDef[] = rolesOf(was, held, () => toSchemaView(was));
  const ids = [
    ...new Set([...was.objects, ...now.objects].filter((o) => o.kind === 'role').map((o) => o.id)),
  ].sort();
  return refused(
    ...ids.filter((roleId) => {
      const target = expandedRoleDef(now, roleId);
      const prior = expandedRoleDef(was, roleId);
      if (canonical(prior ?? null) === canonical(target ?? null)) return false;
      if (prior !== undefined && !covers(actorWas, prior).ok) return true;
      return target !== undefined && !covers(actor, target).ok;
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
      // Half of them have R published too, so a draft may strip or remove a role it did not add.
      if (n % 2 === 1) {
        const object = {
          id: R,
          kind: 'role',
          key: `x_${R.slice(-2)}`,
          body: roleBody(randomRole()),
        };
        published = step(published, { op: 'add', object } as never, published);
      }
      const before = stackOf(published);
      let doc = published;
      const length = 1 + Math.floor(rand() * 8);
      for (let i = 0; i < length; i++) {
        doc = step(doc, rand() < 0.4 ? fieldOp(doc) : roleOp(doc), published);
      }
      const after = stackOf(doc);
      // Nobody has two of them: what they open together is another rule (below).
      const got = roleDelegationIssues({ before, after, heldRoleIds: [P], heldTogether: [] }).map(
        (i) => `${i.path} ${i.code}`,
      );
      expect(got, `sequence ${n}`).toEqual(oracle(before, after, [P]));
      if (got.length > 0) refusedCount += 1;
      else if (JSON.stringify(doc) !== JSON.stringify(published)) acceptedChanged += 1;
    }
    expect(refusedCount).toBeGreaterThan(20);
    expect(acceptedChanged).toBeGreaterThan(5);
  });
});

// Review finding F1: a role condition over a field hidden from the publisher.
describe('a condition over what is hidden from the publisher', () => {
  const FLAG = id(30);
  const over = (fieldId: string) => ({
    v: 1,
    root: { op: 'eq', left: { field: fieldId }, right: { value: 'x' } },
  });
  /** R shows the records its condition admits, and hides the hidden fields as the publisher's role does. */
  const reading = (fieldId: string) =>
    role(R, 'x_r', {
      rules: { [T1]: { read: { allow: true, when: over(fieldId) } } },
      tagRules: { secret: 'hidden' },
    });
  const flag = (formula: string) => field(FLAG, T1, 'x_flag', 9, { computed: { formula } });

  it('is refused on the field itself and on one calculated from it', () => {
    expect(issuesOf(stackOf(docOf([...PUBLISHED.objects, reading(NOTE)])))).toEqual(refused(R));
    expect(issuesOf(stackOf(docOf([...PUBLISHED.objects, reading(NAME)])))).toEqual([]);
    // A calculated field carries the tags of what it reads; without a tag rule it is hidden by §3.10.
    const byField = { rules: { [T1]: { ...ALL, fields: { [NOTE]: 'hidden' } } } };
    const at = (...objects: unknown[]) =>
      stackOf(
        docOf([
          ...(PUBLISHED.objects as { id: string }[]).filter((o) => o.id !== P && o.id !== NOTE),
          field(NOTE, T1, 'x_note', 2),
          role(P, 'x_publisher', byField),
          ...objects,
        ]),
      );
    const r = (fieldId: string) =>
      role(R, 'x_r', {
        rules: {
          [T1]: { read: { allow: true, when: over(fieldId) }, fields: { [NOTE]: 'hidden' } },
        },
      });
    expect(issuesOf(at(flag('x_note'), r(FLAG)), at(flag('x_note')))).toEqual(refused(R));
    expect(issuesOf(at(flag('x_name'), r(FLAG)), at(flag('x_name')))).toEqual([]);
    // Published before, hidden then: a new formula in the same write does not open the condition.
    expect(issuesOf(at(flag('x_name'), r(FLAG)), at(flag('x_note')))).toEqual(refused(R));
    // Hidden by the same write only, and by nothing that changes a stored value: a default over the
    // hidden field hides its own. What the new schema hides counts for the new role.
    const plain = field(FLAG, T1, 'x_flag', 9);
    const filled = field(FLAG, T1, 'x_flag', 9, { defaultValue: { formula: 'x_note' } });
    expect(issuesOf(at(plain, r(FLAG)), at(plain))).toEqual([]);
    expect(issuesOf(at(filled, r(FLAG)), at(plain))).toEqual(refused(R));
    // The role stays as written and the write makes its condition speak of the hidden field.
    expect(issuesOf(at(flag('x_note'), r(FLAG)), at(flag('x_name'), r(FLAG)))).toEqual(refused(R));
    // An unrelated write beside it is not refused.
    const more = field(id(31), T1, 'x_more', 10);
    expect(issuesOf(at(flag('x_note'), r(FLAG), more), at(flag('x_note'), r(FLAG)))).toEqual([]);
  });
});

// ---------- where the holders of a role are ----------

describe('a role of others whose rules depend on where its holder is (permissions.md 2.15)', () => {
  const UNIT = id(31);
  const LINK = id(32);
  const inMine = {
    v: 1,
    root: { op: 'in', left: { field: UNIT }, right: [{ var: 'user.orgUnits' }] },
  };
  const placed = { read: { allow: true, when: inMine } };
  const own = { rules: { [T1]: placed } };
  const world = (
    roleRules: Record<string, unknown> | null,
    held: object = own,
    note: object = {},
  ) =>
    stackOf(
      docOf([
        type(T1, 'x_one'),
        type(T2, 'x_two'),
        field(NAME, T1, 'x_name', 1),
        field(NOTE, T1, 'x_note', 2, { tags: ['secret'], ...note }),
        field(UNIT, T1, 'x_unit', 3, { type: 'orgUnit', orgUnitDefault: 'creator' }),
        field(LINK, T2, 'x_link', 1, { type: 'reference', targetTypeId: T1 }),
        role(P, 'x_publisher', held as Record<string, unknown>),
        ...(roleRules ? [role(R, 'x_r', roleRules)] : []),
      ]),
    );
  const judged = (
    before: ConfigStack,
    after: ConfigStack,
    heldByOthers: string[] | undefined = [R],
  ): string[] =>
    roleDelegationIssues({ before, after, heldRoleIds: [P], heldByOthers }).map((i) => i.path);
  const R_PATH = [`objects.${R}`];
  const none = { rules: {} };

  it('is covered by the same rule only while nobody else has the role', () => {
    expect(judged(world(none), world(own))).toEqual(R_PATH);
    expect(judged(world(own), world(none))).toEqual(R_PATH);
    expect(judged(world(own), world(null))).toEqual(R_PATH);
    expect(judged(world(null), world(own))).toEqual(R_PATH);
    // Not told who has it: somebody does.
    expect(
      roleDelegationIssues({ before: world(none), after: world(own), heldRoleIds: [P] }),
    ).toHaveLength(1);
    for (const [before, after] of [
      [none, own],
      [own, none],
      [own, null],
      [null, own],
    ] as const) {
      expect(judged(world(before), world(after), [])).toEqual([]);
    }
  });

  it('is covered by the rule without a condition', () => {
    const all = { rules: { [T1]: ALL } };
    expect(judged(world(none, all), world(own, all))).toEqual([]);
    expect(judged(world(own, all), world(none, all))).toEqual([]);
  });

  it('judges what the write changes, not what the role had', () => {
    const mine = { rules: { [T1]: placed, [T2]: READ } };
    const more = { rules: { [T1]: placed, [T2]: READ } };
    expect(judged(world(own, mine), world(more, mine))).toEqual([]);
    expect(judged(world(more, mine), world(own, mine))).toEqual([]);
    // Another action over the same records is another rule over them.
    const both = { rules: { [T1]: { ...placed, update: placed.read } } };
    expect(judged(world(own, both), world(both, both))).toEqual(R_PATH);
    // An action that stays gives more once its type is read.
    const writes = { rules: { [T1]: { update: placed.read } } };
    const reads = { rules: { [T1]: { ...READ, update: placed.read } } };
    expect(judged(world(writes, reads), world(reads, reads))).toEqual(R_PATH);
  });

  it('judges a field that the write opens, and not one it takes away', () => {
    const tagged = { rules: { [T1]: placed }, tagRules: { secret: 'hidden' } };
    expect(judged(world(tagged), world(own))).toEqual(R_PATH);
    expect(judged(world(own), world(tagged))).toEqual([]);
    // Without its tag the field is one the role sees; gone, it is nobody's.
    const untagged = world(tagged, own, { tags: undefined });
    expect(judged(world(tagged), untagged)).toEqual(R_PATH);
    const gone = stackOf(
      docOf(
        ((world(tagged).doc as ConfigDoc).objects as { id: string }[]).filter((o) => o.id !== NOTE),
      ),
    );
    expect(judged(world(tagged), gone)).toEqual([]);
  });

  it('counts a link, which leads where the other roles of its reader read', () => {
    const follows = { rules: { [T2]: { read: { allow: true, via: [{ field: LINK }] } } } };
    const mine = { rules: { [T1]: placed, ...follows.rules } };
    expect(judged(world(none, mine), world(follows, mine))).toEqual(R_PATH);
    const all = { rules: { [T1]: placed, [T2]: READ } };
    expect(judged(world(none, all), world(follows, all))).toEqual([]);
    // No role depends on a place: the same link is the same link for all.
    const plain = { rules: { [T1]: READ, ...follows.rules } };
    expect(judged(world(none, plain), world(follows, plain))).toEqual([]);
  });

  it('asks nothing of a role that stays, whoever has it', () => {
    expect(judged(world(own), world(own))).toEqual([]);
  });
});

// ---------- a field that one role opens beside another ----------

describe('a field that a role opens beside the other roles of its holders (permissions.md 2.17)', () => {
  const KEEPS = id(33);
  const some = {
    allow: true,
    when: { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'x' } } },
  };
  const hidden = { fields: { [NOTE]: 'hidden' } };
  const mine = { rules: { [T1]: { read: some } } };
  const world = (
    opener: object | null,
    held: object = mine,
    note: object | null = {},
    marks: object = hidden,
  ) =>
    stackOf(
      docOf([
        type(T1, 'x_one'),
        field(NAME, T1, 'x_name', 1),
        ...(note ? [field(NOTE, T1, 'x_note', 2, note)] : []),
        role(P, 'x_publisher', held as Record<string, unknown>),
        role(KEEPS, 'x_keeps', { rules: { [T1]: { ...READ, ...marks } } }),
        ...(opener ? [role(R, 'x_r', opener as Record<string, unknown>)] : []),
      ]),
    );
  const shut = { rules: { [T1]: { read: some, ...hidden } } };
  const judged = (
    before: ConfigStack,
    after: ConfigStack,
    heldTogether: string[][] | undefined = [[KEEPS, R]],
  ) => roleDelegationIssues({ before, after, heldRoleIds: [P], heldByOthers: [], heldTogether });
  const NAMED = [
    {
      path: `objects.${R}`,
      code: 'exceeds_own_rights',
      message: 'field_opened',
      fieldId: NOTE,
    },
  ];

  it('is refused with the field, for a role that opens it, comes or comes back', () => {
    expect(judged(world(shut), world(mine))).toEqual(NAMED);
    expect(judged(world(null), world(mine))).toEqual(NAMED);
    // Not told who has which roles together: somebody has any two.
    expect(
      roleDelegationIssues({ before: world(shut), after: world(mine), heldRoleIds: [P] }),
    ).toEqual(NAMED);
  });

  it('is not where nobody has both, and not for who reads every record', () => {
    expect(judged(world(shut), world(mine), [])).toEqual([]);
    expect(judged(world(shut), world(mine), [[P, R]])).toEqual([]);
    const all = { rules: { [T1]: READ } };
    expect(judged(world(shut, all), world(mine, all))).toEqual([]);
  });

  it('a field that comes back was shown by nobody meanwhile, and is not named to whom it is hidden', () => {
    // Without the field no role names it; with it, the roles are what they were.
    const gone = world(mine, { rules: { [T1]: READ } }, null, {});
    const back = (held: object) => world(mine, { rules: { [T1]: held } });
    expect(judged(gone, back({ ...READ, ...hidden }))).toEqual([
      { path: `objects.${R}`, code: 'exceeds_own_rights', message: 'field_opened' },
    ]);
    expect(judged(gone, back(READ))).toEqual([]);
  });

  it('is not for closing it, for a role that stays, or for a field that goes', () => {
    expect(judged(world(mine), world(shut))).toEqual([]);
    expect(judged(world(mine), world(mine))).toEqual([]);
    expect(judged(world(shut), world(mine, mine, null))).toEqual([]);
  });
});
