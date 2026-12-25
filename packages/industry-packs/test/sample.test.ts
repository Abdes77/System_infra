import { describe, expect, it } from 'vitest';
import {
  type IndustryPack,
  MODULE_KEYS,
  type PackUnit,
  PUBLIC_UNIT_COLUMNS,
} from '../src/index.ts';
import { sampleModules, samplePack } from '../src/testing.ts';

const unitOf = (pack: IndustryPack): PackUnit => {
  if (pack.unit === null) throw new Error('the sample has units');
  return pack.unit;
};
const isMap = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

describe('the sample pack', () => {
  it('sample: each call gives a fresh deep copy', () => {
    const first = samplePack();
    expect(samplePack()).toEqual(first);
    expect(JSON.parse(JSON.stringify(first))).toEqual(first);
    const objects = (value: unknown, out = new Set<unknown>()): Set<unknown> => {
      if (typeof value !== 'object' || value === null) return out;
      out.add(value);
      for (const inner of Object.values(value)) objects(inner, out);
      return out;
    };
    for (const make of [samplePack, sampleModules]) {
      const before = objects(make());
      expect([...objects(make())].filter((o) => before.has(o))).toEqual([]);
    }
  });

  it('sample: it is the pack sample with every member of the format used', () => {
    const pack = samplePack();
    const unit = unitOf(pack);
    expect([pack.format, pack.key, pack.prefix]).toEqual([1, 'sample', 'sam']);
    expect(pack.playbook).toBe('machine-lending');
    expect(Object.keys(pack).sort()).toEqual(
      [
        'ai',
        'description',
        'fields',
        'format',
        'key',
        'modules',
        'name',
        'playbook',
        'prefix',
        'roleSets',
        'sections',
        'unit',
        'words',
      ].sort(),
    );
    const members = (list: readonly object[]) =>
      [...new Set(list.flatMap((entry) => Object.keys(entry)))].sort().join(' ');
    expect(members([pack.ai])).toBe('about avoid');
    expect(members(pack.roleSets)).toBe('key name roles');
    expect(members([unit])).toBe('classes equipment identifiers states');
    expect(members(unit.identifiers)).toBe('check key name pattern retired scan');
    expect(members(unit.classes)).toBe(
      'fields icon identifiers key main measure measureUnit name namePlural publicFields required retired storable',
    );
    expect(members([unit.states])).toBe('forbidden hidden words');
    expect(members(unit.equipment)).toBe('group important key name retired');
    expect(members(pack.fields)).toBe(
      'group id indexed key name on options order retired type unitOf',
    );
    expect(members(pack.fields.flatMap((f) => f.options ?? []))).toBe('id label retired');
    expect(pack.sections).toEqual({ suppliers: { register: [] } });
  });

  it('sample: two classes with different measures, one of them storable, and two identifiers', () => {
    const unit = unitOf(samplePack());
    expect(unit.classes.map((c) => [c.key, c.measure, c.measureUnit, c.storable])).toEqual([
      ['sam_transporter', 'distance', 'km', false],
      ['sam_lift', 'hours', 'h', true],
    ]);
    expect(unit.identifiers.map((i) => [i.key, i.check ?? null])).toEqual([
      ['sam_frame', 'iso3779'],
      ['sam_inventory', null],
    ]);
    expect(unit.equipment.map((e) => e.key)).toEqual(['sam_harness', 'sam_case']);
    expect(Object.keys(unit.states.words)).toEqual(['in_preparation']);
    expect(unit.states.hidden).toEqual(['reserved']);
    expect(unit.states.forbidden).toEqual([['received', 'for_sale']]);
  });

  it('sample: fields listed by both classes, by one and by none, and one on the work order', () => {
    const pack = samplePack();
    const { classes } = unitOf(pack);
    const listedBy = pack.fields.map((f) => [
      f.on,
      f.key,
      classes.filter((c) => c.fields.includes(f.key)).length,
    ]);
    expect(listedBy).toEqual([
      ['unit', 'sam_power', 2],
      ['unit', 'sam_supply', 1],
      ['unit', 'sam_remark', 0],
      ['work_order', 'sam_place', 0],
    ]);
    const choices = pack.fields.filter((f) => f.type === 'choice');
    expect(choices.map((f) => f.options?.map((o) => o.id))).toEqual([['battery', 'mains', 'hand']]);
    expect(new Set(pack.fields.map((f) => f.id)).size).toBe(4);
    for (const f of pack.fields) {
      expect(f.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
  });

  it('sample: every key it names is defined, and every text is there in English and Swedish', () => {
    const pack = samplePack();
    const unit = unitOf(pack);
    const defined = [...unit.identifiers, ...unit.classes, ...unit.equipment, ...pack.fields];
    for (const { key } of defined) expect(key).toMatch(/^sam_[a-z]+$/);
    expect(new Set(defined.map((d) => d.key)).size).toBe(defined.length);
    const identifiers = unit.identifiers.map((i) => i.key);
    const fields = pack.fields.filter((f) => f.on === 'unit').map((f) => f.key);
    for (const c of unit.classes) {
      expect(identifiers).toEqual(expect.arrayContaining([...c.identifiers]));
      expect(c.identifiers).toContain(c.main);
      expect(fields).toEqual(expect.arrayContaining([...c.fields]));
      expect(c.fields).toEqual(expect.arrayContaining([...c.required]));
      expect([...c.fields, ...PUBLIC_UNIT_COLUMNS]).toEqual(
        expect.arrayContaining([...c.publicFields]),
      );
    }
    // Whatever has one of the two languages has both, at any depth.
    let maps = 0;
    const walk = (value: unknown, path: string): void => {
      if (isMap(value) && ('en' in value || 'sv' in value)) {
        maps += 1;
        expect(Object.keys(value).sort(), path).toEqual(['en', 'sv']);
        for (const text of Object.values(value)) expect(text, path).toBeTruthy();
      }
      if (typeof value !== 'object' || value === null) return;
      for (const [key, inner] of Object.entries(value)) walk(inner, `${path}.${key}`);
    };
    walk(pack, 'pack');
    // 3 of the pack and its word, 2 under `ai`, 1 role set, 2 identifiers, 4 of classes, 1 state,
    // 2 pieces of equipment, 4 fields, 3 options, 1 unit of measure.
    expect(maps).toBe(23);
    for (const forms of Object.values(pack.words.unit ?? {})) {
      expect(Object.keys(forms).sort()).toEqual(['a', 'many', 'one', 'the', 'theMany']);
    }
  });

  it('sample: the modules carry its types and the roles of its role set', () => {
    const pack = samplePack();
    const modules = sampleModules();
    expect(modules.map((m) => [m.key, Object.values(m.types), m.extensible])).toEqual([
      ['unit', ['unit'], { unit: { class: 'class' } }],
      ['work', ['work_order'], { work_order: { class: null } }],
    ]);
    expect(modules.map((m) => m.key)).toEqual(pack.modules);
    expect(pack.modules.every((m) => (MODULE_KEYS as readonly string[]).includes(m))).toBe(true);
    const roles = modules.flatMap((m) => m.roles.map((r) => `${m.key}.${r}`));
    expect(pack.roleSets).toHaveLength(1);
    expect(pack.roleSets[0]?.roles).toEqual(roles);
    const types = modules.flatMap((m) => Object.values(m.types));
    for (const f of pack.fields) expect(types).toContain(f.on);
  });
});
