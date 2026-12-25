// The formula rule of `featureIssue` (design part 7, 4.6, section 4 "Feature keys"): without
// `records.formulas` a draft operation may not add or change a field's `computed`,
// `defaultValue`, `showWhen` or number pattern, nor a record type's `rules`. Each operation is
// compared with the object before the call (a patch entry applied as the store applies it), so the
// rule cannot be avoided by splitting a change over two operations, by a `restore` or through a
// patch entry; removing a member never needs the key. First on documents built by hand, then
// through `builder.draftApply`.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addsFormula,
  FORMULAS_FEATURE,
  featureIssue,
  ROLE_APPS_FEATURE,
  THEME_FEATURE,
} from '../../src/procedures/builder.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  objectOf,
  PROBABILITY,
  type Workspace,
} from './support.ts';

// ---------- on documents built by hand ----------

const TYPE = newId();
const PLAIN = newId();
const COMPUTED = newId();
const GONE = newId();
const PATCHED = newId();
const STALE = newId();
const OWN = newId();
const ROLE = newId();

const typeBody = (rules?: unknown[]) => ({
  name: { en: 'Deal' },
  pluralName: { en: 'Deals' },
  storage: 'json',
  ...(rules === undefined ? {} : { rules }),
});
const fieldBody = (more: Record<string, unknown> = {}) => ({
  typeId: TYPE,
  type: 'number',
  name: { en: 'F' },
  order: 1,
  ...more,
});
const rule = (check: string, ruleId = RULE_A) => ({ id: ruleId, check, message: { en: 'No' } });
const RULE_A = newId();
const RULE_B = newId();
const DOUBLE = { formula: 'quantity * 2' };
const TRIPLE = { formula: 'quantity * 3' };

const LAYER = newId();
/** A template: a type with two rules, a plain field and four fields with a computed member. */
const layers = [
  {
    templateId: LAYER,
    version: 1,
    doc: {
      schemaVersion: 2,
      objects: [
        {
          id: TYPE,
          kind: 'record_type',
          key: 'deal',
          rev: 1,
          body: typeBody([rule('a > 0'), rule('b > 0', RULE_B)]),
        },
        { id: PLAIN, kind: 'field', key: 'plain', rev: 1, body: fieldBody() },
        {
          id: COMPUTED,
          kind: 'field',
          key: 'computed',
          rev: 1,
          body: fieldBody({ computed: DOUBLE }),
        },
        { id: GONE, kind: 'field', key: 'gone', rev: 1, body: fieldBody({ computed: DOUBLE }) },
        {
          id: PATCHED,
          kind: 'field',
          key: 'patched',
          rev: 1,
          body: fieldBody({ computed: DOUBLE }),
        },
        { id: STALE, kind: 'field', key: 'stale', rev: 1, body: fieldBody({ computed: DOUBLE }) },
        {
          id: ROLE,
          kind: 'role',
          key: 'reader',
          rev: 1,
          body: { name: { en: 'R' }, grants: {}, rules: {} },
        },
      ],
    },
  },
];
const base = { layer: LAYER, rev: 1 };
/**
 * The draft: a tombstone over `gone`, a patch that drops the computed member of `patched`, a patch
 * of `stale` that does not apply (the body it makes fails the format), and the tenant's own computed field.
 */
const target = {
  layers,
  doc: {
    schemaVersion: 2,
    objects: [
      { id: GONE, kind: 'field', key: 'gone', rev: 2, base, removed: true },
      { id: PATCHED, kind: 'field', key: 'patched', rev: 2, base, patch: { unset: ['/computed'] } },
      {
        id: STALE,
        kind: 'field',
        key: 'stale',
        rev: 2,
        base,
        patch: { set: { '/computed': { formula: '' } } },
      },
      {
        id: OWN,
        kind: 'field',
        key: 'x_own',
        rev: 1,
        body: fieldBody({ showWhen: { formula: 'a > 1' } }),
      },
    ],
  },
} as never;

const add = (body: unknown, kind = 'field', id = newId()) =>
  ({ op: 'add', object: { id, kind, key: `x_${id.slice(-8)}`, body } }) as never;
const update = (id: string, body: unknown) => ({ op: 'update', id, body }) as never;
const remove = (id: string) => ({ op: 'remove', id }) as never;
const restore = (id: string) => ({ op: 'restore', id }) as never;

/** Every feature the other three rules ask for, so only the formula rule can refuse. */
const OTHERS = ['builder', ROLE_APPS_FEATURE, THEME_FEATURE, 'workflows.core'];
const WITH = [...OTHERS, FORMULAS_FEATURE];
const judge = (ops: unknown[], features: readonly string[] = OTHERS) =>
  featureIssue(target, ops as never, features);

describe('featureIssue: the formula rule', () => {
  it('refuses an add with any formula member, and lets it through with the key', () => {
    const bodies = [
      fieldBody({ computed: DOUBLE }),
      fieldBody({ computed: { ...DOUBLE, stored: true } }),
      fieldBody({ defaultValue: { formula: '1' } }),
      fieldBody({ showWhen: { formula: 'a > 1' } }),
      fieldBody({ type: 'text', autoNumber: { pattern: '{####}' } }),
      fieldBody({ type: 'text', autoNumber: { dateFieldId: PLAIN } }),
      fieldBody({ type: 'text', autoNumber: { perFieldId: PLAIN } }),
    ];
    for (const body of bodies) {
      expect(judge([add(body)]), JSON.stringify(body)).toBe(0);
      expect(judge([add(body)], WITH), JSON.stringify(body)).toBeNull();
    }
    expect(judge([add(typeBody([rule('a > 0')]), 'record_type')])).toBe(0);
    expect(judge([add(typeBody([rule('a > 0')]), 'record_type')], WITH)).toBeNull();
  });

  it('lets an add without a formula member through, an empty rule list and a prefix included', () => {
    expect(judge([add(fieldBody())], [])).toBeNull();
    expect(
      judge([add(fieldBody({ type: 'text', autoNumber: { prefix: 'D-', digits: 3 } }))]),
    ).toBeNull();
    expect(judge([add(typeBody([]), 'record_type')])).toBeNull();
    expect(judge([add(typeBody(), 'record_type')])).toBeNull();
    // `rules` of a role are its permission rules, not formulas.
    const roleBody = {
      name: { en: 'R' },
      grants: {},
      rules: { [TYPE]: { read: { allow: true } } },
    };
    expect(judge([add(roleBody, 'role'), update(ROLE, roleBody)])).toBeNull();
  });

  it('names the index of the first refused operation', () => {
    const ok = add(fieldBody());
    expect(judge([ok, ok, add(fieldBody({ computed: DOUBLE }))])).toBe(2);
    expect(judge([ok, update(COMPUTED, fieldBody({ computed: TRIPLE })), ok])).toBe(1);
  });

  it('passes an update that keeps an existing member as it is, and one that removes it', () => {
    // A template field: its computed member is kept while the name changes.
    expect(
      judge([update(COMPUTED, fieldBody({ computed: DOUBLE, name: { en: 'New' } }))]),
    ).toBeNull();
    expect(judge([update(COMPUTED, fieldBody())])).toBeNull();
    // The tenant's own field.
    expect(
      judge([update(OWN, fieldBody({ showWhen: { formula: 'a > 1' }, order: 9 }))]),
    ).toBeNull();
    expect(judge([update(OWN, fieldBody())])).toBeNull();
    // A rule removed, the rules reordered, all rules removed.
    expect(judge([update(TYPE, typeBody([rule('a > 0')]))])).toBeNull();
    expect(judge([update(TYPE, typeBody([rule('b > 0', RULE_B), rule('a > 0')]))])).toBeNull();
    expect(judge([update(TYPE, typeBody())])).toBeNull();
    expect(judge([remove(COMPUTED), remove(OWN), remove(TYPE)], [])).toBeNull();
  });

  it('refuses an update that changes or adds a member', () => {
    expect(judge([update(COMPUTED, fieldBody({ computed: TRIPLE }))])).toBe(0);
    expect(judge([update(COMPUTED, fieldBody({ computed: { ...DOUBLE, stored: true } }))])).toBe(0);
    expect(
      judge([update(COMPUTED, fieldBody({ computed: DOUBLE, defaultValue: { formula: '1' } }))]),
    ).toBe(0);
    expect(judge([update(PLAIN, fieldBody({ showWhen: { formula: 'a > 1' } }))])).toBe(0);
    expect(
      judge([update(PLAIN, fieldBody({ type: 'text', autoNumber: { pattern: '{##}' } }))]),
    ).toBe(0);
    expect(judge([update(OWN, fieldBody({ showWhen: { formula: 'a > 2' } }))])).toBe(0);
    expect(judge([update(TYPE, typeBody([rule('a > 0'), rule('c > 0', newId())]))])).toBe(0);
    expect(judge([update(TYPE, typeBody([rule('a > 1'), rule('b > 0', RULE_B)]))])).toBe(0);
    // A rule's message is part of the rule.
    const reworded = { ...rule('a > 0'), message: { en: 'Never' } };
    expect(judge([update(TYPE, typeBody([reworded]))])).toBe(0);
    // A second rule with an id already used: compared whole, it is new.
    expect(judge([update(TYPE, typeBody([rule('a > 0'), rule('z > 0')]))])).toBe(0);
    expect(judge([update(COMPUTED, fieldBody({ computed: TRIPLE }))], WITH)).toBeNull();
  });

  it('cannot be split over two operations: each is compared with the object before the call', () => {
    // An add without the member, then an update of the new id with it.
    const id = newId();
    expect(
      judge([add(fieldBody(), 'field', id), update(id, fieldBody({ computed: DOUBLE }))]),
    ).toBe(1);
    // Removing the member, then writing another one.
    expect(
      judge([update(COMPUTED, fieldBody()), update(COMPUTED, fieldBody({ computed: TRIPLE }))]),
    ).toBe(1);
    // Removing the member and writing it back as it was is no change.
    expect(
      judge([update(COMPUTED, fieldBody()), update(COMPUTED, fieldBody({ computed: DOUBLE }))]),
    ).toBeNull();
    // A remove and a restore in one call: the restore shows the template's member again, which
    // the object held before the call.
    expect(judge([remove(COMPUTED), restore(COMPUTED)])).toBeNull();
  });

  it('reads the draft as the store does: a patch entry applied, a stale one not', () => {
    // `patched`: the draft's patch removed the computed member; writing it back is adding it.
    expect(judge([update(PATCHED, fieldBody())])).toBeNull();
    expect(judge([update(PATCHED, fieldBody({ computed: DOUBLE }))])).toBe(0);
    // `stale`: its patch does not apply, so the template's member is live and may be kept.
    expect(judge([update(STALE, fieldBody({ computed: DOUBLE }))])).toBeNull();
    expect(judge([update(STALE, fieldBody({ computed: TRIPLE }))])).toBe(0);
  });

  it('refuses a restore that shows a member again, and lets one through that shows none', () => {
    // A tombstone over a template field with a computed member.
    expect(judge([restore(GONE)])).toBe(0);
    // A patch entry that removed the member: the restore brings it back.
    expect(judge([restore(PATCHED)])).toBe(0);
    expect(judge([restore(GONE), restore(PATCHED)], WITH)).toBeNull();
    // A restore of an object whose member is live as it is, or of one without members.
    expect(judge([restore(COMPUTED), restore(STALE), restore(PLAIN), restore(OWN)])).toBeNull();
  });

  it('addsFormula: what counts, and the kinds it reads', () => {
    expect(addsFormula('field', undefined, fieldBody({ computed: DOUBLE }))).toBe(true);
    expect(addsFormula('field', fieldBody({ computed: DOUBLE }), fieldBody())).toBe(false);
    expect(
      addsFormula(
        'field',
        fieldBody({ autoNumber: { pattern: 'A{#}', prefix: 'x' } }),
        fieldBody({ autoNumber: { pattern: 'A{#}', digits: 3 } }),
      ),
    ).toBe(false);
    expect(addsFormula('record_type', undefined, typeBody([]))).toBe(false);
    expect(addsFormula('record_type', typeBody(), { ...typeBody(), rules: 'x' })).toBe(true);
    expect(addsFormula('page', undefined, { computed: DOUBLE, rules: [rule('a')] })).toBe(false);
    expect(addsFormula('role', undefined, { rules: [rule('a')] })).toBe(false);
  });
});

// ---------- through builder.draftApply ----------

/** The tenant's own computed field on `deal`, there from the start. */
const OWN_COMPUTED = newId();
const ownComputed: ConfigObject = {
  id: OWN_COMPUTED,
  kind: 'field',
  key: 'x_double',
  rev: 1,
  body: {
    typeId: DEAL,
    type: 'number',
    name: { en: 'Double' },
    order: 500,
    computed: { formula: 'probability * 2' },
  },
} as ConfigObject;
const computedField = (key: string, formula = 'probability * 3') => ({
  op: 'add' as const,
  object: {
    id: newId(),
    kind: 'field' as const,
    key,
    body: { typeId: DEAL, type: 'number', name: { en: key }, order: 600, computed: { formula } },
  },
});
const plainField = (key: string) => ({
  op: 'add' as const,
  object: {
    id: newId(),
    kind: 'field' as const,
    key,
    body: { typeId: DEAL, type: 'text', name: { en: key }, order: 601 },
  },
});

interface View {
  open: boolean;
  baseVersion: number;
  rev: number;
  doc: { objects: { id: string; body?: Record<string, unknown> }[] };
}
type Client = ReturnType<ReturnType<typeof testApp>['as']>;

/** A CRM workspace with the tenant's own computed field, its admin's client and its draft. */
async function workspace(features: Record<string, boolean> = {}) {
  const ws: Workspace = await crmWorkspace('standard', [ownComputed]);
  if (Object.keys(features).length > 0) await overrideFeatures(ws.tenantId, features);
  // The app is made after the override: a feature added later starts off.
  const client: Client = testApp().as((ws.members.admin as Member).session, ws.host);
  const draft = async () =>
    (await answer<{ draft: View }>(client.call('builder.draftGet'))).data.draft;
  const apply = async (ops: unknown[]) =>
    answer<View>(client.call('builder.draftApply', { expectedRev: (await draft()).rev, ops }));
  const discard = async () => {
    const d = await draft();
    if (d.open) await client.call('builder.draftDiscard', { expectedRev: d.rev });
  };
  return { ws, client, draft, apply, discard };
}

describe('builder.draftApply without records.formulas', () => {
  let w: Awaited<ReturnType<typeof workspace>>;
  beforeAll(async () => {
    w = await workspace();
  }, 120_000);
  afterAll(async () => w.discard());

  it('refuses adding computed with VALIDATION feature_off at the operation, and applies nothing', async () => {
    const res = await w.apply([plainField('x_plain'), computedField('x_triple')]);
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect(res.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'ops.1', code: 'feature_off', message: 'records.formulas' }] },
    });
    expect((await w.draft()).open).toBe(false);
  });

  it('refuses adding a rule to a template record type and a show-when to a template field', async () => {
    const deal = objectOf('record_type', 'deal');
    const probability = objectOf('field', 'probability', DEAL);
    for (const op of [
      {
        op: 'update',
        id: deal.id,
        body: {
          ...deal.body,
          rules: [{ id: newId(), check: 'probability <= 100', message: { en: 'At most 100' } }],
        },
      },
      {
        op: 'update',
        id: PROBABILITY,
        body: { ...probability.body, showWhen: { formula: 'probability > 0' } },
      },
    ]) {
      const res = await w.apply([op]);
      expect(res.status, JSON.stringify(res.data)).toBe(422);
      expect(res.data).toMatchObject({
        code: 'VALIDATION',
        data: { issues: [{ path: 'ops.0', code: 'feature_off' }] },
      });
    }
  });

  it('passes an update that keeps the existing computed member unchanged', async () => {
    const body = { ...ownComputed.body, name: { en: 'Twice' } };
    const res = await w.apply([{ op: 'update', id: OWN_COMPUTED, body }]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.doc.objects.find((o) => o.id === OWN_COMPUTED)?.body).toEqual(body);
    // Changing the formula is refused; removing the member is not.
    const changed = await w.apply([
      {
        op: 'update',
        id: OWN_COMPUTED,
        body: { ...body, computed: { formula: 'probability * 4' } },
      },
    ]);
    expect(changed.data).toMatchObject({
      code: 'VALIDATION',
      data: { issues: [{ path: 'ops.0', code: 'feature_off' }] },
    });
    const { computed: _computed, ...without } = body as Record<string, unknown>;
    const removed = await w.apply([{ op: 'update', id: OWN_COMPUTED, body: without }]);
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
  });

  it('publishes a draft with a computed field without the key', async () => {
    await w.discard();
    const body = { ...ownComputed.body, name: { en: 'Twice' } };
    const applied = await w.apply([{ op: 'update', id: OWN_COMPUTED, body }]);
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const published = await w.client.call('builder.publish', {
      baseVersion: applied.data.baseVersion,
      expectedRev: applied.data.rev,
    });
    expect(published.status, JSON.stringify(published.data)).toBe(200);
  });
});

describe('builder.draftApply with records.formulas', () => {
  let w: Awaited<ReturnType<typeof workspace>>;
  beforeAll(async () => {
    w = await workspace({ [FORMULAS_FEATURE]: true });
  }, 120_000);
  afterAll(async () => w.discard());

  it('applies adding computed, and changing the formula of an existing one', async () => {
    const op = computedField('x_triple');
    const res = await w.apply([plainField('x_plain'), op]);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data.doc.objects.find((o) => o.id === op.object.id)?.body).toEqual(op.object.body);
    const body = { ...ownComputed.body, computed: { formula: 'probability * 4' } };
    const changed = await w.apply([{ op: 'update', id: OWN_COMPUTED, body }]);
    expect(changed.status, JSON.stringify(changed.data)).toBe(200);
    expect(changed.data.doc.objects.find((o) => o.id === OWN_COMPUTED)?.body).toEqual(body);
  });
});
