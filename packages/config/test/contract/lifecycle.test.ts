// Frozen contract test: docs/contracts/configuration.md §6, §7 and §8.1 (R15, R16, R33). The
// draft operations as pure functions, then the tenant store: versions, the one draft and its
// `draft_rev`, publish, rollback, the rebase of an open draft, and one audit row and one event per
// write. Template versions are fixtures written with raw SQL (helpers.ts), not the template store.
// Storage 2 stores an edit of a template object as a patch entry (§6.2, §3.2, §7.8; T04S15): the
// last part reads the stored entries and shows that the draft view and the API see whole bodies.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { countOrCode, DENIED, inTenant } from '../../../db/test/contract/support.ts';
import {
  applyOps,
  type ConfigDoc,
  type DraftOp,
  diffBody,
  effectiveConfig,
  type ObjectBody,
  rebaseDraft,
} from '../../src/index.ts';
import {
  applyDraftOps,
  commitVersion,
  type DraftView,
  discardDraft,
  getDraft,
  getPublished,
  getStoredDraft,
  listVersions,
  publish,
  rollback,
} from '../../src/server/index.ts';
import {
  addedTrace,
  CRM,
  conflict,
  docOf,
  ISO_UTC,
  id,
  invalid,
  layerOf,
  NAV,
  publishFixtures,
  purgeTenants,
  refusal,
  refuses,
  STAFF,
  staffActor,
  type Tenant,
  tenantWith,
  traceOf,
  USER,
  userActor,
} from './helpers.ts';

const P1 = { templateId: CRM, version: 1 };
const P2 = { templateId: CRM, version: 2 };
const customized = () => docOf('tenant-customized');
const entry = (doc: ConfigDoc, n: string) => doc.objects.find((o) => o.id === id(n));
const fieldBody = (name = 'F', typeId = '102') => ({
  typeId: id(typeId),
  type: 'text',
  name: { en: name },
  order: 99,
});
const add = (n: string, key = `x_f${n}`, kind = 'field', body: unknown = fieldBody()): DraftOp =>
  ({ op: 'add', object: { id: id(n), kind, key, body } }) as DraftOp;
const op = (o: string, n: string, body?: unknown): DraftOp =>
  ({ op: o, id: id(n), ...(body ? { body } : {}) }) as DraftOp;
const notes = (name: string) => ({ ...fieldBody(name), type: 'longText', order: 50 });
const err = (path: string, code: string) => ({ error: { path, code } });
const base = { layer: CRM, rev: 1 };

// §6: [name, clause, ops, the entries of the result by short id (null: no entry), or the error].
// The target is the R17 tenant document on crm v1, its draft just opened from the published one.
// biome-ignore format: a case table, one case per line
const OPS: [string, string, DraftOp[], Record<string, unknown>][] = [
  ['add writes an own object with rev 1', '§6.1 §6.6', [add('a05')], { a05: { id: id('a05'), kind: 'field', key: 'x_fa05', rev: 1, body: fieldBody() } }],
  ['update of a template object writes an override', '§6.2 §3.3 R38', [op('update', '206', notes('Memo'))], { 206: { id: id('206'), kind: 'field', key: 'notes', rev: 1, base, body: notes('Memo') } }],
  ['update of an own object replaces its body and raises rev', '§6.2 §6.6', [op('update', 'a01', fieldBody('P'))], { a01: { id: id('a01'), kind: 'field', key: 'x_priority', rev: 2, body: fieldBody('P') } }],
  ['update of an override keeps its base', '§6.2 §6.5', [op('update', '402', { ...entry(customized(), '402')?.body, title: { en: 'Mine' } })], { 402: { ...entry(customized(), '402'), rev: 2, body: { ...entry(customized(), '402')?.body, title: { en: 'Mine' } } } }],
  ['remove of a template object writes a tombstone', '§6.3', [op('remove', '205')], { 205: { id: id('205'), kind: 'field', key: 'company', rev: 1, base, removed: true } }],
  ['remove of an override turns it into a tombstone', '§6.3 §6.6', [op('remove', '402')], { 402: { id: id('402'), kind: 'page', key: 'deal_list', rev: 2, base, removed: true } }],
  ['remove of an own object deletes the entry', '§6.3', [op('remove', 'a01')], { a01: null }],
  ['restore deletes an override and a tombstone', '§6.4', [op('restore', '402'), op('restore', '301')], { 402: null, 301: null }],
  ['each operation sees the ones before', '§6', [add('a05'), op('update', 'a05', fieldBody('G'))], { a05: { id: id('a05'), kind: 'field', key: 'x_fa05', rev: 1, body: fieldBody('G') } }],
  ['removing a page an item names is accepted', '§6.7 §4.5', [op('remove', '404')], { 404: { id: id('404'), kind: 'page', key: 'settings', rev: 1, base, removed: true } }],
  ['no operation', '§6.7', [], err('ops', 'out_of_range')],
  ['201 operations', '§6.7', Array.from({ length: 201 }, () => op('restore', '402')), err('ops', 'out_of_range')],
  ['an unknown operation', '§6.7', [{ op: 'rename', id: id('a01') } as never], err('ops.0', 'invalid_shape')],
  ['add with an id that is no UUID', '§6.7', [{ op: 'add', object: { id: 'A5', kind: 'field', key: 'x_a5', body: fieldBody() } } as never], err('ops.0', 'invalid_id')],
  ['add with the id of a template object', '§6.1', [add('205')], err('ops.0', 'duplicate_id')],
  ['add with the id of a tombstone', '§6.1', [add('301')], err('ops.0', 'duplicate_id')],
  ['update of an unknown id', '§6.2', [op('update', '999', fieldBody())], err('ops.0', 'not_found')],
  ['update under a tombstone', '§6.2', [op('update', '301', { label: { en: 'H' }, order: 1 })], err('ops.0', 'not_found')],
  ['remove of a tombstone', '§6.3', [op('remove', '301')], err('ops.0', 'not_found')],
  ['restore of an own object', '§6.4', [op('restore', 'a01')], err('ops.0', 'not_found')],
  ['add with a key out of pattern', '§6.5', [add('a05', 'x_Budget')], err('ops.0', 'invalid_key')],
  ['add with a body of the wrong form', '§6.5', [add('a05', 'x_b', 'field', { typeId: id('102') })], err('ops.0', 'invalid_shape')],
  ['a tenant object without x_', '§6.5 §1.4', [add('a05', 'budget')], err('ops.0', 'reserved_key')],
  ['the first refused operation counts', '§6.7', [add('a05'), op('remove', '999'), add('a06', 'Bad')], err('ops.1', 'not_found')],
];

describe('applyOps (§6)', () => {
  const target = () => ({
    owner: 'tenant' as const,
    layers: [layerOf('crm-template-v1')],
    base: customized(),
    doc: customized(),
  });
  it.each(OPS)('%s (%s)', async (_name, _clause, ops, expected) => {
    if ('error' in expected) {
      expect(await refusal(() => applyOps(target(), ops))).toEqual({
        code: 'CONFIG_FORMAT',
        issues: [expected.error],
      });
      return;
    }
    const doc = applyOps(target(), ops);
    for (const [n, e] of Object.entries(expected)) expect(entry(doc, n) ?? null, n).toEqual(e);
    expect(doc.objects.map((o) => o.id)).toEqual(doc.objects.map((o) => o.id).sort());
  });
  it('a template draft refuses tenant keys and gives template keys (§6.5, §1.4)', async () => {
    const empty = { schemaVersion: 1, objects: [] };
    const target = { owner: 'template' as const, layers: [], base: empty, doc: empty };
    const type = { name: { en: 'T' }, pluralName: { en: 'Ts' }, storage: 'json' };
    expect(applyOps(target, [add('d01', 'thing', 'record_type', type)]).objects).toHaveLength(1);
    expect(
      await refusal(() => applyOps(target, [add('d01', 'x_thing', 'record_type', type)])),
    ).toEqual({
      code: 'CONFIG_FORMAT',
      issues: [{ path: 'ops.0', code: 'reserved_key' }],
    });
  });
  it('rebaseDraft keeps what the draft touched and takes the rest from the new base (§7.8, §7.9)', () => {
    const oldBase = customized();
    const changed = (doc: ConfigDoc, n: string, title: string) => {
      const e = entry(doc, n) as { body: { title: unknown } };
      e.body.title = { en: title };
      return doc;
    };
    const newBase = changed(customized(), '402', 'New');
    newBase.objects = newBase.objects.filter((o) => o.id !== id('a01'));
    const draft = applyOps(
      { owner: 'tenant', layers: [layerOf('crm-template-v1')], base: oldBase, doc: oldBase },
      [add('a05'), op('restore', '301')],
    );
    const rebased = rebaseDraft(oldBase, newBase, draft);
    expect(rebased.objects.map((o) => o.id)).toEqual(['402', 'a05'].map(id));
    expect(entry(rebased, '402')).toEqual(entry(newBase, '402'));
    const touched = changed(structuredClone(draft), '402', 'Mine');
    expect(entry(rebaseDraft(oldBase, newBase, touched), '402')).toEqual(entry(touched, '402'));
  });
});

/**
 * The store functions on one tenant: the user writes the draft, staff write versions. A tenant
 * provisioned here starts in `storage`.
 */
function storeOf(t: Tenant, storage: 1 | 2) {
  const withNote = (note?: string) => (note === undefined ? {} : { note });
  return {
    apply: (expectedRev: number, ...ops: DraftOp[]) =>
      applyDraftOps(t.db, userActor, { expectedRev, ops }),
    discard: (expectedRev: number) => discardDraft(t.db, userActor, { expectedRev }),
    publish: (baseVersion: number, expectedRev: number, note?: string) =>
      publish(t.db, userActor, { baseVersion, expectedRev, ...withNote(note) }),
    rollback: (toVersion: number, note?: string) =>
      rollback(t.db, staffActor, { toVersion, ...withNote(note) }),
    /** An upgrade from version 1 to crm v2 unless `patch` says otherwise. */
    commit: (patch: Record<string, unknown> = {}) =>
      commitVersion(t.db, staffActor, {
        ...{ source: 'upgrade', expectedVersion: 1, pins: [P2], doc: customized(), storage },
        ...patch,
      } as never),
    draft: async () => (await getDraft(t.db)) as DraftView,
    published: () => getPublished(t.db),
    versions: () => listVersions(t.db),
    trace: () => traceOf(t),
    added: (before: Awaited<ReturnType<typeof traceOf>>) => addedTrace(t, before),
  };
}
/** What one write of §7.3 leaves: its audit row and its one event. */
const wrote = (action: string, by: 'user' | 'staff', detail: unknown, payload: unknown) => ({
  audit: [
    { action, user: by === 'user' ? USER : null, staff: by === 'staff' ? STAFF : null, detail },
  ],
  events: [
    {
      topic: action.startsWith('config.draft') ? 'config.draft.changed' : 'config.published',
      payload,
    },
  ],
});
const at = (n: string) => `objects.${id(n)}`;
const created = { createdAt: expect.stringMatching(ISO_UTC) };

// The store part runs once per storage (1 whole documents, 2 rows per object), with the same
// cases and the same expected results.
describe.each([1, 2] as const)('the tenant store (§7, §8.1), storage %i', (storage) => {
  beforeAll(() => publishFixtures('crm-template-v1', 'crm-template-v2', 'nested-nav-template'));
  afterAll(() => purgeTenants());

  it('before the first version there is nothing to read or change (§7.10 to §7.14, §7.16)', async () => {
    const t = await tenantWith(null, undefined, storage);
    const s = storeOf(t, storage);
    expect([await s.published(), await getDraft(t.db), await s.versions()]).toEqual([
      null,
      null,
      [],
    ]);
    await refuses(() => s.apply(0, add('a05')), conflict('not_provisioned'));
    await refuses(() => s.discard(0), conflict('not_provisioned'));
    await refuses(() => s.publish(1, 0), conflict('not_provisioned'));
    await refuses(() => s.commit(), conflict('stale_base'));
  });

  it('provision writes version 1 and the state, one audit row and the event (§7.16, §7.3, R15, R33)', async () => {
    const t = await tenantWith(null, undefined, storage);
    const s = storeOf(t, storage);
    const before = await s.trace();
    const v1 = await s.commit({
      source: 'provision',
      expectedVersion: null,
      pins: [P1],
      note: 'first',
    });
    expect(v1).toEqual({
      version: 1,
      source: 'provision',
      note: 'first',
      pins: [P1],
      createdBy: null,
      ...created,
    });
    expect(await s.published()).toEqual({ ...v1, doc: { ...customized(), schemaVersion: 2 } });
    expect(await s.versions()).toEqual([v1]);
    expect(await s.draft()).toEqual({
      ...{
        open: false,
        baseVersion: 1,
        pins: [P1],
        doc: { ...customized(), schemaVersion: 2 },
        rev: 0,
      },
      ...{ updatedBy: null, updatedAt: null, issues: [] },
    });
    expect(await s.added(before)).toEqual(
      wrote(
        'config.provision',
        'staff',
        { version: 1, pins: [P1], note: 'first' },
        { version: 1, source: 'provision' },
      ),
    );
  });

  it('commitVersion refuses, in order, and leaves no trace (§7.16, §4.5)', async () => {
    const t = await tenantWith(customized(), undefined, storage);
    const s = storeOf(t, storage);
    const before = await s.trace();
    const own = { id: id('a09'), kind: 'field', key: 'budget', rev: 1, body: fieldBody() };
    // biome-ignore format: a case table, one case per line
    const cases: [Record<string, unknown>, unknown][] = [
      [{ source: 'provision', expectedVersion: 1 }, invalid(['source', 'invalid_shape'])],
      [{ source: 'provision', expectedVersion: null }, conflict('stale_base')],
      [{ expectedVersion: 2 }, conflict('stale_base')],
      [{ pins: Array.from({ length: 41 }, () => P2) }, invalid(['pins', 'out_of_range'])],
      [{ pins: [P2, { templateId: NAV, version: 1 }] }, invalid(['pins', 'two_bases'])],
      [{ pins: [{ templateId: CRM, version: 99 }] }, invalid(['pins', 'unknown_template_version'])],
      [{ note: 'x'.repeat(501) }, invalid(['note', 'too_long'])],
      [{ doc: { schemaVersion: 1, objects: 'none' } }, invalid(['objects', 'invalid_shape'])],
      [{ doc: { schemaVersion: 1, objects: [...customized().objects, own] } }, invalid([at('a09'), 'reserved_key'])],
    ];
    for (const [patch, expected] of cases) await refuses(() => s.commit(patch), expected);
    expect(await s.trace()).toEqual(before);
    expect(await s.versions()).toHaveLength(1);
  });

  it('draft operations, draft_rev conflicts and discard; an unsound draft is kept (§7.4, §7.11 to §7.13, §4.5)', async () => {
    const t = await tenantWith(customized(), undefined, storage);
    const s = storeOf(t, storage);
    let before = await s.trace();
    const v = await s.apply(0, add('a05'), op('update', '206', notes('Memo')));
    expect(v).toMatchObject({
      open: true,
      baseVersion: 1,
      pins: [P1],
      rev: 1,
      updatedBy: USER,
      issues: [],
    });
    expect(v.updatedAt).toMatch(ISO_UTC);
    expect(v.doc.objects.map((o) => o.id)).toEqual(['206', '301', '402', 'a01', 'a05'].map(id));
    expect(await s.draft()).toEqual(v);
    const ops = [
      { op: 'add', id: id('a05') },
      { op: 'update', id: id('206') },
    ];
    expect(await s.added(before)).toEqual(
      wrote('config.draft.apply', 'user', { baseVersion: 1, rev: 1, ops }, { rev: 1 }),
    );
    before = await s.trace();
    await refuses(() => s.apply(0, add('a06')), conflict('draft_rev'));
    await refuses(() => s.apply(1, add('a06', 'budget')), invalid(['ops.0', 'reserved_key']));
    await refuses(() => s.discard(0), conflict('draft_rev'));
    expect(await s.trace()).toEqual(before);
    const unsound = await s.apply(1, op('remove', '404'));
    expect(unsound.issues.map(({ path, code }) => ({ path, code }))).toEqual([
      { path: at('304'), code: 'missing_ref' },
    ]);
    await refuses(() => s.publish(1, 2), invalid([at('304'), 'missing_ref']));
    before = await s.trace();
    expect(await s.discard(2)).toEqual({
      ...{
        open: false,
        baseVersion: 1,
        pins: [P1],
        doc: { ...customized(), schemaVersion: 2 },
        rev: 3,
      },
      ...{ updatedBy: null, updatedAt: null, issues: [] },
    });
    expect(await s.added(before)).toEqual(
      wrote('config.draft.discard', 'user', { baseVersion: 1, rev: 3 }, { rev: 3 }),
    );
    await refuses(() => s.discard(0), conflict('no_draft'));
    await refuses(() => s.publish(2, 0), conflict('no_draft'));
  });

  it('publish writes an immutable version, keeps the pins and closes the draft (§7.14, §7.5, §7.1, R15, R16)', async () => {
    const t = await tenantWith(customized(), undefined, storage);
    const s = storeOf(t, storage);
    const [v1] = await s.versions();
    const draft = await s.apply(0, add('a05'));
    const before = await s.trace();
    await refuses(() => s.publish(2, 1), conflict('stale_base'));
    await refuses(() => s.publish(1, 0), conflict('draft_rev'));
    await refuses(() => s.publish(1, 1, 'x'.repeat(501)), invalid(['note', 'too_long']));
    expect(await s.trace()).toEqual(before);
    const v2 = await s.publish(1, 1, 'budget');
    expect(v2).toEqual({
      version: 2,
      source: 'publish',
      note: 'budget',
      pins: [P1],
      createdBy: USER,
      ...created,
    });
    expect(await s.published()).toEqual({ ...v2, doc: draft.doc });
    expect(await s.versions()).toEqual([v2, v1]);
    expect(await s.draft()).toMatchObject({ open: false, baseVersion: 2, rev: 2, doc: draft.doc });
    expect(await s.added(before)).toEqual(
      wrote(
        'config.publish',
        'user',
        { version: 2, baseVersion: 1, note: 'budget' },
        { version: 2, source: 'publish' },
      ),
    );
    for (const role of ['client', 'admin'] as const) {
      await inTenant(role, t.target, t.tenantId, async (c) => {
        const update = `with u as (update tenant.config_versions set note = 'x' returning 1) select count(*)::int as n from u`;
        const remove = `with d as (delete from tenant.config_versions returning 1) select count(*)::int as n from d`;
        expect([await countOrCode(c, update), await countOrCode(c, remove)], role).toEqual([
          DENIED,
          DENIED,
        ]);
      });
    }
  });

  it('an upgrade and a rollback rebase the open draft; publish from the old base is refused (§7.7, §7.15, §7.6, §7.5, R15, R17)', async () => {
    const t = await tenantWith(customized(), undefined, storage);
    const s = storeOf(t, storage);
    await s.apply(0, add('a06'));
    let before = await s.trace();
    expect(await s.commit()).toMatchObject({
      version: 2,
      source: 'upgrade',
      pins: [P2],
      note: null,
    });
    expect(await s.draft()).toMatchObject({ open: true, baseVersion: 2, pins: [P2], rev: 2 });
    expect(await s.added(before)).toEqual(
      wrote(
        'config.upgrade',
        'staff',
        { version: 2, pins: [P2], note: null },
        { version: 2, source: 'upgrade' },
      ),
    );
    for (const to of [0, 2, 3])
      await refuses(() => s.rollback(to), invalid(['toVersion', 'unknown_version']));
    before = await s.trace();
    const v3 = await s.rollback(1, 'back');
    expect(v3).toEqual({
      version: 3,
      source: 'rollback',
      note: 'back',
      pins: [P1],
      createdBy: null,
      ...created,
    });
    expect(await s.published()).toEqual({ ...v3, doc: { ...customized(), schemaVersion: 2 } });
    const draft = await s.draft();
    expect(draft).toMatchObject({ open: true, baseVersion: 3, pins: [P1], rev: 3, issues: [] });
    expect(draft.doc.objects.map((o) => o.id)).toEqual(['301', '402', 'a01', 'a06'].map(id));
    expect(await s.added(before)).toEqual(
      wrote(
        'config.rollback',
        'staff',
        { version: 3, toVersion: 1, note: 'back' },
        { version: 3, source: 'rollback' },
      ),
    );
    await refuses(() => s.publish(2, 3), conflict('stale_base'));
    await refuses(() => s.publish(3, 2), conflict('draft_rev'));
    expect(await s.publish(3, 3)).toMatchObject({ version: 4, source: 'publish', pins: [P1] });
    expect((await s.versions()).map((x) => x.source)).toEqual([
      'publish',
      'rollback',
      'upgrade',
      'provision',
    ]);
  });

  it('nothing but getDraft shows a draft (§8.1, §7.10, R15)', async () => {
    const t = await tenantWith(customized(), undefined, storage);
    const s = storeOf(t, storage);
    const published = [await s.published(), await s.versions()];
    await s.apply(0, add('a05'), op('remove', '402'));
    expect([await s.published(), await s.versions()]).toEqual(published);
    expect(JSON.stringify(published)).not.toContain(id('a05'));
    expect(JSON.stringify(await s.draft())).toContain(id('a05'));
  });
});

// Storage 2 (§6.2, §3.2, §3.3, §7.8): an update of a template object is stored as a patch entry,
// only the units the tenant changed; what the store answers with is the whole body. Storage 1
// stores whole bodies, as the cases above show for both storages.
describe('patches in storage 2 (§6.2, §3.2, §7.8)', () => {
  beforeAll(() => publishFixtures('crm-template-v1', 'crm-template-v2'));
  afterAll(() => purgeTenants());
  const template = (n: string, name = 'crm-template-v1') =>
    entry(docOf(name), n) as { rev: number; body: ObjectBody };
  /** The entry of the open draft as the store holds it. */
  const stored = async (t: Tenant, n: string) =>
    entry((await getStoredDraft(t.db)) as ConfigDoc, n) ?? null;
  /** The page deal_list with the label of its button changed by the tenant. */
  const relabelled = (name = 'crm-template-v1') => {
    const body = structuredClone(template('402', name).body) as {
      root: { children: { settings: Record<string, unknown> }[] };
    };
    (body.root.children[1] as { settings: Record<string, unknown> }).settings.label = {
      en: 'Add deal',
    };
    return body;
  };
  const LABEL_PATCH = {
    nodes: { [id('613')]: { settings: { v: 1, set: { label: { en: 'Add deal' } } } } },
  };

  it('an update of a template object stores a patch; the draft view shows the whole body, as storage 1 does', async () => {
    const t = await tenantWith(customized(), undefined, 2);
    const s = storeOf(t, 2);
    const v = await s.apply(0, op('update', '206', notes('Memo')));
    expect(await stored(t, '206')).toEqual({
      ...{ id: id('206'), kind: 'field', key: 'notes', rev: 1, base },
      patch: { set: { '/name/en': 'Memo' }, unset: ['/name/de'] },
    });
    const whole = { id: id('206'), kind: 'field', key: 'notes', rev: 1, base, body: notes('Memo') };
    expect(entry(v.doc, '206')).toEqual(whole);
    expect(await s.draft()).toEqual(v);
    const one = await tenantWith(customized(), undefined, 1);
    const v1 = await storeOf(one, 1).apply(0, op('update', '206', notes('Memo')));
    expect(v1.doc).toEqual(v.doc);
    expect(await getStoredDraft(one.db)).toEqual(v1.doc);
  });

  it('a legacy body override becomes a patch at its next update (§6.2)', async () => {
    const t = await tenantWith(customized(), undefined, 2);
    const s = storeOf(t, 2);
    const legacy = entry(customized(), '402') as { body: Record<string, unknown> };
    expect(await getStoredDraft(t.db)).toBeNull();
    const published = (await s.published())?.doc as ConfigDoc;
    expect(entry(published, '402')).toEqual(entry(customized(), '402'));
    const mine = { ...legacy.body, title: { en: 'Mine' } };
    const v = await s.apply(0, op('update', '402', mine));
    const patch = diffBody('page', template('402').body, mine as ObjectBody);
    expect(patch).not.toBeNull();
    expect(await stored(t, '402')).toEqual({
      ...{ id: id('402'), kind: 'page', key: 'deal_list', rev: 2, base },
      patch,
    });
    expect(entry(v.doc, '402')).toEqual({ ...entry(customized(), '402'), rev: 2, body: mine });
  });

  it('an update back to the body below deletes the entry: the object follows the template again (§6.2)', async () => {
    const t = await tenantWith(customized(), undefined, 2);
    const s = storeOf(t, 2);
    await s.apply(0, op('update', '206', notes('Memo')));
    const v = await s.apply(
      1,
      op('update', '206', template('206').body),
      op('update', '402', template('402').body),
    );
    expect([await stored(t, '206'), await stored(t, '402')]).toEqual([null, null]);
    expect(v.doc.objects.map((o) => o.id)).toEqual(['301', 'a01'].map(id));
    expect(v.issues).toEqual([]);
  });

  it('a published patch resolves to the edited body (§3.2, §7.14)', async () => {
    const t = await tenantWith(customized(), undefined, 2);
    const s = storeOf(t, 2);
    await s.apply(0, op('update', '206', notes('Memo')));
    await s.publish(1, 1);
    const published = await s.published();
    const stored206 = entry(published?.doc as ConfigDoc, '206') as Record<string, unknown>;
    expect(stored206).toMatchObject({ base, patch: { set: { '/name/en': 'Memo' } } });
    expect('body' in stored206).toBe(false);
    const stack = { layers: [layerOf('crm-template-v1')], doc: published?.doc };
    const live = effectiveConfig(stack).objects.find((o) => o.id === id('206'));
    expect(live?.body).toEqual(notes('Memo'));
    const closed = await s.draft();
    expect(closed).toMatchObject({ open: false, baseVersion: 2, issues: [] });
    expect(entry(closed.doc, '206')).toMatchObject({ body: notes('Memo') });
  });

  it("a draft's touched patch is rebased when the pins change: on an upgrade and on a rollback (§7.7, §7.8)", async () => {
    const t = await tenantWith(docOf('tenant-empty'), undefined, 2);
    const s = storeOf(t, 2);
    await s.apply(0, op('update', '402', relabelled()));
    expect(await stored(t, '402')).toEqual({
      ...{ id: id('402'), kind: 'page', key: 'deal_list', rev: 1, base },
      patch: LABEL_PATCH,
    });
    await s.commit({ doc: docOf('tenant-empty') });
    expect(await stored(t, '402')).toEqual({
      ...{ id: id('402'), kind: 'page', key: 'deal_list', rev: 1 },
      ...{ base: { layer: CRM, rev: 2 }, patch: LABEL_PATCH },
    });
    const upgraded = await s.draft();
    expect(upgraded).toMatchObject({ open: true, baseVersion: 2, pins: [P2], rev: 2, issues: [] });
    expect(entry(upgraded.doc, '402')).toMatchObject({ body: relabelled('crm-template-v2') });
    await s.rollback(1);
    expect(await stored(t, '402')).toEqual({
      ...{ id: id('402'), kind: 'page', key: 'deal_list', rev: 1, base },
      patch: LABEL_PATCH,
    });
    const back = await s.draft();
    expect(back).toMatchObject({ open: true, baseVersion: 3, pins: [P1], rev: 3, issues: [] });
    expect(entry(back.doc, '402')).toMatchObject({ body: relabelled() });
    await s.publish(3, 3);
    const published = (await s.published())?.doc as ConfigDoc;
    expect(entry(published, '402')).toMatchObject({ base, patch: LABEL_PATCH });
  });
});
