// The move between the storages (T04S07, docs/design/part-04.md 3.5, 9 "Conversion rehearsal"):
// every conversion fixture built in storage 1 and moved with `toRows` reads back as it did, with
// `config_versions` untouched; a second move changes nothing; `toDocuments` brings it back with
// one more version. A broken tenant is rolled back whole. A tenant goes back and forth with
// versions written in both forms, and a reader that runs while a tenant moves answers wholly
// from one form. T04S17 adds the second half (step 0401 and the rehearsal of the overrides).
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type ConfigDoc, type DraftOp, materialize } from '../../src/index.ts';
import { ConfigConversionError, toDocuments, toRows } from '../../src/server/convert.ts';
import {
  applyDraftOps,
  getDraft,
  getPublished,
  publish,
  rollback,
} from '../../src/server/index.ts';
import { ROWS_MARKER } from '../../src/server/object-store.ts';
import { setStoreSeam } from '../../src/server/store.ts';
import {
  CRM,
  docOf,
  id,
  layerOf,
  publishFixtures,
  purgeTenants,
  staffActor,
  type Tenant,
  tenantWith,
  traceOf,
  userActor,
} from '../contract/helpers.ts';
import {
  asTenantAdmin,
  buildStorage1,
  convertFixture,
  convertFixtureNames,
  migratorDb,
  publishConvertTemplates,
  readsOf,
  storedOf,
  versionDocs,
} from './convert-support.ts';

const en = (text: string) => ({ en: text });
const addField = (n: string, name = 'Added'): DraftOp =>
  ({
    op: 'add',
    object: {
      id: id(n),
      kind: 'field',
      key: `x_f${n}`,
      body: { typeId: id('102'), type: 'text', name: en(name), order: 90 },
    },
  }) as DraftOp;
const withoutXmin = <T extends { xmin?: unknown }>(rows: T[]) =>
  rows.map(({ xmin: _xmin, ...rest }) => rest);

beforeAll(() => publishConvertTemplates());
afterEach(() => setStoreSeam(null));
afterAll(() => purgeTenants());

describe('the conversion fixtures', () => {
  it('are at least twelve, one per tenant fixture of v1 and the five cases of the design', () => {
    const names = convertFixtureNames();
    expect(names.length).toBeGreaterThanOrEqual(12);
    for (const name of [
      'v1-tenant-added-field',
      'v1-tenant-customized',
      'v1-tenant-customized-on-v2',
      'v1-tenant-drawer',
      'v1-tenant-empty',
      'v1-tenant-overridden-page',
      'v1-tenant-removed-nav',
      'overrides-all-kinds',
      'override-older-than-template',
      'orphan-and-tombstone',
      'open-draft',
      'thirty-versions',
    ]) {
      expect(names).toContain(name);
    }
    expect(convertFixture('thirty-versions').versions).toHaveLength(30);
    expect(convertFixture('open-draft').draft).toBeDefined();
    const kinds = new Set(
      convertFixture('overrides-all-kinds')
        .versions.at(-1)
        ?.doc.objects.filter((o) => o.base && !o.removed)
        .map((o) => o.kind),
    );
    expect([...kinds].sort()).toEqual(['field', 'nav_item', 'page', 'record_type', 'role']);
  });
});

describe.each(convertFixtureNames())('the fixture %s', (name) => {
  it('moves to rows reading back equal, then once more changes nothing, then goes back', async () => {
    const fx = convertFixture(name);
    const t = await buildStorage1(fx);
    const before = await readsOf(t);
    const storedBefore = await storedOf(t);
    expect(before.published?.version).toBe(fx.versions.length);
    expect(storedBefore.state).toMatchObject({ storage: 1 });

    const moved = await toRows(migratorDb(t));
    expect(moved).toMatchObject({ storage: 2, moved: true, versions: fx.versions.length });
    const after = await readsOf(t);
    expect(after).toEqual(before);
    const stored = await storedOf(t);
    // `config_versions` is byte for byte what it was, and no row of it was rewritten.
    expect(stored.versions).toEqual(storedBefore.versions);
    expect(stored.state).toMatchObject({
      storage: 2,
      published_version: fx.versions.length,
      draft: fx.draft ? ROWS_MARKER : null,
      draft_rev: storedBefore.state?.draft_rev,
    });
    expect(stored.revs).toHaveLength(moved.rows);
    if (fx.draft) expect(stored.drafts.length).toBeGreaterThan(0);
    const trace = await traceOf(t);
    expect(trace.audit.at(-1)).toMatchObject({
      action: 'config.storage',
      detail: { storage: 2, versions: fx.versions.length, rows: moved.rows },
    });
    expect(trace.events.at(-1)).toEqual({
      topic: 'config.storage.changed',
      payload: { storage: 2 },
    });

    // A second move leaves the tenant alone.
    expect(await toRows(migratorDb(t))).toMatchObject({ storage: 2, moved: false, rows: 0 });
    expect(await storedOf(t)).toEqual(stored);

    // The way back: one more version that holds the published document whole.
    const back = await toDocuments(migratorDb(t));
    const version = fx.versions.length + 1;
    expect(back).toMatchObject({ storage: 1, moved: true, version });
    const s1 = await storedOf(t);
    expect(s1.state).toMatchObject({
      storage: 1,
      published_version: version,
      draft: fx.draft ? before.draft?.doc : null,
      draft_base_version: fx.draft ? version : null,
      draft_rev: storedBefore.state?.draft_rev,
    });
    expect(s1.drafts).toEqual([]);
    expect(s1.versions.slice(0, -1)).toEqual(stored.versions);
    expect(s1.revs).toEqual(stored.revs);
    const last = s1.versions.at(-1);
    expect(last).toMatchObject({ version, source: 'upgrade', note: 'storage 1: full document' });
    expect(JSON.parse(String(last?.doc))).toEqual(before.published?.doc);
    expect(await getPublished(t.db)).toMatchObject({
      version,
      source: 'upgrade',
      pins: before.published?.pins,
      doc: before.published?.doc,
    });
    const draft = await getDraft(t.db);
    expect(draft).toEqual({ ...before.draft, baseVersion: version });
    const docs = await versionDocs(t.db);
    expect(new Map([...docs].filter(([v]) => v < version))).toEqual(before.versions);
    const backTrace = await traceOf(t);
    expect(backTrace.audit.at(-1)).toMatchObject({
      action: 'config.storage',
      detail: { storage: 1, version },
    });
    expect(backTrace.events.slice(-2)).toEqual([
      { topic: 'config.storage.changed', payload: { storage: 1 } },
      { topic: 'config.published', payload: { version, source: 'upgrade' } },
    ]);
    // And a second way back leaves it alone.
    expect(await toDocuments(migratorDb(t))).toMatchObject({ storage: 1, moved: false });
    expect(await storedOf(t)).toEqual(s1);
  });
});

describe('a tenant the move cannot prove', () => {
  it('a broken stored version rolls the whole tenant back; it stays in storage 1', async () => {
    const fx = convertFixture('open-draft');
    fx.versions.splice(1, 0, {
      pins: fx.versions[0]?.pins ?? [],
      source: 'publish',
      doc: {
        schemaVersion: 1,
        objects: [{ id: 'not an id', kind: 'page' }],
      } as unknown as ConfigDoc,
    });
    fx.draft = { ...(fx.draft as NonNullable<typeof fx.draft>), baseVersion: 3 };
    const t = await buildStorage1(fx);
    const before = await storedOf(t);
    const refused = toRows(migratorDb(t));
    await expect(refused).rejects.toBeInstanceOf(ConfigConversionError);
    await expect(refused).rejects.toThrow(/config version 2 cannot be read/);
    expect(await storedOf(t)).toEqual(before);
    expect(before.revs).toEqual([]);
  });

  it('rows that read back different roll the whole tenant back; it stays in storage 1', async () => {
    const fx = convertFixture('open-draft');
    const t = await buildStorage1(fx);
    // A row that says something else than version 1 holds, under an object of version 1.
    const first = fx.versions[0]?.doc.objects[0];
    await asTenantAdmin(t, (c) =>
      c.query(
        `insert into tenant.config_object_revs (tenant_id, object_id, from_version, format, entry)
         values ($1::uuid, $2::uuid, 1, 1, null)`,
        [t.tenantId, first?.id],
      ),
    );
    const before = await storedOf(t);
    const reads = await readsOf(t);
    await expect(toRows(migratorDb(t))).rejects.toThrow(
      new RegExp(`config version 1 reads back different from the rows \\(entry ${first?.id}\\)`),
    );
    expect(await storedOf(t)).toEqual(before);
    expect(before.revs).toHaveLength(1);
    expect(await readsOf(t)).toEqual(reads);
  });

  it('a tenant without a configuration is left alone either way', async () => {
    const bare = await tenantWith(null);
    expect(await toRows(migratorDb(bare))).toMatchObject({ storage: null, moved: false });
    expect(await toDocuments(migratorDb(bare))).toMatchObject({ storage: null, moved: false });
    expect((await storedOf(bare)).trace).toEqual({ audit: 0, events: 0 });
  });
});

describe('a tenant that goes back and forth', () => {
  it('reads every version of its whole history as before; no row of the rows is inserted twice or changed', async () => {
    const fx = convertFixture('open-draft');
    const t = await buildStorage1(fx);
    const history = await versionDocs(t.db);
    const expectHistory = async () => {
      const docs = await versionDocs(t.db);
      expect(docs).toEqual(history);
      const published = await getPublished(t.db);
      expect(published?.doc).toEqual(history.get(published?.version ?? 0));
    };
    /** The rows before must all be there, unchanged (same row version). */
    const keepsRows = (before: { revs: unknown[] }, after: { revs: unknown[] }) => {
      for (const row of before.revs) expect(after.revs).toContainEqual(row);
      const keys = after.revs.map((r) => {
        const { id: objectId, v } = r as { id: string; v: number };
        return `${objectId}@${v}`;
      });
      expect(new Set(keys).size).toBe(keys.length);
    };

    await toRows(migratorDb(t));
    // In storage 2: the open draft is published; this version is written as rows.
    let draft = await getDraft(t.db);
    const v3 = await publish(t.db, userActor, {
      baseVersion: draft?.baseVersion ?? 0,
      expectedRev: draft?.rev ?? 0,
    });
    expect(v3.version).toBe(3);
    history.set(3, draft?.doc ?? null);
    let stored = await storedOf(t);
    expect(JSON.parse(String(stored.versions.at(-1)?.doc))).toEqual(ROWS_MARKER);

    // Back to storage 1: version 4 holds version 3 whole.
    await toDocuments(migratorDb(t));
    history.set(4, history.get(3) ?? null);
    await expectHistory();
    // In storage 1, a publish and a rollback to the version written as rows.
    draft = await getDraft(t.db);
    const view = await applyDraftOps(t.db, userActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [addField('e01')],
    });
    await publish(t.db, userActor, { baseVersion: 4, expectedRev: view.rev });
    history.set(5, view.doc);
    await rollback(t.db, staffActor, { toVersion: 3 });
    history.set(6, history.get(3) ?? null);
    stored = await storedOf(t);
    expect(JSON.parse(String(stored.versions.at(-1)?.doc))).toEqual(history.get(3));
    expect(stored.state).toMatchObject({ storage: 1 });
    await expectHistory();

    // To rows again: only the versions written in storage 1 since get rows.
    const again = await toRows(migratorDb(t));
    expect(again).toMatchObject({ moved: true, versions: 6 });
    let after = await storedOf(t);
    keepsRows(stored, after);
    expect(after.revs.filter((r) => Number((r as { v: number }).v) < 4)).toEqual(
      stored.revs.filter((r) => Number((r as { v: number }).v) < 4),
    );
    // Version 4 (the way back, equal to version 3) got no row; 5 and 6 got theirs.
    const added = after.revs.map((r) => Number((r as { v: number }).v)).filter((v) => v >= 4);
    expect([...new Set(added)]).toEqual([5, 6]);
    expect(added).toHaveLength(again.rows);
    expect(withoutXmin(after.versions)).toEqual(withoutXmin(stored.versions));
    expect(after.versions).toEqual(stored.versions);
    await expectHistory();

    // Any number of times more.
    for (let round = 0; round < 2; round += 1) {
      const rows = after;
      const back = await toDocuments(migratorDb(t));
      history.set(back.version ?? 0, history.get((back.version ?? 1) - 1) ?? null);
      await expectHistory();
      await toRows(migratorDb(t));
      after = await storedOf(t);
      keepsRows(rows, after);
      expect(after.versions.slice(0, -1)).toEqual(rows.versions);
      await expectHistory();
    }
    const final = await getDraft(t.db);
    expect(final?.open).toBe(false);
  });

  it('keeps an open draft, its revision and its author across both moves', async () => {
    const t = await buildStorage1(convertFixture('open-draft'));
    const draft = await getDraft(t.db);
    expect(draft?.open).toBe(true);
    for (let round = 0; round < 2; round += 1) {
      await toRows(migratorDb(t));
      expect(await getDraft(t.db)).toEqual({ ...draft, baseVersion: draft?.baseVersion });
      const back = await toDocuments(migratorDb(t));
      const after = await getDraft(t.db);
      expect(after).toEqual({ ...draft, baseVersion: back.version });
      if (draft) draft.baseVersion = back.version ?? 0;
    }
    // The draft is still the one an editor holds: a save with its revision is accepted.
    const view = await applyDraftOps(t.db, userActor, {
      expectedRev: draft?.rev ?? 0,
      ops: [addField('e02')],
    });
    expect(view.rev).toBe((draft?.rev ?? 0) + 1);
  });
});

describe('a tenant with patch entries (T04S15)', () => {
  it('goes back to storage 1 with every patch entry of the version and of the draft as its whole body', async () => {
    await publishFixtures('crm-template-v1');
    const P1 = { templateId: CRM, version: 1 };
    const t = await tenantWith(docOf('tenant-customized'), [P1], 2);
    const notes = { typeId: id('102'), type: 'longText', name: en('Memo'), order: 50 };
    let view = await applyDraftOps(t.db, userActor, {
      expectedRev: 0,
      ops: [{ op: 'update', id: id('206'), body: notes } as DraftOp],
    });
    await publish(t.db, userActor, { baseVersion: 1, expectedRev: view.rev });
    const legacy = docOf('tenant-customized').objects.find((o) => o.id === id('402'));
    const mine = { ...(legacy?.body as object), title: en('Mine') };
    view = await applyDraftOps(t.db, userActor, {
      expectedRev: view.rev + 1,
      ops: [{ op: 'update', id: id('402'), body: mine } as DraftOp],
    });
    const published = await getPublished(t.db);
    expect(JSON.stringify(published?.doc)).toContain('"patch"');
    const layers = [layerOf('crm-template-v1')];
    const whole = materialize(layers, published?.doc);

    const back = await toDocuments(migratorDb(t));
    expect(back).toMatchObject({ storage: 1, moved: true, version: 3 });
    const stored = await storedOf(t);
    const v3 = JSON.parse(String(stored.versions.at(-1)?.doc));
    expect(v3).toEqual(whole);
    expect(JSON.stringify(v3)).not.toContain('"patch"');
    expect(stored.state).toMatchObject({ storage: 1 });
    const draft = (stored.state as { draft: unknown }).draft;
    expect(JSON.stringify(draft)).not.toContain('"patch"');
    expect(draft).toEqual(view.doc);
    expect((await getPublished(t.db))?.doc).toEqual(whole);
    expect((await getDraft(t.db))?.doc).toEqual(view.doc);
  });
});

describe('a reader while the tenant moves', () => {
  /** Runs `move` once, between the reader's first statement and the rest. */
  function during(move: () => Promise<unknown>) {
    const ran = { count: 0 };
    setStoreSeam(async (at) => {
      if (at !== 'read' || ran.count > 0) return;
      ran.count += 1;
      await move();
    });
    return ran;
  }

  for (const reader of ['getPublished', 'getDraft'] as const) {
    const read = (t: Tenant) => (reader === 'getPublished' ? getPublished(t.db) : getDraft(t.db));

    it(`${reader} while toRows commits answers wholly from storage 1`, async () => {
      const t = await buildStorage1(convertFixture('open-draft'));
      const before = await read(t);
      const ran = during(() => toRows(migratorDb(t)));
      const answer = await read(t);
      expect(ran.count).toBe(1);
      expect((await storedOf(t)).state).toMatchObject({ storage: 2 });
      setStoreSeam(null);
      const after = await read(t);
      expect(answer).toEqual(before);
      expect(after).toEqual(before);
    });

    it(`${reader} while toDocuments commits answers wholly from storage 2`, async () => {
      const t = await buildStorage1(convertFixture('open-draft'));
      await toRows(migratorDb(t));
      const before = await read(t);
      const ran = during(() => toDocuments(migratorDb(t)));
      const answer = await read(t);
      expect(ran.count).toBe(1);
      expect((await storedOf(t)).state).toMatchObject({ storage: 1 });
      setStoreSeam(null);
      const after = await read(t);
      // The version number moves on; what is read is the same, from one form or the other.
      expect([before, after]).toContainEqual(answer);
      expect(answer).toEqual(before);
      expect(after?.doc).toEqual(before?.doc);
    });
  }
});
