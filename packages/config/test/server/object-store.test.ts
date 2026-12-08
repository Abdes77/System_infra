// Storage 2 (T04S06, docs/design/part-04.md 2.4, 2.5, 3.1, 4.1): what the object store writes,
// that every version reads back as it was written, the dispatcher's decision under the lock when a
// tenant is moved while a write or a read runs, and a storage-1 tenant that reads and rolls back
// to a version stored as rows. The frozen lifecycle suite runs the same functions on both forms.

import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigObject,
  type DraftOp,
  parseConfigDoc,
} from '../../src/index.ts';
import {
  applyDraftOps,
  commitVersion,
  discardDraft,
  getDraft,
  getPublished,
  listVersions,
  publish,
  rollback,
} from '../../src/server/index.ts';
import { draftOf, ROWS_MARKER, readHead, readVersionDoc } from '../../src/server/object-store.ts';
import { setStoreSeam } from '../../src/server/store.ts';
import {
  CRM,
  conflict,
  docOf,
  id,
  invalid,
  publishFixtures,
  purgeTenants,
  refuses,
  staffActor,
  type Tenant,
  tenantWith,
  traceOf,
  userActor,
} from '../contract/helpers.ts';
import { KF9_OBJECTS } from './sizes.ts';

const P1 = { templateId: CRM, version: 1 };
const P2 = { templateId: CRM, version: 2 };
/** The fixture as the stores read it back: in the current format (configuration.md §11.1). */
const customized = (): ConfigDoc => ({
  ...docOf('tenant-customized'),
  schemaVersion: CONFIG_SCHEMA_VERSION,
});
const en = (text: string) => ({ en: text });
const fieldBody = (name = 'F') => ({ typeId: id('102'), type: 'text', name: en(name), order: 99 });
const add = (n: string, name = 'F'): DraftOp =>
  ({
    op: 'add',
    object: { id: id(n), kind: 'field', key: `x_f${n}`, body: fieldBody(name) },
  }) as DraftOp;
const update = (n: string, body: unknown): DraftOp =>
  ({ op: 'update', id: id(n), body }) as DraftOp;
const restore = (n: string): DraftOp => ({ op: 'restore', id: id(n) }) as DraftOp;
const entryOf = (doc: ConfigDoc, objectId: string) => doc.objects.find((o) => o.id === objectId);

/** As erp_admin in the tenant, in a second connection that commits. */
const committed = <T>(t: Tenant, fn: (c: SqlRunner) => Promise<T>) =>
  inTenant('admin', t.target, t.tenantId, fn, true);
const sql = async (t: Tenant, text: string, params: unknown[] = []) =>
  committed(t, (c) => c.query(text, params));

/** The rows of the two tables, the versions and the state row of a tenant. */
async function stored(t: Tenant) {
  const [revs, drafts, versions, [state]] = await Promise.all([
    sql(
      t,
      `select object_id::text as id, from_version as v, format, entry
         from tenant.config_object_revs order by from_version, object_id`,
    ),
    sql(
      t,
      `select object_id::text as id, entry from tenant.config_draft_entries order by object_id`,
    ),
    sql(
      t,
      `select version, doc, octet_length(doc::text) as bytes from tenant.config_versions
        order by version`,
    ),
    sql(t, `select storage, draft, draft_base_version, draft_rev from tenant.config_state`),
  ]);
  return { revs, drafts, versions, state };
}
const revsOf = (revs: Record<string, unknown>[], version: number) =>
  revs.filter((r) => r.v === version);

/** Every version of the tenant as `readVersionDoc` reads it. */
async function versionDocs(t: Tenant): Promise<Map<number, ConfigDoc | null>> {
  const list = await listVersions(t.db);
  return t.db.read(async (tx) => {
    const docs = new Map<number, ConfigDoc | null>();
    for (const v of list) docs.set(v.version, await readVersionDoc(tx, v.version));
    return docs;
  });
}

/** A document of `n` objects of the tenant's own: one record type, its name field and pages. */
function largeDoc(n: number): { doc: ConfigDoc; pageId: string } {
  const typeId = newId();
  const nameId = newId();
  const objects: unknown[] = [
    {
      id: typeId,
      kind: 'record_type',
      key: 'x_item',
      rev: 1,
      body: { name: en('Item'), pluralName: en('Items'), storage: 'json', labelFieldId: nameId },
    },
    {
      id: nameId,
      kind: 'field',
      key: 'x_name',
      rev: 1,
      body: { typeId, type: 'text', name: en('Name'), order: 10 },
    },
  ];
  for (let i = objects.length; i < n; i += 1) {
    objects.push({
      id: newId(),
      kind: 'page',
      key: `x_page_${i}`,
      rev: 1,
      body: {
        title: en(`Page ${i}`),
        params: [],
        vars: [],
        root: { id: newId(), type: 'container', v: 1, settings: { layout: 'stack' }, children: [] },
      },
    });
  }
  const doc = parseConfigDoc({ schemaVersion: 1, objects });
  const page = doc.objects.find((o) => o.kind === 'page') as ConfigObject;
  return { doc, pageId: page.id };
}

beforeAll(() => publishFixtures('crm-template-v1', 'crm-template-v2'));
afterEach(() => setStoreSeam(null));
afterAll(() => purgeTenants());

describe('the object store (storage 2)', () => {
  it(`KF9c: publishing one changed page of ${KF9_OBJECTS} objects writes one row and one version`, async () => {
    const { doc, pageId } = largeDoc(KF9_OBJECTS);
    const t = await tenantWith(doc, [], 2);
    const before = await stored(t);
    expect(before.state).toMatchObject({ storage: 2, draft: null });
    expect(before.revs).toHaveLength(KF9_OBJECTS);
    const page = entryOf(doc, pageId) as ConfigObject & { body: Record<string, unknown> };
    const body = { ...page.body, title: en('Changed') };
    const ops = [{ op: 'update', id: pageId, body } as DraftOp];
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops });
    expect((await stored(t)).drafts).toHaveLength(1);
    await publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev });
    const after = await stored(t);
    const revs = after.revs.length - before.revs.length;
    const versions = after.versions.length - before.versions.length;
    const added = after.versions.at(-1) as { doc: unknown; bytes: number };
    console.log(
      `KF9c: ${revs} revs, ${versions} versions, doc ${added.bytes} bytes, ${KF9_OBJECTS} objects`,
    );
    expect([revs, versions]).toEqual([1, 1]);
    expect(added.doc).toEqual(ROWS_MARKER);
    expect(added.bytes).toBeLessThan(200);
    expect(after.drafts).toHaveLength(0);
    expect(revsOf(after.revs, 2)).toEqual([
      { id: pageId, v: 2, format: CONFIG_SCHEMA_VERSION, entry: { ...page, rev: 2, body } },
    ]);
    const published = await getPublished(t.db);
    expect(published?.doc).toEqual(view.doc);
    expect(published?.doc.objects).toHaveLength(KF9_OBJECTS);
  });

  it('a draft save writes only the touched entries; discard deletes them', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    expect((await stored(t)).revs).toHaveLength(customized().objects.length);
    let view = await applyDraftOps(t.db, userActor, {
      expectedRev: 0,
      ops: [add('a05'), update('206', { ...fieldBody('Memo'), type: 'longText', order: 50 })],
    });
    let s = await stored(t);
    expect(s.state).toMatchObject({ storage: 2, draft: ROWS_MARKER, draft_base_version: 1 });
    expect(s.drafts.map((d) => d.id)).toEqual(['206', 'a05'].map(id));
    // Changing an entry the draft already holds writes that entry only.
    view = await applyDraftOps(t.db, userActor, {
      expectedRev: view.rev,
      ops: [update('a05', fieldBody('G'))],
    });
    s = await stored(t);
    expect(s.drafts.map((d) => d.id)).toEqual(['206', 'a05'].map(id));
    expect((s.drafts[1] as { entry: { body: unknown } }).entry.body).toEqual(fieldBody('G'));
    // An entry brought back to what the published version has is no difference any more.
    view = await applyDraftOps(t.db, userActor, { expectedRev: view.rev, ops: [restore('206')] });
    expect((await stored(t)).drafts.map((d) => d.id)).toEqual([id('a05')]);
    // Removing an entry the published version has is a null entry.
    view = await applyDraftOps(t.db, userActor, { expectedRev: view.rev, ops: [restore('402')] });
    s = await stored(t);
    expect(s.drafts).toEqual([
      { id: id('402'), entry: null },
      { id: id('a05'), entry: expect.objectContaining({ id: id('a05') }) },
    ]);
    expect(view.doc.objects.map((o) => o.id)).toEqual(['301', 'a01', 'a05'].map(id));
    expect(await getDraft(t.db)).toEqual(view);
    view = await discardDraft(t.db, userActor, { expectedRev: view.rev });
    s = await stored(t);
    expect([s.drafts, s.state.draft]).toEqual([[], null]);
    expect(view.doc).toEqual(customized());
    expect(s.revs).toHaveLength(customized().objects.length);
  });

  it('rollback and an upgrade insert only what differs; every version reads back as written', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    const written = new Map<number, ConfigDoc>([[1, customized()]]);
    // v2: publish one added field.
    let view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('a05')] });
    await publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev });
    written.set(2, view.doc);
    // v3: an upgrade to crm v2 that also changes the field a01.
    const upgraded = structuredClone(view.doc);
    (entryOf(upgraded, id('a01')) as { body: { name: unknown } }).body.name = en('Rank');
    // An open draft is rebased onto the upgrade and keeps its own entry.
    view = await applyDraftOps(t.db, userActor, { expectedRev: view.rev + 1, ops: [add('a06')] });
    await commitVersion(t.db, staffActor, {
      source: 'upgrade',
      expectedVersion: 2,
      pins: [P2],
      doc: upgraded,
    });
    written.set(3, upgraded);
    let s = await stored(t);
    expect(revsOf(s.revs, 2).map((r) => r.id)).toEqual([id('a05')]);
    expect(revsOf(s.revs, 3).map((r) => r.id)).toEqual([id('a01')]);
    expect(s.drafts.map((d) => d.id)).toEqual([id('a06')]);
    expect(s.state).toMatchObject({ draft: ROWS_MARKER, draft_base_version: 3 });
    const draft = await getDraft(t.db);
    expect(draft?.doc).toEqual({
      ...upgraded,
      objects: [...upgraded.objects, entryOf(view.doc, id('a06'))].sort((a, b) =>
        (a?.id ?? '') < (b?.id ?? '') ? -1 : 1,
      ),
    });
    // v4: back to version 1: a01 as it was, a05 gone; the draft keeps a06.
    await rollback(t.db, staffActor, { toVersion: 1 });
    written.set(4, customized());
    s = await stored(t);
    expect(revsOf(s.revs, 4)).toEqual([
      expect.objectContaining({ id: id('a01'), entry: entryOf(customized(), id('a01')) }),
      { id: id('a05'), v: 4, format: CONFIG_SCHEMA_VERSION, entry: null },
    ]);
    expect(s.drafts.map((d) => d.id)).toEqual([id('a06')]);
    // A rollback to the version it already has inserts nothing.
    const after = await getDraft(t.db);
    await discardDraft(t.db, userActor, { expectedRev: after?.rev ?? 0 });
    await rollback(t.db, staffActor, { toVersion: 1 });
    written.set(5, customized());
    expect(revsOf((await stored(t)).revs, 5)).toEqual([]);
    expect(await versionDocs(t)).toEqual(written);
    for (const v of (await stored(t)).versions) expect(v.doc).toEqual(ROWS_MARKER);
    expect((await getPublished(t.db))?.doc).toEqual(customized());
  });

  it('a refused write leaves no row', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('a05')] });
    const before = [await stored(t), await traceOf(t)];
    await refuses(
      () => applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('a06')] }),
      conflict('draft_rev'),
    );
    await refuses(
      () =>
        applyDraftOps(t.db, userActor, {
          expectedRev: view.rev,
          ops: [add('a06'), restore('999')],
        }),
      invalid(['ops.1', 'not_found']),
    );
    await refuses(
      () =>
        publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev, note: 'x'.repeat(501) }),
      invalid(['note', 'too_long']),
    );
    await refuses(
      () => publish(t.db, userActor, { baseVersion: 2, expectedRev: view.rev }),
      conflict('stale_base'),
    );
    await refuses(
      () => rollback(t.db, staffActor, { toVersion: 1 }),
      invalid(['toVersion', 'unknown_version']),
    );
    await refuses(
      () =>
        commitVersion(t.db, staffActor, {
          source: 'upgrade',
          expectedVersion: 1,
          pins: [P2],
          doc: { schemaVersion: 1, objects: 'none' },
        }),
      invalid(['objects', 'invalid_shape']),
    );
    await refuses(() => discardDraft(t.db, userActor, { expectedRev: 0 }), conflict('draft_rev'));
    await refuses(
      () =>
        commitVersion(t.db, staffActor, {
          source: 'provision',
          expectedVersion: null,
          pins: [P1],
          doc: customized(),
          storage: 2,
        }),
      conflict('stale_base'),
    );
    expect([await stored(t), await traceOf(t)]).toEqual(before);
  });

  it('writers follow one another: of several draft saves at once exactly one is kept', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    const results = await Promise.allSettled(
      ['a05', 'a06', 'a07', 'a08'].map((n) =>
        applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add(n)] }),
      ),
    );
    const kept = results.filter((r) => r.status === 'fulfilled');
    expect(kept).toHaveLength(1);
    for (const r of results) {
      if (r.status === 'rejected') expect(r.reason).toMatchObject({ reason: 'draft_rev' });
    }
    const s = await stored(t);
    expect(s.state).toMatchObject({ draft: ROWS_MARKER, draft_rev: 1 });
    expect(s.drafts).toHaveLength(1);
    expect(await getDraft(t.db)).toEqual((kept[0] as PromiseFulfilledResult<unknown>).value);
  });

  it('only a reader of the draft fetches its entries; a head without them never answers for it', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('a05')] });
    const [full, light] = await t.db.read(async (tx) => [
      await readHead(tx),
      await readHead(tx, false),
    ]);
    expect(full?.entries?.map((e) => e.id)).toEqual([id('a05')]);
    expect(light).toEqual({ state: full?.state, entries: null });
    // Without the entries the open draft would read as the published document: refused instead.
    await expect(
      t.db.read(async (tx) => draftOf(tx, (await readHead(tx, false)) as never)),
    ).rejects.toThrow(/entries of the open draft/);
    expect((await getPublished(t.db))?.doc).toEqual(customized());
    expect(await listVersions(t.db)).toHaveLength(1);
  });

  it('a marker is refused by the format of a build from before part 4 (fails closed)', () => {
    expect(() => parseConfigDoc(ROWS_MARKER)).toThrow(ConfigFormatError);
    expect(JSON.stringify(ROWS_MARKER)).toBe('{"schemaVersion":2,"stored":"rows"}');
  });

  it('a row of a format this build does not know is refused, never read', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    await sql(
      t,
      `insert into tenant.config_versions (tenant_id, version, doc, pins, source)
       values ($1::uuid, 2, $2::jsonb, $3::jsonb, 'upgrade')`,
      [t.tenantId, JSON.stringify(ROWS_MARKER), JSON.stringify([P1])],
    );
    await sql(
      t,
      `insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
       values ($1::uuid, $2::uuid, 2, 9, $3::jsonb)`,
      [t.tenantId, id('a01'), JSON.stringify(entryOf(customized(), id('a01')))],
    );
    await expect(t.db.read((tx) => readVersionDoc(tx, 2))).rejects.toBeInstanceOf(
      ConfigFormatError,
    );
    expect(await t.db.read((tx) => readVersionDoc(tx, 1))).toEqual(customized());
  });
});

describe('the dispatcher when a tenant moves', () => {
  /** Moves a storage-1 tenant to 2 as a converter would: rows of its versions and its draft. */
  async function moveTo2(t: Tenant) {
    await committed(t, async (c) => {
      const versions = await c.query(`select version, doc from tenant.config_versions`);
      for (const v of versions) {
        const doc = v.doc as ConfigDoc;
        for (const o of doc.objects) {
          await c.query(
            `insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
             values ($1::uuid, $2::uuid, $3, 1, $4::jsonb) on conflict do nothing`,
            [t.tenantId, o.id, v.version, JSON.stringify(o)],
          );
        }
      }
      const [state] = await c.query(
        `select draft, published_version from tenant.config_state for update`,
      );
      if (state?.draft) {
        const published = (versions.find((v) => v.version === state.published_version)?.doc ?? {
          objects: [],
        }) as ConfigDoc;
        const draft = state.draft as ConfigDoc;
        const ids = new Set([...published.objects, ...draft.objects].map((o) => o.id));
        for (const objectId of ids) {
          const mine = entryOf(draft, objectId) ?? null;
          if (JSON.stringify(mine) === JSON.stringify(entryOf(published, objectId) ?? null))
            continue;
          await c.query(
            `insert into tenant.config_draft_entries (tenant_id, object_id, format, entry)
             values ($1::uuid, $2::uuid, 1, $3::jsonb)`,
            [t.tenantId, objectId, mine === null ? null : JSON.stringify(mine)],
          );
        }
      }
      await c.query(
        `update tenant.config_state set storage = 2,
           draft = case when draft is null then null else $1::jsonb end`,
        [JSON.stringify(ROWS_MARKER)],
      );
    });
  }
  /** Runs `fn` once at the seam point given. */
  function once(point: 'read' | 'write', fn: () => Promise<unknown>) {
    const ran = { count: 0 };
    setStoreSeam(async (at) => {
      if (at !== point || ran.count > 0) return;
      ran.count += 1;
      await fn();
    });
    return ran;
  }

  it('a write that guessed storage 1 and reaches the lock after the move lands in storage 2', async () => {
    const t = await tenantWith(customized(), [P1], 1);
    const ran = once('write', () => sql(t, `update tenant.config_state set storage = 2`));
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('a05')] });
    expect(ran.count).toBe(1);
    let s = await stored(t);
    // Wholly in storage 2: the marker in the state row and the one entry as a row.
    expect(s.state).toMatchObject({ storage: 2, draft: ROWS_MARKER, draft_rev: 1 });
    expect(s.drafts.map((d) => d.id)).toEqual([id('a05')]);
    expect(await getDraft(t.db)).toEqual(view);
    // Version 1 is a whole document without rows; the publish writes every entry as rows of 2.
    const ran2 = once('write', async () => {});
    await publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev });
    expect(ran2.count).toBe(1);
    s = await stored(t);
    expect(s.versions.map((v) => v.doc)).toEqual([customized(), ROWS_MARKER]);
    expect(revsOf(s.revs, 2)).toHaveLength(view.doc.objects.length);
    expect((await getPublished(t.db))?.doc).toEqual(view.doc);
    expect((await versionDocs(t)).get(1)).toEqual(customized());
  });

  it('a write that guessed storage 2 and reaches the lock after a move back lands in storage 1', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    once('write', () => sql(t, `update tenant.config_state set storage = 1`));
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('a05')] });
    const s = await stored(t);
    expect(s.state).toMatchObject({ storage: 1, draft: view.doc });
    expect(s.drafts).toEqual([]);
    expect(await getDraft(t.db)).toEqual(view);
  });

  it('a read whose first statement saw storage 1 answers wholly from storage 1 after a move', async () => {
    const t = await tenantWith(customized(), [P1], 1);
    const view = await applyDraftOps(t.db, userActor, {
      expectedRev: 0,
      ops: [add('a05'), restore('402')],
    });
    const ran = once('read', () => moveTo2(t));
    expect(await getDraft(t.db)).toEqual(view);
    expect(ran.count).toBe(1);
    const s = await stored(t);
    expect(s.state).toMatchObject({ storage: 2, draft: ROWS_MARKER });
    expect(s.drafts.map((d) => d.id)).toEqual(['402', 'a05'].map(id));
    // Read again, from storage 2 now: the same draft.
    expect(await getDraft(t.db)).toEqual(view);
  });

  it('a read whose first statement saw storage 2 answers wholly from storage 2 after a move back', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('a05')] });
    const ran = once('read', () =>
      sql(
        t,
        `with d as (delete from tenant.config_draft_entries returning 1)
         update tenant.config_state set storage = 1, draft = $1::jsonb`,
        [JSON.stringify({ schemaVersion: 1, objects: [] })],
      ),
    );
    expect(await getDraft(t.db)).toEqual(view);
    expect(ran.count).toBe(1);
    expect(await getPublished(t.db)).toMatchObject({ version: 1, doc: customized() });
  });
});

describe('a tenant whose versions were written in both forms', () => {
  const setStorage = (t: Tenant, storage: 1 | 2) =>
    sql(t, `update tenant.config_state set storage = $1`, [storage]);
  /** Publishes `ops` on the published version and returns the document that was published. */
  async function publishOps(t: Tenant, ...ops: DraftOp[]): Promise<ConfigDoc> {
    const draft = await getDraft(t.db);
    const view = await applyDraftOps(t.db, userActor, { expectedRev: draft?.rev ?? 0, ops });
    await publish(t.db, userActor, { baseVersion: view.baseVersion, expectedRev: view.rev });
    return view.doc;
  }

  it('reads every version and rolls back to any of them, in either storage', async () => {
    const t = await tenantWith(customized(), [P1], 2);
    const written = new Map<number, ConfigDoc>([[1, customized()]]);
    const copy = (version: number) => written.get(version) as ConfigDoc;
    // v2 in storage 1: a whole document on top of a version stored as rows.
    await setStorage(t, 1);
    written.set(2, await publishOps(t, add('a05'), restore('402')));
    // v3 in storage 2: its rows are written against the rows as of v1, not against v2's document.
    await setStorage(t, 2);
    written.set(3, await publishOps(t, update('a05', fieldBody('G'))));
    let s = await stored(t);
    expect(s.versions.map((v) => v.doc)).toEqual([ROWS_MARKER, copy(2), ROWS_MARKER]);
    expect(revsOf(s.revs, 2)).toEqual([]);
    expect(revsOf(s.revs, 3)).toEqual([
      { id: id('402'), v: 3, format: CONFIG_SCHEMA_VERSION, entry: null },
      { id: id('a05'), v: 3, format: CONFIG_SCHEMA_VERSION, entry: entryOf(copy(3), id('a05')) },
    ]);
    expect(await versionDocs(t)).toEqual(written);
    // Storage 2 rolls back to a version stored as rows and to one stored as a whole document.
    for (const toVersion of [1, 2, 3]) {
      const info = await rollback(t.db, staffActor, { toVersion });
      written.set(info.version, copy(toVersion));
      expect((await getPublished(t.db))?.doc).toEqual(copy(toVersion));
    }
    expect(await versionDocs(t)).toEqual(written);
    // Storage 1 again: a rollback to a version written as rows, then storage 2 on top of it.
    await setStorage(t, 1);
    await rollback(t.db, staffActor, { toVersion: 4 });
    written.set(7, copy(4));
    await setStorage(t, 2);
    written.set(8, await publishOps(t, add('a07')));
    s = await stored(t);
    expect(s.versions.map((v) => (v.doc as { stored?: string }).stored === 'rows')).toEqual([
      ...[true, false, true, true, true, true, false, true],
    ]);
    expect(await versionDocs(t)).toEqual(written);
    expect((await getPublished(t.db))?.doc).toEqual(copy(8));
  });

  it('two provisions at once in different forms leave one tenant wholly in one form', async () => {
    for (const order of [
      [1, 2],
      [2, 1],
      [1, 2],
      [2, 1],
    ] as const) {
      const t = await tenantWith(null);
      const results = await Promise.allSettled(
        order.map((storage) =>
          commitVersion(t.db, staffActor, {
            source: 'provision',
            expectedVersion: null,
            pins: [P1],
            doc: customized(),
            storage,
          }),
        ),
      );
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(lost.reason).toMatchObject({ reason: 'stale_base' });
      const s = await stored(t);
      expect(s.versions).toHaveLength(1);
      if (s.state?.storage === 2) {
        expect(s.versions[0]?.doc).toEqual(ROWS_MARKER);
        expect(s.revs).toHaveLength(customized().objects.length);
      } else {
        expect(s.state?.storage).toBe(1);
        expect(s.versions[0]?.doc).toEqual(customized());
        expect(s.revs).toEqual([]);
      }
      expect((await getPublished(t.db))?.doc).toEqual(customized());
      expect((await traceOf(t)).audit).toHaveLength(1);
    }
  });
});

describe('a storage-1 tenant with a version stored as rows', () => {
  it('reads that version and rolls back to it', async () => {
    const t = await tenantWith(customized(), [P1], 1);
    // Version 2 was written in storage 2 (the tenant was moved there and back): a marker and rows.
    const rowsVersion = structuredClone(customized());
    rowsVersion.objects = rowsVersion.objects.filter((o) => o.id !== id('402'));
    await committed(t, async (c) => {
      await c.query(
        `insert into tenant.config_versions (tenant_id, version, doc, pins, source)
         values ($1::uuid, 2, $2::jsonb, $3::jsonb, 'publish')`,
        [t.tenantId, JSON.stringify(ROWS_MARKER), JSON.stringify([P1])],
      );
      for (const o of customized().objects) {
        await c.query(
          `insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
           values ($1::uuid, $2::uuid, 1, 1, $3::jsonb)`,
          [t.tenantId, o.id, JSON.stringify(o)],
        );
      }
      await c.query(
        `insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
         values ($1::uuid, $2::uuid, 2, 1, null)`,
        [t.tenantId, id('402')],
      );
      await c.query(`update tenant.config_state set published_version = 2`);
    });
    expect(await getPublished(t.db)).toMatchObject({ version: 2, doc: rowsVersion });
    expect((await getDraft(t.db))?.doc).toEqual(rowsVersion);
    // A storage-1 publish on top of it writes a whole document.
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [add('a05')] });
    await publish(t.db, userActor, { baseVersion: 2, expectedRev: view.rev });
    await rollback(t.db, staffActor, { toVersion: 2, note: 'back' });
    const s = await stored(t);
    expect(s.state).toMatchObject({ storage: 1 });
    expect(s.versions.map((v) => v.doc)).toEqual([
      customized(),
      ROWS_MARKER,
      view.doc,
      rowsVersion,
    ]);
    expect(await getPublished(t.db)).toMatchObject({
      version: 4,
      source: 'rollback',
      doc: rowsVersion,
    });
    expect(await versionDocs(t)).toEqual(
      new Map([
        [1, customized()],
        [2, rowsVersion],
        [3, view.doc],
        [4, rowsVersion],
      ]),
    );
  });
});
