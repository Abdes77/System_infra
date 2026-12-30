// `composeLayers` (configuration.md §3.7) beyond the frozen cases: laws over generated lists of
// layers, what is handed on as the same object, the `when` of a base, a text that cannot be made, and
// the two refusals of `parseModule` that composing relies on.
import { type IndustryPack, packObjects } from '@erp/industry-packs';
import { samplePack } from '@erp/industry-packs/testing';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type ComposeFault, composeLayers } from '../../src/compose.ts';
import type { ConfigDoc, ConfigObject, RawLayer } from '../../src/contract.ts';
import { parseConfigDoc } from '../../src/format/index.ts';
import { parseBaseManifest, parseModule } from '../../src/module-file.ts';
import { baseFolder, composeStack, TEMPLATES_FOLDER } from '../../src/server/testing.ts';
import { deepFreeze } from '../contract/layers/compose-cases.ts';
import { changedSample, parsed, sampleModule, sampleRaw, sampleRefs } from './support.ts';

// biome-ignore lint/suspicious/noExplicitAny: a test reaches into any JSON to change it.
type Json = Record<string, any>;

const id = (n: number): string => `0190f480-0000-7000-8000-${String(n).padStart(12, '0')}`;
const objectsOf = (layer: RawLayer | undefined): Json[] => {
  if (!layer) throw new Error('no such layer');
  return (layer.doc as ConfigDoc).objects as unknown as Json[];
};
const find = (layer: RawLayer | undefined, key: string): Json | undefined =>
  objectsOf(layer).find((o) => o.key === key);
const layerOf = (layers: readonly RawLayer[], key: string): RawLayer => {
  const found = layers.find((l) => l.key === key);
  if (!found) throw new Error(`no layer ${key}`);
  return found;
};

const alpha = parsed('alpha').module;
const beta = parsed('beta').module;
const unitType = Object.keys(alpha.types)[0] as string;
const jobType = Object.keys(beta.types)[0] as string;

const BASE = { type: id(1), name: id(2), role: id(3), flow: id(4), step: id(5) };
const allow = { allow: true };
const baseObjects = (): Json[] => [
  {
    id: BASE.type,
    kind: 'record_type',
    key: 'person',
    rev: 1,
    body: {
      name: { en: 'Person' },
      pluralName: { en: 'People' },
      storage: 'json',
      labelFieldId: BASE.name,
    },
  },
  {
    id: BASE.name,
    kind: 'field',
    key: 'name',
    rev: 1,
    body: { typeId: BASE.type, type: 'text', name: { en: 'Name' }, order: 10 },
  },
  {
    id: BASE.role,
    kind: 'role',
    key: 'member',
    rev: 1,
    body: {
      name: { en: 'Member' },
      grants: {},
      rules: { [BASE.type]: { read: allow }, [jobType]: { read: allow } },
    },
  },
  {
    id: BASE.flow,
    kind: 'workflow',
    key: 'tell_members',
    rev: 1,
    body: {
      name: { en: 'Tell members' },
      enabled: true,
      trigger: { kind: 'record', typeId: jobType, on: ['created'] },
      runAs: { kind: 'trigger' },
      start: BASE.step,
      steps: [{ id: BASE.step, type: 'wait', hours: 1 }],
    },
  },
];
const docOf = (objects: Json[]): ConfigDoc => ({
  schemaVersion: 2,
  objects: objects as unknown as ConfigObject[],
});
/** A base whose workflow and one rule of whose role need the module `beta`. */
const baseLayer = (
  when: Record<string, string[]> | null = {
    [BASE.flow]: ['beta'],
    [`${BASE.role}:${jobType}`]: ['beta'],
  },
): RawLayer => ({
  templateId: id(10),
  version: 3,
  kind: 'base',
  key: 'start',
  doc: docOf(baseObjects()),
  manifest: when && { when, words: false },
  pack: null,
});
const refs = [alpha, beta].map((m) => ({ ...m, roles: [] }));
/** The layer of a pack; its fields are made for both samples, whichever are there. */
const packLayer = (n: number, change: (pack: Json) => void = () => {}): RawLayer => {
  const pack = structuredClone(samplePack()) as Json;
  change(pack);
  const objects = packObjects(pack as IndustryPack, refs).map((o, i) => ({
    ...o,
    id: id(n * 100 + i),
  }));
  return {
    templateId: id(n),
    version: 1,
    kind: 'pack',
    key: `pack_${n}`,
    doc: docOf(objects),
    manifest: null,
    pack: pack as IndustryPack,
  };
};

// ---------- generated lists of layers ----------

/** Every id a `when` can name in a layer: objects, nodes, and the rules of roles. */
function whenKeys(layer: RawLayer): string[] {
  const keys: string[] = [];
  const nodes = (node: Json): void => {
    keys.push(node.id);
    for (const child of [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()]) {
      nodes(child as Json);
    }
  };
  for (const o of objectsOf(layer)) {
    keys.push(o.id);
    if (o.kind === 'page') nodes(o.body.root);
    if (o.kind === 'role') for (const t of Object.keys(o.body.rules)) keys.push(`${o.id}:${t}`);
  }
  return keys;
}
const text = fc
  .array(
    fc.constantFrom('$t(words:unit.one)', '$t(words:seller.theCap)', '$t(words:x.y)', 'a ', '$t('),
    { minLength: 1, maxLength: 4 },
  )
  .map((parts) => parts.join(''));
/** Any settings of a node: texts with words, language maps, lists, a member `__proto__`. */
const settings = fc.letrec((tie) => ({
  value: fc.oneof(
    { maxDepth: 3 },
    text,
    fc.integer(),
    fc.constant(null),
    fc.record({ en: text, sv: text }),
    fc.array(tie('value'), { maxLength: 3 }),
    fc
      .array(fc.tuple(fc.constantFrom('text', 'en', '__proto__', 'rows'), tie('value')), {
        maxLength: 3,
      })
      .map((members) =>
        JSON.parse(
          `{${members.map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',')}}`,
        ),
      ),
  ),
})).value;

const samples = { alpha: sampleRaw('alpha'), beta: sampleRaw('beta') };
/** A sample with any `when` over its own ids, other names of one field and settings of its page. */
const moduleLayer = (name: 'alpha' | 'beta') =>
  fc
    .record({
      when: fc.dictionary(
        fc.constantFrom(...whenKeys(samples[name])),
        fc.uniqueArray(fc.constantFrom('alpha', 'beta', 'gamma'), { minLength: 1 }),
        { maxKeys: 4 },
      ),
      words: fc.boolean(),
      label: fc.record({ en: text, sv: text }),
      settings,
    })
    .map(({ when, words, label, settings: any }): RawLayer => {
      const layer = structuredClone(samples[name]);
      layer.manifest = { ...(layer.manifest as Json), when, words } as RawLayer['manifest'];
      const objects = objectsOf(layer);
      for (const o of objects) if (o.kind === 'field') o.body.name = label;
      for (const o of objects) if (o.kind === 'page') o.body.root.settings = { any };
      return layer;
    });
const packs = fc.subarray([1, 2, 3], { minLength: 0 }).chain((some) =>
  fc.tuple(
    ...some.map((n) =>
      fc.subarray([0, 1], { minLength: 0 }).map((classes) =>
        packLayer(20 + n, (pack) => {
          pack.unit.classes = classes.map((i) => pack.unit.classes[i]);
          pack.words.unit.en.one = `thing ${n}`;
          pack.unit.states.words = { [n === 1 ? 'sold' : 'ready']: { en: `Name ${n}` } };
        }),
      ),
    ),
  ),
);
const others = fc.tuple(
  fc.constantFrom(baseLayer(), baseLayer(null)),
  fc.option(moduleLayer('alpha')),
  fc.option(moduleLayer('beta')),
);
const lists = fc
  .tuple(others, packs)
  .map(([some, last]) => [...some.filter((l) => l !== null), ...last]);
const RUNS = { numRuns: 120 };

describe('laws', () => {
  it('property: the order of the input changes no document, as long as the packs keep theirs', async () => {
    await fc.assert(
      fc.property(lists, fc.array(fc.nat(), { minLength: 3, maxLength: 3 }), (raw, picks) => {
        const last = raw.filter((l) => l.kind === 'pack');
        const mixed = raw.filter((l) => l.kind !== 'pack').reverse();
        last.forEach((pack, i) => {
          const after = mixed.findLastIndex((l) => l.kind === 'pack') + 1;
          mixed.splice(after + ((picks[i] ?? 0) % (mixed.length - after + 1)), 0, pack);
        });
        const want = new Map(composeLayers(raw).map((l) => [l.templateId, l]));
        const got = composeLayers(mixed);
        expect(got.map((l) => l.templateId)).toEqual(mixed.map((l) => l.templateId));
        for (const layer of got) expect(layer).toEqual(want.get(layer.templateId));
      }),
      RUNS,
    );
  });

  it('property: no input is changed', async () => {
    await fc.assert(
      fc.property(lists, (raw) => {
        const before = JSON.stringify(raw);
        composeLayers(deepFreeze(structuredClone(raw)));
        composeLayers(raw);
        expect(JSON.stringify(raw)).toBe(before);
      }),
      RUNS,
    );
  });

  it('property: composing twice is composing once, and gives the same objects', async () => {
    await fc.assert(
      fc.property(lists, (raw) => {
        const once = composeLayers(raw);
        const twice = composeLayers(once);
        twice.forEach((layer, i) => {
          expect(layer).toBe(once[i]);
        });
      }),
      RUNS,
    );
  });

  it('property: every composed document opens with parseConfigDoc', async () => {
    await fc.assert(
      fc.property(lists, (raw) => {
        for (const layer of composeLayers(raw))
          expect(() => parseConfigDoc(layer.doc)).not.toThrow();
      }),
      RUNS,
    );
  });
});

describe('what is handed on', () => {
  it('same object: crm alone', () => {
    const [crm] = composeStack([]).layers as RawLayer[];
    expect(baseFolder(TEMPLATES_FOLDER)).toContain('crm');
    expect(crm).toMatchObject({ key: 'crm', manifest: null });
    expect(composeLayers([crm as RawLayer])[0]).toBe(crm);
    const all = composeLayers([crm as RawLayer, sampleRaw('alpha'), packLayer(20)]);
    expect(all[0]).toBe(crm);
  });

  it('same object: a module without words, when and options', () => {
    const plain = sampleRaw('beta');
    expect(plain.manifest).toMatchObject({ words: false, when: {}, options: {} });
    const given = [baseLayer(), sampleRaw('alpha'), plain, packLayer(20)];
    expect(composeLayers(given)[2]).toBe(plain);
  });

  it('same object: a pack without a missing type, and what is not changed in a changed layer', () => {
    const given = [baseLayer(), sampleRaw('alpha'), sampleRaw('beta'), packLayer(20)];
    const composed = composeLayers(given);
    expect(composed[3]).toBe(given[3]);
    expect(composed[1]).not.toBe(given[1]);
    // The note has no word: its object is shared. The page is changed, its button is not.
    expect(find(composed[1], 'alpha_note')).toBe(find(given[1], 'alpha_note'));
    const button = (layer: RawLayer | undefined) =>
      find(layer, 'alpha_units')?.body.root.children[1];
    expect(button(composed[1])).toBe(button(given[1]));
    expect(button(composed[1]).type).toBe('button');
  });
});

describe('the when of a base', () => {
  const modules = [sampleRaw('alpha'), sampleRaw('beta')];

  it('base when: a workflow stays with its module', () => {
    const given = baseLayer({ [BASE.flow]: ['beta'] });
    expect(composeLayers([given, ...modules])[0]).toBe(given);
  });
  it('base when: a workflow goes without its module', () => {
    const [base] = composeLayers([baseLayer({ [BASE.flow]: ['beta'] }), sampleRaw('alpha')]);
    expect(objectsOf(base).map((o) => o.key)).toEqual(['person', 'name', 'member']);
  });
  it('base when: one rule of a role stays with its module', () => {
    const given = baseLayer({ [`${BASE.role}:${jobType}`]: ['beta'] });
    expect(composeLayers([given, ...modules])[0]).toBe(given);
  });
  it('base when: one rule of a role goes without its module, the others stay', () => {
    // The type is there, in a layer of another key, so the rule goes for its `when` alone.
    const other = { ...sampleRaw('beta'), key: 'gamma' };
    const given = baseLayer({ [`${BASE.role}:${jobType}`]: ['beta'] });
    const [base] = composeLayers([given, sampleRaw('alpha'), other]);
    expect(find(base, 'member')?.body.rules).toEqual({ [BASE.type]: { read: allow } });
    expect(find(base, 'tell_members')).toBe(find(given, 'tell_members'));
  });
});

describe('a text that cannot be made', () => {
  /** Alpha with a name of 170 characters beside the word, and a pack whose word is too long. */
  const longWord = (length: number) =>
    packLayer(20, (pack) => {
      pack.words.unit.en = { one: 'w'.repeat(length) };
    });
  const withNames = (...names: string[]): RawLayer => {
    const layer = sampleRaw('alpha');
    layer.doc = structuredClone(layer.doc);
    ['alpha_title', 'alpha_note'].forEach((key, i) => {
      (find(layer, key) as Json).body.name = { en: names[i] ?? 'Name' };
    });
    return layer;
  };
  const compose = (layer: RawLayer, pack: RawLayer) => {
    const faults: ComposeFault[] = [];
    const composed = composeLayers([baseLayer(), layer, pack], (fault) => faults.push(fault));
    const made = layerOf(composed, 'alpha');
    for (const { doc } of composed) expect(() => parseConfigDoc(doc)).not.toThrow();
    return { faults, nameOf: (key: string): string => find(made, key)?.body.name.en };
  };

  it('has the neutral word when that of the pack is too long, told once per layer', () => {
    const name = `${'a'.repeat(160)}$t(words:unit.one)`;
    const layer = withNames(name, name);
    const { faults, nameOf } = compose(layer, longWord(41));
    expect(nameOf('alpha_title')).toBe(`${'a'.repeat(160)}unit`);
    expect(nameOf('alpha_note')).toBe(`${'a'.repeat(160)}unit`);
    expect(faults).toEqual([
      { templateId: layer.templateId, version: 1, objectId: expect.any(String) },
    ]);
  });

  it('is told for no text that fits, counted in characters and not in code units', () => {
    const name = `${'\u{1F600}'.repeat(160)}$t(words:unit.one)`;
    const { faults, nameOf } = compose(withNames(name), longWord(40));
    expect(nameOf('alpha_title')).toBe(`${'\u{1F600}'.repeat(160)}${'w'.repeat(40)}`);
    expect(faults).toEqual([]);
  });

  it('knows that the description of a workflow may have 1000 characters', () => {
    const [flow] = baseObjects().filter((o) => o.kind === 'workflow') as [Json];
    const described = (plain: number) => {
      flow.body.description = { en: `${'a'.repeat(plain)}$t(words:unit.one)` };
      const faults: ComposeFault[] = [];
      const layer = { ...baseLayer(null), doc: docOf([flow]), manifest: { when: {}, words: true } };
      const [made] = composeLayers([layer, longWord(40)], (fault) => faults.push(fault));
      expect(() => parseConfigDoc(made?.doc)).not.toThrow();
      return { end: find(made, 'tell_members')?.body.description.en.slice(plain), faults };
    };
    expect(described(960)).toEqual({ end: 'w'.repeat(40), faults: [] });
    expect(described(961)).toMatchObject({ end: 'unit', faults: [{ objectId: BASE.flow }] });
  });
});

describe('any layer', () => {
  it('answers for layers that are not as the format says, and hands them on', () => {
    const odd: unknown[] = [null, 7, [], {}, { objects: 3 }, { objects: [null, 1, {}, { id: 4 }] }];
    for (const doc of odd) {
      for (const layer of [sampleRaw('alpha'), packLayer(20), baseLayer()]) {
        const given = { ...layer, doc };
        expect(composeLayers([given])[0]).toBe(given);
      }
    }
    for (const pack of [null, {}, { unit: null }, { unit: { classes: 4, states: 5 } }]) {
      const broken = { ...packLayer(20), pack: pack as unknown as IndustryPack };
      const [made] = composeLayers([sampleRaw('alpha'), broken]);
      expect(find(made, 'alpha_class')?.body.options).toEqual([
        { id: 'other', label: { en: 'Other unit' } },
      ]);
    }
  });

  it('goes into settings of any depth', () => {
    const depth = 20_000;
    let deep: unknown = '$t(words:unit.one)';
    for (let i = 0; i < depth; i += 1) deep = [deep];
    const layer = sampleRaw('alpha');
    layer.doc = structuredClone(layer.doc);
    (find(layer, 'alpha_units') as Json).body.root.settings = { deep };
    let made: unknown = find(composeLayers([layer])[0], 'alpha_units')?.body.root.settings.deep;
    for (let i = 0; i < depth; i += 1) made = (made as unknown[])[0];
    expect(made).toBe('unit');
  });

  it('puts a word beside and under a member __proto__ and changes no prototype', () => {
    const layer = sampleRaw('alpha');
    layer.doc = structuredClone(layer.doc);
    const written = (one: string) => JSON.parse(`{"__proto__":{"a":"${one}"},"b":"${one}"}`);
    (find(layer, 'alpha_units') as Json).body.root.settings = written('$t(words:unit.one)');
    const made = find(composeLayers([layer])[0], 'alpha_units')?.body.root.settings;
    expect(JSON.stringify(made)).toBe(JSON.stringify(written('unit')));
    expect(Object.getPrototypeOf(made)).toBe(Object.prototype);
  });

  it("a language the pack does not name keeps the layer's own label of a state", () => {
    const layer = sampleRaw('alpha');
    layer.doc = structuredClone(layer.doc);
    const states = (find(layer, 'alpha_state') as Json).body.options as Json[];
    const ready = states.find((o) => o.id === 'ready') as Json;
    ready.label = { en: 'Ready', de: 'Fertig: $t(words:unit.one)' };
    const pack = packLayer(20, (p) => {
      p.unit.states.words = { ready: { en: '$t(words:unit.one)' } };
    });
    const [made] = composeLayers([layer, pack]);
    const options = find(made, 'alpha_state')?.body.options as Json[];
    expect(options.map((o) => o.id)).toEqual(states.map((o) => o.id));
    // The German text has the word (the pack's, by way of English); the pack's name is not read.
    expect(options.find((o) => o.id === 'ready')?.label).toEqual({
      en: '$t(words:unit.one)',
      de: 'Fertig: machine',
    });
  });
});

describe('what parseModule refuses for composing', () => {
  const page = () => sampleModule('alpha').objects.find((o) => o.kind === 'page') as Json;

  it('faults: a type of the layer that `types` does not name', () => {
    const [, note] = Object.keys(beta.types) as [string, string];
    const sample = changedSample('beta', (s) => {
      delete (s.file as Json).types[note];
      delete (s.file as Json).extensible.work_line;
      // The roles' rules for it are gone too, so nothing else is wrong.
      for (const o of s.objects as Json[]) if (o.kind === 'role') delete o.body.rules[note];
    });
    expect(parseModule(sample, sampleRefs)).toEqual({
      faults: [{ path: `objects.${note}`, code: 'missing_ref' }],
    });
  });

  it('faults: the root of a page under `when` in a module', () => {
    const root = page().body.root.id;
    const named = (key: string) =>
      parseModule(
        changedSample('alpha', (s) => {
          (s.file as Json).when[key] = ['beta'];
        }),
        sampleRefs,
      );
    expect(named(root)).toEqual({ faults: [{ path: `file.when.${root}`, code: 'missing_ref' }] });
    // The page itself and a node inside it are what `when` can name.
    expect(named(page().id)).not.toHaveProperty('faults');
    expect(named(page().body.root.children[0].id)).not.toHaveProperty('faults');
  });

  it('faults: the root of a page under `when` in a base', () => {
    const { id: pageId, body } = page();
    const doc = docOf([...baseObjects(), page()]);
    const read = (key: string) => parseBaseManifest({ when: { [key]: ['beta'] } }, doc);
    expect(read(body.root.id)).toEqual({
      faults: [{ path: `file.when.${body.root.id}`, code: 'missing_ref' }],
    });
    expect(read(pageId)).not.toHaveProperty('faults');
    expect(read(`${BASE.role}:${jobType}`)).not.toHaveProperty('faults');
  });
});

it('the samples share no type with the base of these tests', () => {
  expect(new Set([unitType, jobType, BASE.type]).size).toBe(3);
});
