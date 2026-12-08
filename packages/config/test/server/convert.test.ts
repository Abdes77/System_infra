// The move between the storages (T04S07, docs/design/part-04.md 3.5, 9 "Conversion rehearsal"):
// every conversion fixture built in storage 1 and moved with `toRows` reads back as it did, with
// `config_versions` untouched; a second move changes nothing; `toDocuments` brings it back with
// one more version. A broken tenant is rolled back whole. A tenant goes back and forth with
// versions written in both forms, and a reader that runs while a tenant moves answers wholly
// from one form.
//
// The second half (T04S17, KF9b): online step 0401's `toPatches` on every fixture after `toRows`:
// the versions from before read back equal and their rows are untouched; the live objects and
// `resolveConfig` for three role sets are equal before and after; a second run changes nothing;
// `rollback` to the version before brings the legacy entries back exactly; `toDocuments` gives
// storage 1 back with whole bodies. A round trip through both forms with patches, and a tenant
// whose proof fails, which writes nothing. The suite prints the line `KF9b: ...`.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigLayer,
  type DraftOp,
  effectiveConfig,
  FEATURE_KEYS,
  isPatchEntry,
  materialize,
  type Pin,
  resolveConfig,
} from '../../src/index.ts';
import {
  ConfigConversionError,
  legacyOverridesOf,
  NOTE_PATCHES,
  toDocuments,
  toPatches,
  toRows,
} from '../../src/server/convert.ts';
import {
  applyDraftOps,
  getDraft,
  getPublished,
  getStoredDraft,
  publish,
  rollback,
} from '../../src/server/index.ts';
import { ROWS_MARKER } from '../../src/server/object-store.ts';
import { setStoreSeam } from '../../src/server/store.ts';
import { layersOf } from '../../src/server/tenant-store.ts';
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
  USER,
  userActor,
} from '../contract/helpers.ts';
import {
  asTenantAdmin,
  buildStorage1,
  type ConvertFixture,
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

// ---------- the second half: whole-body overrides to patches (T04S17, KF9b) ----------

/** What a person sees of a stack: per live object its kind, key and body. */
type Live = Map<string, { kind: string; key: string; body: unknown }>;
interface Seen {
  published: Live;
  draft: Live | null;
  /** `resolveConfig` of the published stack for no role, one role and every role. */
  resolved: unknown[];
}

const kf9b = { fixtures: 0, overrides: 0, differing: 0 };

const liveOf = (layers: readonly ConfigLayer[], doc: ConfigDoc): Live =>
  new Map(
    effectiveConfig({ layers, doc }).objects.map((o) => [
      o.id,
      { kind: o.kind, key: o.key, body: o.body },
    ]),
  );

/** What the tenant shows now: the published stack, the open draft and three resolutions. */
async function seenOf(t: Tenant): Promise<Seen> {
  const published = await getPublished(t.db);
  if (!published) throw new Error('the tenant has no published version');
  const layers = await layersOf(published.pins);
  const stored = await getStoredDraft(t.db);
  const view = await getDraft(t.db);
  const live = liveOf(layers, published.doc);
  const roles = [...live].filter(([, o]) => o.kind === 'role').map(([roleId]) => roleId);
  const input = { layers, doc: published.doc, features: FEATURE_KEYS };
  return {
    published: live,
    draft: stored && view ? liveOf(await layersOf(view.pins), stored) : null,
    resolved: [[], roles.slice(0, 1), roles].map((set) => resolveConfig(input, set, { id: USER })),
  };
}

/** The live objects in which two stacks differ (ids); the test counts them for KF9b. */
function differing(before: Live | null, after: Live | null): string[] {
  if (before === null || after === null) return before === after ? [] : ['the draft'];
  const ids: string[] = [];
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const [x, y] = [before.get(id), after.get(id)];
    if (
      !x ||
      !y ||
      x.kind !== y.kind ||
      x.key !== y.key ||
      JSON.stringify(canon(x.body)) !== JSON.stringify(canon(y.body))
    ) {
      ids.push(id);
    }
  }
  return ids;
}
const canon = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canon);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .filter((k) => (value as Record<string, unknown>)[k] !== undefined)
        .sort()
        .map((k) => [k, canon((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
};

/** Compares what the tenant shows with `before`; counts and asserts every differing object. */
async function expectSeen(t: Tenant, before: Seen, when: string): Promise<void> {
  const now = await seenOf(t);
  const ids = [
    ...differing(before.published, now.published),
    ...differing(before.draft, now.draft),
  ];
  kf9b.differing += ids.length;
  expect(ids, `${when}: differing live objects`).toEqual([]);
  expect(now.resolved, `${when}: resolveConfig for three role sets`).toEqual(before.resolved);
}

/** Every whole-body override of an object live below (entries with `base` and `body`). */
function legacyIn(layers: readonly ConfigLayer[], doc: ConfigDoc | null): string[] {
  if (!doc) return [];
  const below = new Set(
    effectiveConfig({ layers, doc: { schemaVersion: 2, objects: [] } }).objects.map((o) => o.id),
  );
  return doc.objects
    .filter((o) => o.base && !isPatchEntry(o) && o.removed !== true && o.body !== undefined)
    .filter((o) => below.has(o.id))
    .map((o) => o.id);
}

/** The legacy overrides of the published version and of the stored draft. */
async function legacyOf(t: Tenant): Promise<{ published: string[]; draft: string[] }> {
  const published = await getPublished(t.db);
  const stored = await getStoredDraft(t.db);
  const view = await getDraft(t.db);
  return {
    published: legacyIn(await layersOf(published?.pins ?? []), published?.doc ?? null),
    draft: stored && view ? legacyIn(await layersOf(view.pins as Pin[]), stored) : [],
  };
}

/** The entries of a document by id (a document in storage 1 keeps the order it was given). */
const byId = (doc: ConfigDoc | null | undefined) => new Map(doc?.objects.map((o) => [o.id, o]));
const hasPatch = (value: unknown) => JSON.stringify(value).includes('"patch"');

describe.each(convertFixtureNames())('the fixture %s to patches (KF9b)', (name) => {
  it('converts its overrides without changing what anyone sees; again changes nothing; rollback and the way back keep it', async () => {
    const fx = convertFixture(name);
    const n = fx.versions.length;
    const t = await buildStorage1(fx);
    const seen = await seenOf(t);
    await toRows(migratorDb(t));
    await expectSeen(t, seen, 'after toRows');
    const history = await versionDocs(t.db);
    const stored = await storedOf(t);
    const legacy = await legacyOf(t);
    const draftBefore = await getDraft(t.db);
    const expected = legacy.published.length + legacy.draft.length;

    const result = await toPatches(migratorDb(t));
    kf9b.fixtures += 1;
    kf9b.overrides +=
      result.overrides +
      result.removed +
      (result.draft?.overrides ?? 0) +
      (result.draft?.removed ?? 0);
    const after = await storedOf(t);
    if (legacy.published.length === 0 && legacy.draft.length === 0) {
      // Nothing to convert: no version, no audit row, no row at all.
      expect(result).toMatchObject({ storage: 2, converted: false, version: null });
      expect(after).toEqual(stored);
      return;
    }
    expect(result.overrides + result.removed).toBe(legacy.published.length);
    expect(result).toMatchObject({
      storage: 2,
      converted: true,
      version: legacy.published.length > 0 ? n + 1 : null,
    });
    expect(expected).toBeGreaterThan(0);
    await expectSeen(t, seen, 'after toPatches');
    // Nothing whole is left of an object live below, in the version or the draft.
    expect(await legacyOf(t)).toEqual({ published: [], draft: [] });
    expect(await legacyOverridesOf(t.db)).toEqual({ storage: 2, published: [], draft: [] });

    // Every version from before reads back equal; none of their rows was touched.
    const docs = await versionDocs(t.db);
    expect(new Map([...docs].filter(([v]) => v <= n))).toEqual(history);
    expect(after.versions.slice(0, n)).toEqual(stored.versions);
    for (const row of stored.revs) expect(after.revs).toContainEqual(row);
    expect(after.revs.filter((r) => Number((r as { v: number }).v) <= n)).toEqual(stored.revs);
    const version = n + 1;
    expect(after.versions.at(-1)).toMatchObject({
      version,
      source: 'upgrade',
      note: NOTE_PATCHES,
      pins: stored.versions.at(-1)?.pins,
    });
    expect(JSON.parse(String(after.versions.at(-1)?.doc))).toEqual(ROWS_MARKER);
    expect(after.state).toMatchObject({ storage: 2, published_version: version });
    const converted = docs.get(version);
    expect(hasPatch(converted)).toBe(true);
    for (const id of legacy.published) {
      const entry = converted?.objects.find((o) => o.id === id);
      if (entry) {
        expect(isPatchEntry(entry), `${id} is a patch entry`).toBe(true);
        const was = history.get(n)?.objects.find((o) => o.id === id);
        expect(entry.rev).toBe((was?.rev ?? 0) + 1);
      }
    }
    // Orphans and tombstones stay as they were.
    for (const was of history.get(n)?.objects ?? []) {
      if (!legacy.published.includes(was.id)) {
        expect(converted?.objects.find((o) => o.id === was.id)).toEqual(was);
      }
    }
    if (draftBefore?.open) {
      const draftNow = await getDraft(t.db);
      expect(draftNow).toMatchObject({
        open: true,
        baseVersion: version,
        rev: draftBefore.rev + 1,
      });
      expect(draftNow?.updatedBy).toBe(draftBefore.updatedBy);
    }
    const trace = await traceOf(t);
    expect(trace.audit.at(-1)).toMatchObject({
      action: 'config.convert',
      detail: {
        version,
        converted: result.overrides,
        removed: result.removed,
      },
    });
    expect(trace.events.at(-1)).toEqual({
      topic: 'config.published',
      payload: { version, source: 'upgrade' },
    });

    // A second conversion leaves the tenant alone.
    expect(await toPatches(migratorDb(t))).toMatchObject({ storage: 2, converted: false });
    expect(await storedOf(t)).toEqual(after);
    expect(await traceOf(t)).toEqual(trace);

    // Rollback to the version before the conversion: the legacy entries exactly.
    await rollback(t.db, staffActor, { toVersion: n });
    expect(byId((await getPublished(t.db))?.doc)).toEqual(byId(history.get(n)));
    await expectSeen(t, seen, 'after the rollback');
    // Converted again, then the way back: storage 1 with whole-body overrides.
    expect(await toPatches(migratorDb(t))).toMatchObject({ converted: true, version: n + 3 });
    await expectSeen(t, seen, 'after the second toPatches');
    const back = await toDocuments(migratorDb(t));
    expect(back).toMatchObject({ storage: 1, moved: true, version: n + 4 });
    const s1 = await storedOf(t);
    expect(s1.state).toMatchObject({ storage: 1, published_version: n + 4 });
    expect(hasPatch(s1.versions.at(-1)?.doc)).toBe(false);
    expect(hasPatch((s1.state as { draft: unknown }).draft)).toBe(false);
    expect(await legacyOf(t)).toEqual(legacy);
    await expectSeen(t, seen, 'after toDocuments');
  });
});

describe('a tenant with patches that goes back and forth (KF9b)', () => {
  it('reads every version of its history as before; the moves never change what it shows', async () => {
    const t = await buildStorage1(convertFixture('open-draft'));
    const seen = await seenOf(t);
    const moved = async (move: () => Promise<unknown>, when: string) => {
      const before = await seenOf(t);
      await move();
      await expectSeen(t, before, when);
    };
    const history = await versionDocs(t.db);
    const expectHistory = async () => {
      const docs = await versionDocs(t.db);
      expect(new Map([...docs].filter(([v]) => history.has(v)))).toEqual(history);
      for (const [v, doc] of docs) if (!history.has(v)) history.set(v, doc);
    };

    await moved(() => toRows(migratorDb(t)), 'toRows');
    await expectHistory();
    await moved(() => toPatches(migratorDb(t)), 'toPatches');
    await expectSeen(t, seen, 'toPatches against the start');
    await expectHistory();
    const converted = (await getPublished(t.db))?.version ?? 0;
    expect(hasPatch(history.get(converted))).toBe(true);
    await moved(() => toDocuments(migratorDb(t)), 'toDocuments');
    await expectSeen(t, seen, 'toDocuments against the start');
    await expectHistory();

    // In storage 1: the open draft is published, then a rollback to the version of storage 2.
    const draft = await getDraft(t.db);
    const published = await publish(t.db, userActor, {
      baseVersion: draft?.baseVersion ?? 0,
      expectedRev: draft?.rev ?? 0,
    });
    await expectHistory();
    await rollback(t.db, staffActor, { toVersion: converted });
    await expectSeen(t, { ...seen, draft: null }, 'the rollback to the converted version');
    await expectHistory();
    expect((await storedOf(t)).state).toMatchObject({ storage: 1 });
    expect(published.version).toBeLessThan((await getPublished(t.db))?.version ?? 0);

    await moved(() => toRows(migratorDb(t)), 'toRows again');
    await expectHistory();
    await moved(() => toPatches(migratorDb(t)), 'toPatches again');
    await expectHistory();
    expect(await legacyOverridesOf(t.db)).toEqual({ storage: 2, published: [], draft: [] });
    expect((await storedOf(t)).state).toMatchObject({ storage: 2 });
  });
});

describe('a tenant whose proof fails (KF9b)', () => {
  /**
   * An override that cannot be stored as a patch: under the id of a template nav item the tenant left alone,
   * a role (a stored override of another kind). No patch on a nav item gives a role back, so the
   * live objects after would differ.
   */
  function withForeignOverride(): ConvertFixture {
    const fx = convertFixture('v1-tenant-customized');
    const last = fx.versions.at(-1) as ConvertFixture['versions'][number];
    const below = effectiveConfig({
      layers: [layerOf('crm-template-v1')],
      doc: { schemaVersion: 2, objects: [] },
    }).objects;
    const taken = new Set(last.doc.objects.map((o) => o.id));
    const nav = below.find((o) => o.kind === 'nav_item' && !taken.has(o.id));
    const role = below.find((o) => o.kind === 'role');
    if (!nav || !role) throw new Error('the template has no nav item or role');
    last.doc.objects.push({
      id: nav.id,
      kind: 'role',
      key: nav.key,
      rev: 1,
      base: { layer: CRM, rev: nav.rev },
      body: role.body,
    } as ConfigDoc['objects'][number]);
    return fx;
  }

  it('writes nothing, names the object and leaves the tenant as it was', async () => {
    const t = await buildStorage1(withForeignOverride());
    await toRows(migratorDb(t));
    const seen = await seenOf(t);
    const before = await storedOf(t);
    const legacy = await legacyOf(t);
    expect(legacy.published.length).toBeGreaterThan(1);
    const refused = toPatches(migratorDb(t));
    await expect(refused).rejects.toBeInstanceOf(ConfigConversionError);
    await expect(refused).rejects.toThrow(
      /^config version 3 cannot be stored as patches \(.+\); nothing was written$/,
    );
    expect(await storedOf(t)).toEqual(before);
    await expectSeen(t, seen, 'after the refused conversion');
    expect(await legacyOverridesOf(t.db)).toMatchObject({ published: legacy.published });
  });

  it('an override equal to its object below but under another key: nothing is written', async () => {
    const fx = convertFixture('v1-tenant-added-field');
    const last = fx.versions.at(-1) as ConvertFixture['versions'][number];
    const taken = new Set(last.doc.objects.map((o) => o.id));
    const role = layerOf('crm-template-v1').doc.objects.find(
      (o) => o.kind === 'role' && !taken.has(o.id),
    );
    if (!role || role.removed) throw new Error('the template has no role');
    // Removing the entry (its body is the body below) would bring the template's key back.
    last.doc.objects.push({
      ...role,
      key: `${role.key}_ours`,
      base: { layer: CRM, rev: role.rev },
    } as ConfigDoc['objects'][number]);
    const t = await buildStorage1(fx);
    await toRows(migratorDb(t));
    const seen = await seenOf(t);
    const before = await storedOf(t);
    await expect(toPatches(migratorDb(t))).rejects.toThrow(
      new RegExp(
        `^config version 2 would show 1 object\\(s\\) differently as patches \\(object ${role.id}\\); nothing was written$`,
      ),
    );
    expect(await storedOf(t)).toEqual(before);
    await expectSeen(t, seen, 'after the refused conversion');
  });

  it('a tenant in storage 1 is skipped; one without a configuration is left alone', async () => {
    const t = await buildStorage1(convertFixture('v1-tenant-customized'));
    const before = await storedOf(t);
    expect(await toPatches(migratorDb(t))).toMatchObject({ storage: 1, converted: false });
    expect(await storedOf(t)).toEqual(before);
    const bare = await tenantWith(null);
    expect(await toPatches(migratorDb(bare))).toMatchObject({ storage: null, converted: false });
    expect((await storedOf(bare)).trace).toEqual({ audit: 0, events: 0 });
  });
});

describe('an open draft that alone holds a whole-body override', () => {
  it('is converted on its own: no version, draft_rev rises, the draft shows the same', async () => {
    const fx = convertFixture('v1-tenant-added-field');
    const last = fx.versions.at(-1) as ConvertFixture['versions'][number];
    const page = layerOf('crm-template-v1').doc.objects.find((o) => o.kind === 'page');
    if (!page || page.removed) throw new Error('the template has no page');
    const body = page.body as { title: Record<string, string> };
    const override = {
      ...page,
      base: { layer: CRM, rev: page.rev },
      body: { ...body, title: en('Ours') },
    } as ConfigDoc['objects'][number];
    fx.draft = {
      baseVersion: fx.versions.length,
      pins: last.pins,
      rev: 4,
      doc: { ...last.doc, objects: [...last.doc.objects, override] },
    };
    const t = await buildStorage1(fx);
    await toRows(migratorDb(t));
    const seen = await seenOf(t);
    const before = await storedOf(t);
    expect((await legacyOf(t)).draft).toEqual([page.id]);

    const result = await toPatches(migratorDb(t));
    expect(result).toEqual({
      storage: 2,
      converted: true,
      version: null,
      overrides: 0,
      removed: 0,
      draft: { overrides: 1, removed: 0, rev: 5 },
    });
    await expectSeen(t, seen, 'after the draft was converted');
    const after = await storedOf(t);
    expect(after.versions).toEqual(before.versions);
    expect(after.revs).toEqual(before.revs);
    expect(after.state).toMatchObject({ draft_rev: 5, draft_base_version: fx.versions.length });
    const stored = await getStoredDraft(t.db);
    const entry = stored?.objects.find((o) => o.id === page.id);
    expect(entry && isPatchEntry(entry)).toBe(true);
    expect(entry).toMatchObject({ rev: page.rev + 1, base: { layer: CRM, rev: page.rev } });
    expect((await getDraft(t.db))?.doc.objects.find((o) => o.id === page.id)?.body).toEqual(
      override.body,
    );
    const trace = await traceOf(t);
    expect(trace.audit.at(-1)).toMatchObject({
      action: 'config.convert',
      detail: {
        version: null,
        converted: 0,
        removed: 0,
        draft: { rev: 5, converted: 1, removed: 0 },
      },
    });
    expect(trace.events.at(-1)).toEqual({ topic: 'config.draft.changed', payload: { rev: 5 } });
    // The draft is still the one an editor holds, at its new revision.
    const view = await applyDraftOps(t.db, userActor, { expectedRev: 5, ops: [addField('e03')] });
    expect(view.rev).toBe(6);
  });
});

describe('an open draft on newer pins than the published version (an upgrade in the draft)', () => {
  it('converts the override it did not touch on its own pins: the draft and the version show the same', async () => {
    const fx = convertFixture('v1-tenant-added-field');
    const last = fx.versions.at(-1) as ConvertFixture['versions'][number];
    const v1 = layerOf('crm-template-v1');
    const v2 = layerOf('crm-template-v2');
    // A page the template changed in version 2 (a column more), overridden in version 1 by its
    // title alone: as a patch against version 1 it would show version 2's column in the draft.
    const page = v1.doc.objects.find((o) => o.kind === 'page' && o.key === 'deal_list');
    const newer = v2.doc.objects.find((o) => o.id === page?.id);
    if (!page || page.removed || !newer || newer.removed) throw new Error('no page deal_list');
    expect(newer.body).not.toEqual(page.body);
    const body = page.body as { title: Record<string, string> };
    const override = {
      ...page,
      base: { layer: CRM, rev: page.rev },
      body: { ...body, title: en('Our deals') },
    } as ConfigDoc['objects'][number];
    last.doc = { ...last.doc, objects: [...last.doc.objects, override] };
    fx.draft = {
      baseVersion: fx.versions.length,
      pins: [{ templateId: CRM, version: v2.version }],
      rev: 3,
      doc: last.doc,
    };
    const t = await buildStorage1(fx);
    await toRows(migratorDb(t));
    const seen = await seenOf(t);
    expect(await legacyOf(t)).toEqual({ published: [page.id], draft: [page.id] });
    // Untouched by the draft: it follows its base.
    expect((await getStoredDraft(t.db))?.objects.find((o) => o.id === page.id)).toEqual(override);

    const result = await toPatches(migratorDb(t));
    expect(result).toMatchObject({
      storage: 2,
      converted: true,
      version: fx.versions.length + 1,
      overrides: 1,
      removed: 0,
      draft: { overrides: 1, removed: 0, rev: 4 },
    });
    await expectSeen(t, seen, 'after toPatches with an upgrade in the draft');
    expect(await legacyOverridesOf(t.db)).toEqual({ storage: 2, published: [], draft: [] });
    const draftEntry = (await getStoredDraft(t.db))?.objects.find((o) => o.id === page.id);
    expect(draftEntry && isPatchEntry(draftEntry)).toBe(true);
    expect(draftEntry).toMatchObject({ base: { layer: CRM, rev: newer.rev } });
    const view = await getDraft(t.db);
    expect(view).toMatchObject({ open: true, baseVersion: fx.versions.length + 1, rev: 4 });
    expect(view?.doc.objects.find((o) => o.id === page.id)?.body).toEqual(override.body);
    // Again: nothing left to convert.
    expect(await toPatches(migratorDb(t))).toMatchObject({ converted: false });
  });
});

describe('KF9b', () => {
  it('every fixture converted with 0 differing objects', () => {
    const line = `KF9b: ${kf9b.fixtures} fixtures, ${kf9b.overrides} overrides converted, ${kf9b.differing} differing objects`;
    process.stdout.write(`${line}\n`);
    expect(kf9b.fixtures).toBe(convertFixtureNames().length);
    expect(kf9b.overrides).toBeGreaterThan(0);
    expect(kf9b.differing).toBe(0);
  });
});
