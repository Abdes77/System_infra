// @vitest-environment node
// The pack for a dealer with a workshop: what it holds, and that each of its facts stands in the
// research table with a source.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkPack,
  type IndustryPack,
  MODULE_KEYS,
  type ModuleRef,
  matchesPattern,
  packObjects,
  parsePattern,
  publicUnitFields,
  shippedPacks,
  WORD_KEYS,
  wordsFor,
} from '../../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const FACTS = join(HERE, '..', '..', '..', '..', 'docs', 'research', 'dealership', 'pack-facts.md');
const CLASSES = ['veh_camper', 'veh_car', 'veh_motorcycle', 'veh_van'];
const MODULES = [
  'unit',
  'buying',
  'preparation',
  'pictures',
  'listings',
  'work',
  'billing',
  'sales',
  'sale_money',
  'showroom',
  'figures',
  'suppliers',
];
const UNIT_TYPE = '01a2aa76-85cf-744b-bbe9-1b9f6b0b63c8';

function vehicles(): IndustryPack {
  const pack = shippedPacks().get('vehicles');
  if (pack === null) throw new Error('the pack vehicles is not shipped');
  return pack;
}
function unit() {
  const found = vehicles().unit;
  if (found === null) throw new Error('the pack has units');
  return found;
}
const moduleRefs = (): ModuleRef[] =>
  vehicles().modules.map(
    (key): ModuleRef =>
      key === 'unit'
        ? {
            key,
            types: { [UNIT_TYPE]: 'unit' },
            extensible: { unit: { class: 'class' } },
            roles: [],
          }
        : { key, types: {}, extensible: {}, roles: [] },
  );

/** The value at a path such as `unit.identifiers[0].check`; undefined when there is none. */
function at(value: unknown, path: string): unknown {
  let found = value;
  for (const step of path.split(/[.[\]]+/).filter(Boolean)) {
    if (typeof found !== 'object' || found === null || !Object.hasOwn(found, step)) return;
    found = (found as Record<string, unknown>)[step];
  }
  return found;
}

describe('the pack vehicles', () => {
  it('vehicles: the check passes, also with the modules it names', () => {
    expect(checkPack(vehicles())).toEqual([]);
    expect(checkPack(vehicles(), undefined, { modules: moduleRefs() })).toEqual([]);
    expect([...vehicles().modules]).toEqual(MODULES);
    for (const module of vehicles().modules) expect(MODULE_KEYS).toContain(module);
    expect([vehicles().prefix, vehicles().playbook]).toEqual(['veh', 'car-dealer']);
    expect(vehicles().name).toEqual({ en: 'Vehicles', sv: 'Fordon' });
    expect(vehicles().roleSets).toEqual([]);
    expect(vehicles().sections).toEqual({ suppliers: { register: [], risk: [] } });
  });

  it('vehicles: all ten words stand in the pack in English and Swedish', () => {
    const { words, ai } = vehicles();
    expect(Object.keys(words).sort()).toEqual([...WORD_KEYS].sort());
    for (const word of WORD_KEYS) {
      for (const language of ['en', 'sv']) {
        expect(Object.keys(words[word]?.[language] ?? {}).sort(), `${word} ${language}`).toEqual([
          'a',
          'many',
          'one',
          'the',
          'theMany',
        ]);
      }
    }
    expect(wordsFor(vehicles(), 'sv').unit?.theCap).toBe('Bilen');
    expect(wordsFor(vehicles(), 'en').unit?.a).toBe('a car');
    expect(ai.about.sv).toMatch(/\S/);
    for (const terms of Object.values(ai.avoid)) expect(terms.length).toBeLessThanOrEqual(5);
  });

  it('vehicles: four classes by distance in km and two identifiers', () => {
    const { classes, identifiers, states } = unit();
    expect(classes.map((c) => c.key).sort()).toEqual(CLASSES);
    expect(identifiers.map((i) => i.key)).toEqual(['veh_chassis', 'veh_registration']);
    expect(identifiers.map((i) => [i.check ?? null, i.scan])).toEqual([
      ['iso3779', true],
      [null, true],
    ]);
    for (const c of classes) {
      expect([c.icon, c.measure, c.measureUnit, c.storable, c.main]).toEqual([
        c.key.slice('veh_'.length),
        'distance',
        'km',
        false,
        'veh_registration',
      ]);
      expect([...c.identifiers].sort()).toEqual(['veh_chassis', 'veh_registration']);
      expect(c.required.length).toBeGreaterThanOrEqual(2);
      expect(c.required.length).toBeLessThanOrEqual(4);
    }
    expect([states.hidden, states.forbidden]).toEqual([[], []]);
  });

  it('vehicles: ten to twenty fields, each listed by a class', () => {
    const { fields } = vehicles();
    const listed = new Set(unit().classes.flatMap((c) => c.fields));
    expect(fields.length).toBeGreaterThanOrEqual(10);
    expect(fields.length).toBeLessThanOrEqual(20);
    expect(fields.filter((f) => !listed.has(f.key))).toEqual([]);
    expect(fields.map((f) => f.order)).toEqual(fields.map((_, i) => 210 + 10 * i));
    expect(fields.some((f) => f.type === 'choice' && (f.options?.length ?? 0) > 1)).toBe(true);
    expect(fields.filter((f) => f.indexed === true).length).toBeLessThanOrEqual(10);
    expect(fields.every((f) => f.on === 'unit')).toBe(true);
  });

  it('vehicles: twenty to forty pieces of equipment in four to six groups', () => {
    const { equipment } = unit();
    expect(equipment.length).toBeGreaterThanOrEqual(20);
    expect(equipment.length).toBeLessThanOrEqual(40);
    const groups = new Set(equipment.map((e) => e.group));
    expect(groups.size).toBeGreaterThanOrEqual(4);
    expect(groups.size).toBeLessThanOrEqual(6);
  });

  it('vehicles: the patterns take invented numbers that fit and refuse others', () => {
    const cases = {
      veh_chassis: {
        fit: ['AB123', 'ZZZZZ999999999999', 'TEST0000000000001', 'XX00XX00', '12345'],
        not: ['AB12', 'ABCDEFGH1234567890', 'abc12345', 'AB-12345', 'ÅÄÖ12345'],
      },
      veh_registration: {
        fit: ['QQQ999', 'QQQ99Z', 'ÅÄÖ', 'QQ', 'QQ00QQQ'],
        not: ['Q', 'QQQQQQQQQQQ', 'QQQ 999', 'QQQ-999', 'qqq999'],
      },
    };
    for (const identifier of unit().identifiers) {
      const pattern = parsePattern(identifier.pattern);
      if (pattern === null) throw new Error(`no pattern: ${identifier.key}`);
      const { fit, not } = cases[identifier.key as keyof typeof cases];
      for (const value of fit) expect(matchesPattern(pattern, value), value).toBe(true);
      for (const value of not) expect(matchesPattern(pattern, value), value).toBe(false);
    }
  });

  it('vehicles: one object per field, shown only for its classes, and the public fields', () => {
    const pack = vehicles();
    const objects = packObjects(pack, moduleRefs());
    expect(objects.map((o) => o.key)).toEqual(pack.fields.map((f) => f.key));
    for (const object of objects) {
      const classes = unit().classes.filter((c) => c.fields.includes(object.key));
      const formula = `IN(class, ${classes.map((c) => `"${c.key}"`).join(', ')})`;
      expect(object.body.showWhen).toEqual({ formula });
    }
    for (const c of unit().classes) {
      const shown = publicUnitFields(pack, c.key);
      expect(shown).toEqual([...c.publicFields]);
      expect(shown).toEqual(expect.arrayContaining(['maker', 'asked_price', ...c.fields]));
    }
  });

  it('vehicles: each fact has a row with its day, its standing and a path of the pack', () => {
    const rows = readFileSync(FACTS, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('| VEH-'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
    expect(rows.map((row) => row[0])).toEqual(['VEH-1', 'VEH-2', 'VEH-3', 'VEH-4', 'VEH-5']);
    for (const row of rows) {
      const [id, fact, source, day, confirmed, used = ''] = row;
      expect(row, id).toHaveLength(6);
      expect(fact, id).toMatch(/\S/);
      expect(day, id).toMatch(/^20\d\d-\d\d-\d\d$/);
      expect(['confirmed: true', 'confirmed: false'], id).toContain(confirmed);
      if (confirmed === 'confirmed: true') expect(source, id).toContain('https://');
      expect(at(vehicles(), used.replaceAll('`', '')), `${id} ${used}`).toBeDefined();
    }
  });
});
