// `layersOf` (Q48.804; docs/design/part-48.md D3): the one door for the text of a layer. What it asks
// the platform is counted at `platformApi` itself, and an environment object of its own gives a case
// an empty memory.
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import * as fc from 'fast-check';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { composeLayers } from '../../src/compose.ts';
import type { ConfigDoc, Pin, RawLayer } from '../../src/contract.ts';
import { resolveConfig } from '../../src/index.ts';
import {
  loadAccess,
  loadConfigInput,
  MissingLayerError,
  resetLoaderCaches,
} from '../../src/server/index.ts';
import { layerRefsOf, layersOf, rawLayersOf } from '../../src/server/layers.ts';
import { composeStack } from '../../src/server/testing.ts';
import { purgeTenants, tenantWith } from '../contract/helpers.ts';
import {
  changed,
  type OwnSamples,
  objectOf,
  ownSamples,
  packLayer,
  pinOf,
  publishLayer,
} from '../layers/publish.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await purgeTenants();
  await closeConnections();
  vi.resetModules();
});

/** Every platform function called, by name; `fail`: what the next `layer_versions` ends with. */
const platform = vi.hoisted(() => ({ calls: [] as string[], fail: null as Error | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const platformApi: typeof real.platformApi = (...args) =>
    new Proxy(real.platformApi(...args), {
      get(api, name, self) {
        const member: unknown = Reflect.get(api, name, self);
        if (typeof member !== 'function') return member;
        return (...given: unknown[]) => {
          platform.calls.push(String(name));
          const { fail } = platform;
          if (fail && name === 'layer_versions') {
            platform.fail = null;
            return Promise.reject(fail);
          }
          return member.apply(api, given);
        };
      },
    });
  return { ...real, platformApi };
});
beforeEach(() => {
  platform.calls.length = 0;
});
/** The calls since the last question. */
const asked = (): string[] => platform.calls.splice(0);
const QUERY = ['layer_versions'];

/** An empty memory. */
const place = () => ({ env: { ...process.env } });
const text = (layer: unknown): string => JSON.stringify(layer);
const EMPTY: ConfigDoc = { schemaVersion: 2, objects: [] };

let own: OwnSamples;
/** A base that says nothing of modules, and one with a role that has a rule for `EXTRA`. */
let plain: RawLayer;
let ruled: RawLayer;
/** Beta with one more record type. */
let beta2: RawLayer;
/** Another text of the same pack, and another pack. */
let pack2: RawLayer;
let other: RawLayer;
/** Alpha without what depends on others: words and options alone. */
let calm: RawLayer;
const EXTRA = newId();
const allow = { read: { allow: true } };

const baseWith = (rules: object, manifest: RawLayer['manifest']): RawLayer => ({
  templateId: newId(),
  version: 1,
  kind: 'base',
  key: `base_${newId().replaceAll('-', '').slice(-10)}`,
  doc: {
    schemaVersion: 2,
    objects: [
      {
        id: newId(),
        kind: 'role',
        key: 'member',
        rev: 1,
        body: { name: { en: 'Member' }, grants: {}, rules },
      },
    ],
  },
  manifest,
  pack: null,
});

beforeAll(async () => {
  own = ownSamples();
  plain = baseWith({}, null);
  ruled = baseWith({ [EXTRA]: allow }, { when: {}, words: false });
  beta2 = changed(own.beta, 2, (copy) => {
    const type = structuredClone(objectOf(copy, 'beta_job'));
    delete type.body.labelFieldId;
    delete type.body.rules;
    type.body.storage = 'json';
    delete type.body.table;
    (copy.doc as ConfigDoc).objects.push({ ...type, id: EXTRA, key: 'beta_extra' } as never);
  });
  const words = (word: string) => (copy: RawLayer) => {
    const forms = (copy.pack as unknown as { words: { unit: { en: Record<string, string> } } })
      .words.unit.en;
    for (const form of Object.keys(forms)) forms[form] = `${word} ${form}`;
  };
  pack2 = changed(own.pack, 2, words('second'));
  const third = changed(own.pack, 1, words('other'));
  if (!third.pack) throw new Error('no pack');
  other = packLayer(third.pack, `other_${own.pack.key}`, [own.alpha, own.beta]);
  calm = changed(own.alpha, 1, (copy) => {
    copy.templateId = newId();
    copy.key = `calm_${own.alpha.key}`;
    const { objects } = copy.doc as ConfigDoc;
    const kept = objects.filter((o) => o.key === 'alpha_unit' || o.key === 'alpha_title');
    // Ids of its own, so that it can stand beside alpha.
    const ids = new Map(kept.map((o) => [o.id, newId()]));
    copy.doc = JSON.parse(
      [...ids].reduce(
        (json, [old, mine]) => json.replaceAll(old, mine),
        text({ schemaVersion: 2, objects: kept }),
      ),
    );
    Object.assign(copy.manifest as object, { when: {}, options: {} });
  });
  for (const raw of [plain, ruled, own.alpha, own.beta, beta2, own.pack, pack2, other, calm]) {
    await publishLayer(raw);
  }
});

const pins = (...raws: RawLayer[]): Pin[] => raws.map(pinOf);

describe('layersOf', () => {
  it('memory: the same pins twice ask nothing and give the same objects, frozen', async () => {
    const at = place();
    const list = pins(plain, own.alpha, own.beta, own.pack);
    const first = await layersOf(list, at);
    expect(asked()).toEqual(QUERY);
    const again = await layersOf(list, at);
    expect(asked()).toEqual([]);
    expect(first.map((l) => l.templateId)).toEqual(list.map((p) => p.templateId));
    for (const [i, layer] of again.entries()) expect(layer).toBe(first[i]);
    const page = objectOf(first[1] as RawLayer, 'alpha_units');
    expect(page.body.title.en).toBe('Machines');
    expect(() => {
      page.body.title.en = 'Mine';
    }).toThrow(TypeError);
    // Another role reads for itself.
    await layersOf(list, { ...at, role: 'admin' });
    expect(asked()).toEqual(QUERY);
  });

  it('memory: two companies share one text', async () => {
    const list = pins(plain, own.alpha);
    const [a, b] = [await tenantWith(EMPTY, list), await tenantWith(EMPTY, list, 2)];
    asked();
    const [mine, theirs] = [await loadConfigInput(a.tenantId), await loadConfigInput(b.tenantId)];
    expect(asked()).toEqual([]);
    expect(text(mine.layers[1])).toContain('All units');
    expect(mine.layers[1]).toBe(theirs.layers[1]);
  });

  it('memory: another version of the pack gives another text', async () => {
    const at = place();
    const [first] = await layersOf(pins(own.alpha, own.pack), at);
    const [second] = await layersOf(pins(own.alpha, pack2), at);
    expect(text(first)).toContain('All machines');
    expect(text(second)).toContain('All second many');
    expect(text(second)).not.toContain('machine');
    expect((await layersOf(pins(own.alpha, own.pack), at))[0]).toBe(first);
  });

  it('memory: another active pack gives another text', async () => {
    const at = place();
    const [first] = await layersOf(pins(own.alpha, own.pack, other), at);
    const [second] = await layersOf(pins(own.alpha, other, own.pack), at);
    expect(text(first)).toContain('All other many');
    expect(text(second)).toContain('All machines');
    expect(asked()).toEqual(QUERY);
  });

  it('memory: a module that is added changes only the layers with a when', async () => {
    const at = place();
    const [base, calmBefore, alphaBefore] = await layersOf(pins(plain, calm, own.alpha), at);
    const [same, calmAfter, alphaAfter] = await layersOf(
      pins(plain, calm, own.alpha, own.beta),
      at,
    );
    expect(same).toBe(base);
    expect(calmAfter).toBe(calmBefore);
    expect(text(calmAfter)).toContain('Units');
    expect(text(alphaBefore)).not.toContain('"button"');
    expect(text(alphaAfter)).toContain('"button"');
  });

  it('memory: a new version of a module that brings a type opens the rules for it', async () => {
    const at = place();
    const [before] = await layersOf(pins(ruled, own.alpha, own.beta), at);
    const [after] = await layersOf(pins(ruled, own.alpha, beta2), at);
    expect(objectOf(before as RawLayer, 'member').body.rules).toEqual({});
    expect(objectOf(after as RawLayer, 'member').body.rules).toEqual({ [EXTRA]: allow });
  });

  it('memory: of 501 layers it keeps 500, and the one used longest ago goes', async () => {
    const at = place();
    const many = { templateId: newId(), key: `many_${newId().replaceAll('-', '').slice(-10)}` };
    await withConn('admin', 'platform', async (conn) => {
      await conn.query(`insert into platform.templates (id, key, name) values ($1::uuid, $2, $2)`, [
        many.templateId,
        many.key,
      ]);
      await conn.query(
        `insert into platform.template_versions (template_id, version, status, doc, published_at)
         select $1::uuid, n, 'published', $2::text::jsonb, now() from generate_series(1, 501) n`,
        [many.templateId, text(EMPTY)],
      );
    });
    const version = (n: number): Pin => ({ templateId: many.templateId, version: n });
    const [first] = await layersOf([version(1)], at);
    const [second] = await layersOf([version(2)], at);
    for (let from = 3; from <= 500; from += 40) {
      const length = Math.min(40, 501 - from);
      await layersOf(
        Array.from({ length }, (_, i) => version(from + i)),
        at,
      );
    }
    asked();
    // The first is used again, so the second is the one used longest ago.
    expect((await layersOf([version(1)], at))[0]).toBe(first);
    expect(asked()).toEqual([]);
    await layersOf([version(501)], at);
    expect(asked()).toEqual(QUERY);
    expect((await layersOf([version(1)], at))[0]).toBe(first);
    await layersOf([version(3)], at);
    expect(asked()).toEqual([]);
    const [again] = await layersOf([version(2)], at);
    expect(asked()).toEqual(QUERY);
    expect(again).not.toBe(second);
    expect(again).toEqual(second);
  });

  it('memory: two calls at once for a missing layer make one query', async () => {
    const at = place();
    const [a, b] = await Promise.all([
      layersOf(pins(plain, own.alpha), at),
      layersOf(pins(own.alpha), at),
    ]);
    expect(asked()).toEqual(QUERY);
    expect(b[0]).toBe(a[1]);
    // What the running query does not ask for is asked beside it, alone.
    const next = place();
    await Promise.all([layersOf(pins(own.alpha), next), layersOf(pins(own.alpha, own.beta), next)]);
    expect(asked()).toEqual([...QUERY, ...QUERY]);
  });

  it('memory: a failed load is asked again, also for a version that comes later', async () => {
    const at = place();
    platform.fail = new Error('the database is away');
    const both = await Promise.allSettled([
      layersOf(pins(own.alpha), at),
      layersOf(pins(own.alpha), at),
    ]);
    expect(both.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(asked()).toEqual(QUERY);
    expect(await layersOf(pins(own.alpha), at)).toHaveLength(1);
    expect(asked()).toEqual(QUERY);
    const late = baseWith({}, null);
    await expect(layersOf(pins(late), at)).rejects.toBeInstanceOf(MissingLayerError);
    await publishLayer(late);
    expect(await layersOf(pins(late), at)).toHaveLength(1);
  });

  it('fault: a word that does not fit is logged once, with the version and never the text', async () => {
    const long = 'enormous'.repeat(40);
    const pack = changed(own.pack, 3, (copy) => {
      const { words } = copy.pack as unknown as {
        words: { unit: { en: Record<string, string> } };
      };
      for (const form of Object.keys(words.unit.en)) words.unit.en[form] = long;
    });
    await publishLayer(pack);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const at = place();
      const [layer] = await layersOf(pins(own.alpha, pack), at);
      await layersOf(pins(own.alpha, pack), at);
      expect(objectOf(layer as RawLayer, 'alpha_units').body.title.en).toBe('Units');
      const line = JSON.stringify({ msg: 'config.layer_words', ...pinOf(own.alpha) });
      expect(logged.mock.calls).toEqual([[line]]);
    } finally {
      logged.mockRestore();
    }
  });

  it('one call: 12 layers are loaded with one statement', async () => {
    const twelve = Array.from({ length: 9 }, () => baseWith({}, null));
    for (const raw of twelve) await publishLayer(raw);
    const list = pins(...twelve, own.alpha, own.beta, own.pack);
    const at = place();
    expect(await layersOf(list, at)).toHaveLength(12);
    expect(asked()).toEqual(QUERY);
    // A pin named twice is one version and stands at both places.
    const [a, b, c] = await layersOf([...list.slice(0, 2), ...list.slice(0, 1)], at);
    expect(c).toBe(a);
    expect(b).not.toBe(a);
    expect(await layerRefsOf(list.slice(8, 10), at)).toEqual([
      { ...pinOf(twelve[8] as RawLayer), kind: 'base', key: twelve[8]?.key, rank: null },
      { ...pinOf(own.alpha), kind: 'module', key: own.alpha.key, rank: 11 },
    ]);
    expect(asked()).toEqual([]);
  });

  it('one call: a missing version throws with its name', async () => {
    const missing = { ...pinOf(own.alpha), version: 77 };
    await expect(layersOf([pinOf(plain), missing, pinOf(own.beta)], place())).rejects.toThrow(
      `template version ${missing.templateId}@77 is missing`,
    );
    // A pin that can name nothing is not asked for, and does not hide the others.
    asked();
    for (const pin of [
      { templateId: 'no-id', version: 1 },
      { ...missing, version: 2 ** 40 },
    ]) {
      await expect(layersOf([pin], place())).rejects.toBeInstanceOf(MissingLayerError);
    }
    expect(asked()).toEqual([]);
  });

  describe('a company with the base alone', () => {
    let crm: RawLayer;
    beforeAll(async () => {
      const [base] = composeStack([]).layers as RawLayer[];
      crm = { ...(base as RawLayer), templateId: newId(), key: `crm_${own.alpha.key}` };
      await publishLayer(crm);
    });

    it('untouched: it gets the published object itself', async () => {
      const at = place();
      const [raw] = await rawLayersOf(pins(crm), at);
      const [layer] = await layersOf(pins(crm), at);
      expect(layer).toBe(raw);
      expect(layer?.doc).toEqual(crm.doc);
    });

    it('untouched: it asks one statement for its layer, and none after it', async () => {
      const t = await tenantWith(EMPTY, pins(crm));
      expect(asked().filter((name) => /layer|template/.test(name))).toEqual(QUERY);
      for (let i = 0; i < 2; i += 1) {
        resetLoaderCaches();
        await loadConfigInput(t.tenantId);
      }
      expect(asked()).toEqual([]);
    });

    it('untouched: its resolved configuration is the one of the published document', async () => {
      const t = await tenantWith(EMPTY, pins(crm));
      const roles = (crm.doc as ConfigDoc).objects.filter((o) => o.kind === 'role');
      const held = roles.slice(0, 1).map((o) => o.id);
      const user = { id: newId(), orgUnitIds: [], teamIds: [] } as never;
      const { config } = await loadAccess({
        tenantId: t.tenantId,
        user,
        features: ['core'],
        roles: { get: async () => held, clear: () => undefined },
      });
      const layers = [{ ...pinOf(crm), doc: JSON.parse(text(crm.doc)) }];
      const before = resolveConfig({ layers, doc: EMPTY, features: ['core'] }, held, user);
      expect(config).toEqual(before);
      expect(config.pages.length).toBeGreaterThan(0);
    });
  });

  it('random pins: a warm memory answers as an empty one', async () => {
    const pool = [
      [plain, ruled],
      [own.alpha],
      [own.beta, beta2],
      [calm],
      [own.pack, pack2],
      [other],
    ];
    const lists = fc.tuple(...pool.map((some) => fc.constantFrom(null, ...some))).chain((some) => {
      const there = some.filter((raw) => raw !== null);
      return fc.shuffledSubarray(there, { minLength: there.length });
    });
    const warm = place();
    await fc.assert(
      fc.asyncProperty(lists, async (raws) => {
        const list = pins(...raws);
        const answer = await layersOf(list, warm);
        expect(answer).toEqual(await layersOf(list, place()));
        expect(answer).toEqual(composeLayers(raws));
      }),
      { numRuns: 200 },
    );
  });
});
