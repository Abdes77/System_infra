// Several pins in the stores (Q48.805; configuration.md §3.1, §7.16): `commitVersion` of both forms
// takes every list in the order of design D1 and refuses every other one by name, without a trace.
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigDoc, LayerManifest, Pin, RawLayer } from '../../src/contract.ts';
import { effectiveConfig, PINS_MAX } from '../../src/index.ts';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  listVersions,
  loadConfigInput,
} from '../../src/server/index.ts';
import {
  asAdmin,
  invalid,
  purgeTenants,
  refuses,
  staffActor,
  type Tenant,
  tenantWith,
  traceOf,
  userActor,
} from '../contract/helpers.ts';
import {
  changed,
  emptyBase,
  objectOf,
  ownSamples,
  packLayer,
  pinOf,
  publishLayer,
} from './publish.ts';

const EMPTY: ConfigDoc = { schemaVersion: 2, objects: [] };
const tail = newId().replaceAll('-', '').slice(-10);
const { alpha, beta, pack } = ownSamples();

/** A module with one record type and nothing that depends on another layer. */
function part(n: number, rank: number): RawLayer {
  const [templateId, typeId] = [newId(), newId()];
  const key = `part_${n}_${tail}`;
  const name = { en: `Part ${n}` };
  const type = { name, pluralName: name, storage: 'json' };
  return {
    templateId,
    version: 1,
    kind: 'module',
    key,
    doc: {
      schemaVersion: 2,
      objects: [{ id: typeId, kind: 'record_type', key: `part_${n}`, rev: 1, body: type }],
    },
    manifest: {
      ...(alpha.manifest as LayerManifest),
      ...{ id: templateId, key, name, rank, requires: {}, roles: [], when: {}, words: false },
      ...{ types: { [typeId]: 'unit' }, options: {}, extensible: {} },
    },
    pack: null,
  };
}

const [start, other] = [emptyBase(), emptyBase()];
/** Ranks 20 to 23, two parts on each: the second of a rank stands by its key alone. */
const parts = Array.from({ length: 8 }, (_, i) => part(i, 20 + Math.floor(i / 2)));
const [first, second, third] = parts as [RawLayer, RawLayer, RawLayer];
const third2 = changed(third, 2, (copy) => {
  objectOf(copy, 'part_2').body.name = { en: 'Part 2, second version' };
});
if (!pack.pack) throw new Error('no pack');
const earlier = packLayer(pack.pack, `earlier_${tail}`, [alpha, beta]);
// The fields of two packs have one key; here only the words matter.
earlier.doc = EMPTY;

beforeAll(async () => {
  const all = [start, other, alpha, beta, ...parts, third2, earlier, pack];
  for (const raw of all) await publishLayer(raw);
});
afterAll(() => purgeTenants());

const pins = (...raws: RawLayer[]): Pin[] => raws.map(pinOf);
const TWELVE = pins(start, alpha, beta, ...parts, pack);

describe.each([1, 2] as const)('commitVersion with several pins, storage %i', (storage) => {
  const tenantOn = (list: Pin[]) => tenantWith(EMPTY, list, storage);
  const provision = (t: Tenant, list: Pin[]) =>
    commitVersion(t.db, staffActor, {
      ...{ source: 'provision', expectedVersion: null, pins: list, doc: EMPTY, storage },
    });
  const upgrade = (t: Tenant, expectedVersion: number, list: Pin[], note?: string) =>
    commitVersion(t.db, staffActor, {
      ...{ source: 'upgrade', expectedVersion, pins: list, doc: EMPTY },
      ...(note === undefined ? {} : { note }),
    });
  /** A company on `now` is refused each list, and so is, with `asFirstVersion`, one without a version. */
  async function refusesLists(
    now: Pin[],
    lists: Pin[][],
    code: string,
    asFirstVersion = true,
  ): Promise<void> {
    const t = await tenantOn(now);
    const none = asFirstVersion ? await tenantWith(null, undefined, storage) : null;
    const before = await traceOf(t);
    // The pins are judged before the note.
    const tooLong = 'x'.repeat(501);
    for (const list of lists) {
      await refuses(() => upgrade(t, 1, list, tooLong), invalid(['pins', code]));
      if (none) await refuses(() => provision(none, list), invalid(['pins', code]));
    }
    expect(await traceOf(t)).toEqual(before);
    expect((await listVersions(t.db)).map((v) => v.pins)).toEqual([now]);
    if (none) expect(await getPublished(none.db)).toBeNull();
  }

  it(`stored: storage ${storage} 12 layers`, async () => {
    const t = await tenantOn(pins(start, alpha));
    const mine = { id: newId(), kind: 'record_type', key: 'x_mine', body: {} };
    const name = { en: 'Mine' };
    mine.body = { name, pluralName: name, storage: 'json' };
    const op = { op: 'add', object: mine } as never;
    await applyDraftOps(t.db, userActor, { expectedRev: 0, ops: [op] });

    expect(TWELVE).toHaveLength(12);
    expect(await upgrade(t, 1, TWELVE)).toMatchObject({ version: 2, pins: TWELVE });
    expect(await getPublished(t.db)).toMatchObject({ version: 2, pins: TWELVE, doc: EMPTY });
    const rows = await asAdmin(t, 'select storage from tenant.config_state');
    expect(rows.map((r) => Number(r.storage))).toEqual([storage]);

    // What the company sees: the types of every layer, with the words of its pack.
    const { layers, doc } = await loadConfigInput(t.tenantId);
    expect(layers.map(({ templateId, version }) => ({ templateId, version }))).toEqual(TWELVE);
    const types = effectiveConfig({ layers, doc }).objects.filter((o) => o.kind === 'record_type');
    const keys = ['alpha_unit', 'beta_job', ...parts.map((_, i) => `part_${i}`)];
    expect(types.map((o) => o.key)).toEqual(expect.arrayContaining(keys));
    expect(objectOf(layers[1] as RawLayer, 'alpha_units').body.title.en).toBe('Machines');

    // The open draft came along with what it had changed.
    const draft = await getDraft(t.db);
    expect(draft).toMatchObject({ open: true, baseVersion: 2, pins: TWELVE, issues: [] });
    expect(draft?.doc.objects.map((o) => o.id)).toEqual([mine.id]);

    // One of the twelve in a newer version, in its place.
    const newer = TWELVE.map((pin) => (pin.templateId === third.templateId ? pinOf(third2) : pin));
    expect(await upgrade(t, 2, newer)).toMatchObject({ version: 3, pins: newer });
  });

  it(`stored: storage ${storage} 41`, async () => {
    // Refused for their number, whatever else is wrong with them.
    const unknown = Array.from({ length: PINS_MAX }, () => ({ templateId: newId(), version: 1 }));
    const twice = Array.from({ length: PINS_MAX }, () => pinOf(first));
    const lists = [unknown, twice].map((rest) => [pinOf(start), ...rest]);
    expect(lists.map((list) => list.length)).toEqual([41, 41]);
    await refusesLists(pins(start), lists, 'out_of_range');
    // Forty are looked up.
    await refusesLists(pins(start), [unknown], 'unknown_template_version');
    await refusesLists(pins(start), [twice], 'already_pinned');
  });

  it(`stored: storage ${storage} two bases`, async () => {
    const lists = [pins(start, other), pins(start, first, other), pins(other, start, pack)];
    await refusesLists(pins(start), lists, 'two_bases');
  });

  it(`stored: storage ${storage} wrong order`, async () => {
    const lists = [
      // By rank, by key within a rank, the packs above, the base below, and never without a base.
      pins(start, third, first),
      pins(start, second, first),
      pins(start, pack, first),
      pins(first, start),
      pins(first),
      pins(pack),
    ];
    await refusesLists(pins(start), lists, 'invalid_order');
  });

  it(`stored: storage ${storage} unknown version`, async () => {
    const missing = [
      { ...pinOf(third), version: 3 },
      { templateId: newId(), version: 1 },
      { templateId: 'no id', version: 1 },
      { ...pinOf(third), version: 1.5 },
    ];
    // Ahead of the second base.
    const lists = missing.map((pin) => [...pins(start, first), pin, pinOf(other)]);
    await refusesLists(pins(start), lists, 'unknown_template_version');
  });

  it(`stored: storage ${storage} a pin gone`, async () => {
    const now = pins(start, first, third2, earlier, pack);
    const lists = [
      ...now.slice(1).map(({ templateId }) => now.filter((pin) => pin.templateId !== templateId)),
      pins(other, first, third2, earlier, pack),
      // Ahead of the older version.
      pins(start, third, earlier, pack),
      [],
    ];
    await refusesLists(now, lists, 'pin_removed', false);
  });

  it(`stored: storage ${storage} an older version`, async () => {
    const now = pins(start, first, third2);
    await refusesLists(now, [pins(start, first, third)], 'older_version', false);
    // The same list again, and one more layer, are no step back.
    const t = await tenantOn(now);
    expect(await upgrade(t, 1, now)).toMatchObject({ version: 2, pins: now });
    const more = pins(start, first, second, third2);
    expect(await upgrade(t, 2, more)).toMatchObject({ version: 3, pins: more });
  });

  it(`stored: storage ${storage} provision with three`, async () => {
    const t = await tenantWith(null, undefined, storage);
    const three = pins(start, alpha, pack);
    expect(await provision(t, three)).toMatchObject({ version: 1, source: 'provision' });
    expect(await getPublished(t.db)).toMatchObject({ version: 1, pins: three, doc: EMPTY });
    const rows = await asAdmin(t, 'select storage from tenant.config_state');
    expect(rows.map((r) => Number(r.storage))).toEqual([storage]);
    const { layers } = await loadConfigInput(t.tenantId);
    expect(objectOf(layers[1] as RawLayer, 'alpha_units').body.title.en).toBe('Machines');
  });
});
