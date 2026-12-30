// @vitest-environment node
// The pack for a boat yard and dealer: what it holds, and that each of its facts stands in the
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
  PUBLIC_UNIT_COLUMNS,
  packObjects,
  parsePattern,
  publicUnitFields,
  shippedPacks,
  WORD_KEYS,
  wordsFor,
} from '../../src/index.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const FACTS = join(HERE, '..', '..', '..', '..', 'docs', 'research', 'dealership', 'pack-facts.md');
const CLASSES = ['bt_motor_boat', 'bt_sailing_boat', 'bt_outboard_engine', 'bt_trailer'];
const MODULES = [
  'unit',
  'buying',
  'preparation',
  'pictures',
  'listings',
  'work',
  'billing',
  'sales',
  'storage',
  'figures',
  'suppliers',
];
const UNIT_TYPE = '01a2aa76-85cf-744b-bbe9-1b9f6b0b63c8';

function boats(): IndustryPack {
  const pack = shippedPacks().get('boats');
  if (pack === null) throw new Error('the pack boats is not shipped');
  return pack;
}
function unit() {
  const found = boats().unit;
  if (found === null) throw new Error('the pack has units');
  return found;
}
const moduleRefs = (): ModuleRef[] =>
  boats().modules.map(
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

describe('the pack boats', () => {
  it('boats: the check passes, also with the modules it names', () => {
    expect(checkPack(boats())).toEqual([]);
    expect(checkPack(boats(), undefined, { modules: moduleRefs() })).toEqual([]);
    expect([...boats().modules]).toEqual(MODULES);
    for (const module of boats().modules) expect(MODULE_KEYS).toContain(module);
    expect([boats().prefix, boats().playbook]).toEqual(['bt', 'boat-dealer']);
    expect(boats().name).toEqual({ en: 'Boats', sv: 'Båtar' });
    expect(boats().roleSets).toEqual([]);
    expect(boats().sections).toEqual({ suppliers: {} });
  });

  it('boats: all ten words stand in the pack, and the boat in Swedish is båten', () => {
    const { words, ai } = boats();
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
    expect(wordsFor(boats(), 'sv').unit?.theCap).toBe('Båten');
    expect(wordsFor(boats(), 'en').unit?.a).toBe('a boat');
    expect(ai.about.sv).toMatch(/\S/);
    for (const terms of Object.values(ai.avoid)) expect(terms.length).toBeLessThanOrEqual(5);
  });

  it('boats: four classes with their measure, identifiers and storage', () => {
    const { classes, identifiers, states } = unit();
    expect(classes.map((c) => c.key)).toEqual(CLASSES);
    expect(identifiers.map((i) => [i.key, i.check, i.scan])).toEqual([
      ['bt_hull', null, true],
      ['bt_engine_number', null, false],
      ['bt_trailer_number', null, false],
    ]);
    expect(classes.map((c) => [c.icon, c.measure, c.measureUnit, c.storable])).toEqual([
      ['boat', 'hours', 'h', true],
      ['sailboat', 'hours', 'h', true],
      ['engine', 'hours', 'h', false],
      ['trailer', null, null, true],
    ]);
    for (const c of classes) {
      expect(c.required.length).toBeGreaterThanOrEqual(1);
      expect(c.required.length).toBeLessThanOrEqual(3);
      // A required choice can always be answered.
      for (const key of c.required) {
        const field = boats().fields.find((f) => f.key === key);
        if (field?.type === 'choice') {
          expect(
            field.options?.map((o) => o.id),
            key,
          ).toContain('other');
        }
      }
    }
    expect([states.hidden, states.forbidden]).toEqual([[], []]);
  });

  it('boats: a motor boat and a sailing boat have two identifiers, a trailer no measure', () => {
    const byKey = new Map(unit().classes.map((c) => [c.key, c]));
    const have = CLASSES.map((key) => [byKey.get(key)?.identifiers, byKey.get(key)?.main]);
    expect(have).toEqual([
      [['bt_hull', 'bt_engine_number'], 'bt_hull'],
      [['bt_hull', 'bt_engine_number'], 'bt_hull'],
      [['bt_engine_number'], 'bt_engine_number'],
      [['bt_trailer_number'], 'bt_trailer_number'],
    ]);
    expect(byKey.get('bt_trailer')?.measure).toBeNull();
    expect(publicUnitFields(boats(), 'bt_trailer')).not.toContain('usage_amount');
  });

  it('boats: ten to twenty fields, each listed by a class', () => {
    const { fields } = boats();
    const listed = new Set(unit().classes.flatMap((c) => c.fields));
    expect(fields.length).toBeGreaterThanOrEqual(10);
    expect(fields.length).toBeLessThanOrEqual(20);
    expect(fields.filter((f) => !listed.has(f.key))).toEqual([]);
    expect(fields.map((f) => f.order)).toEqual(fields.map((_, i) => 210 + 10 * i));
    expect(fields.some((f) => f.type === 'choice' && (f.options?.length ?? 0) > 1)).toBe(true);
    expect(fields.filter((f) => f.indexed === true).length).toBeLessThanOrEqual(10);
    expect(fields.every((f) => f.on === 'unit')).toBe(true);
    const { equipment } = unit();
    expect(equipment.length).toBeGreaterThanOrEqual(15);
    expect(equipment.length).toBeLessThanOrEqual(30);
  });

  it('boats: the patterns take invented numbers that fit and refuse others', () => {
    const serial = {
      fit: ['QQ0', 'ZZZ999999', '00000000000000000000', 'TESTENGINE', 'XX00XX00'],
      not: ['QQ', 'QQ0000000000000000000', 'qq000', 'QQ 000', 'QQ-000'],
    };
    const cases: Record<string, { fit: string[]; not: string[] }> = {
      bt_hull: {
        fit: ['QQZ00000A000', 'ZZZ00000L999', 'QQQZZ999A000', 'QQZZZ00000A000', 'ZZQQQ00000A000'],
        not: ['QQZ00000A00', 'QQZ00000A00000Z', 'qqz00000a000', 'QQ-Z0000A000', 'QQ Z00000A000'],
      },
      bt_engine_number: serial,
      bt_trailer_number: serial,
    };
    for (const identifier of unit().identifiers) {
      const pattern = parsePattern(identifier.pattern);
      if (pattern === null) throw new Error(`no pattern: ${identifier.key}`);
      const { fit, not } = cases[identifier.key] ?? { fit: [], not: [] };
      expect(fit.length).toBeGreaterThanOrEqual(5);
      for (const value of fit) expect(matchesPattern(pattern, value), value).toBe(true);
      for (const value of not) expect(matchesPattern(pattern, value), value).toBe(false);
    }
  });

  it('boats: one object per field, shown only for its classes, and the public fields', () => {
    const pack = boats();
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
      for (const key of shown) {
        expect([...PUBLIC_UNIT_COLUMNS, ...c.fields], key).toContain(key);
      }
    }
  });

  it('boats: each fact has a row with its day, its standing and a path of the pack', () => {
    const rows = readFileSync(FACTS, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('| BT-'))
      .map((line) =>
        line
          .split('|')
          .slice(1, -1)
          .map((cell) => cell.trim()),
      );
    expect(rows.map((row) => row[0])).toEqual(['BT-1', 'BT-2', 'BT-3']);
    for (const row of rows) {
      const [id, fact, source, day, confirmed, used = ''] = row;
      expect(row, id).toHaveLength(6);
      expect(fact, id).toMatch(/\S/);
      expect(day, id).toMatch(/^20\d\d-\d\d-\d\d$/);
      expect(['confirmed: true', 'confirmed: false'], id).toContain(confirmed);
      if (confirmed === 'confirmed: true') expect(source, id).toContain('https://');
      expect(at(boats(), used.replaceAll('`', '')), `${id} ${used}`).toBeDefined();
    }
  });
});
