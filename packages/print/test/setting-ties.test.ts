// What `resolveConfig` takes out of a block with a hidden measure or column
// (`packages/config/src/setting-ties.ts`, configuration.md §5.9, step TUI10S03) is data in
// `@erp/config`, which cannot import these settings. This keeps it true: every needed list is one
// the block cannot be without, every tied setting names a key of the block, the block refuses a
// name that stayed behind, and it parses what is left once the naming parts are gone.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { SETTING_TIES } from '../../config/src/setting-ties.ts';
import { printBlockSettings } from '../src/blocks/settings/index.ts';
import { reportBlockSettings } from '../src/report/settings/index.ts';

const id = (n: number) => `0190f522-0000-7000-8000-${String(n).padStart(12, '0')}`;
type Obj = Record<string, unknown>;
const DEFS = new Map([...printBlockSettings, ...reportBlockSettings].map((d) => [d.type, d]));

const en = (text: string) => ({ en: text });
/** Settings of each listed block: two elements in the needed list, each tied setting names `b`. */
const FULL: Record<string, Obj> = {
  'report.table': {
    typeId: id(1),
    groupBy: { field: id(2) },
    measures: [
      { key: 'a', fn: 'count' },
      { key: 'b', fn: 'sum', field: id(3) },
    ],
    calculated: [{ key: 'c', label: en('Average'), formula: 'b / a', format: 'number' }],
    sort: { by: 'b', dir: 'asc' },
  },
  'report.list': { typeId: id(1), columns: [id(2), id(3)] },
  'report.params': {
    items: [
      { kind: 'user', var: 'who' },
      { kind: 'choice', var: 'band', typeId: id(1), fieldId: id(3) },
    ],
  },
  'print.lines': {
    typeId: id(1),
    refFieldId: id(2),
    columns: [
      { key: 'a', fieldId: id(3) },
      { key: 'b', fieldId: id(4) },
    ],
    totals: [{ columnKey: 'b', label: en('Sum') }],
  },
  'print.fields': { fields: [{ fieldId: id(2) }, { fieldId: id(3) }], columns: 1 },
  'print.totals': { rows: [{ fieldId: id(2) }, { fieldId: id(3) }] },
};

interface Schema {
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  type?: string;
  minItems?: number;
  'x-widget'?: string;
}
const defOf = (type: string) => {
  const def = DEFS.get(type);
  if (def === undefined) throw new Error(`no settings of ${type}`);
  return def;
};
const schemaOf = (type: string) =>
  z.toJSONSchema(defOf(type).settings, { io: 'input', unrepresentable: 'any' }) as Schema;
const fits = (type: string, settings: Obj) => defOf(type).settings.safeParse(settings).success;
const without = (settings: Obj, ...members: string[]): Obj =>
  Object.fromEntries(Object.entries(settings).filter(([name]) => !members.includes(name)));

const TYPES = Object.entries(SETTING_TIES).map(([type, ties]) => ({ type, ...ties }));
const TIED = TYPES.flatMap(({ type, needed, tied }) => tied.map((t) => ({ type, needed, ...t })));

describe('the settings that are made of other settings of a block', () => {
  it('are the decided ones', () => {
    expect(SETTING_TIES).toEqual({
      'report.table': {
        needed: 'measures',
        tied: [
          { member: 'calculated', names: 'formula', formula: true },
          { member: 'sort', names: 'by' },
        ],
      },
      'report.list': { needed: 'columns', tied: [] },
      'report.params': { needed: 'items', tied: [] },
      'print.lines': { needed: 'columns', tied: [{ member: 'totals', names: 'columnKey' }] },
      'print.fields': { needed: 'fields', tied: [] },
      'print.totals': { needed: 'rows', tied: [] },
    });
  });

  it('list every block of the package whose needed list can lose its last field', () => {
    /** Whether a schema holds a setting that names a field or is a formula, at any depth. */
    const namesField = (v: unknown): boolean =>
      typeof v === 'object' &&
      v !== null &&
      (['field', 'formula'].includes((v as Schema)['x-widget'] ?? '') ||
        Object.values(v).some(namesField));
    const needing = [...DEFS.keys()].filter((type) =>
      Object.values(schemaOf(type).properties ?? {}).some(
        (p) => p.type === 'array' && (p.minItems ?? 0) > 0 && namesField(p),
      ),
    );
    expect(needing.sort()).toEqual(Object.keys(SETTING_TIES).sort());
  });

  it.each(TYPES)('$type cannot be without an element in $needed', ({ type, needed }) => {
    const full = FULL[type] as Obj;
    expect(fits(type, full)).toBe(true);
    const at = schemaOf(type);
    expect(at.properties?.[needed]).toMatchObject({ type: 'array', minItems: 1 });
    expect(at.required).toContain(needed);
    expect(fits(type, { ...full, [needed]: [] })).toBe(false);
  });

  it.each(TIED)(
    '$type $member names a key of $needed by $names, and may be left out',
    ({ type, needed, member, names, formula }) => {
      const at = schemaOf(type);
      expect(at.properties?.[needed]?.items?.properties?.key).toMatchObject({ type: 'string' });
      const setting = at.properties?.[member];
      const holder = setting?.type === 'array' ? setting.items : setting;
      expect(holder?.properties?.[names]).toMatchObject({ type: 'string' });
      expect(holder?.properties?.[names]?.['x-widget'] === 'formula').toBe(formula === true);
      expect(at.required ?? []).not.toContain(member);
      expect(setting?.minItems ?? 0).toBe(0);
    },
  );

  it.each(TYPES)(
    '$type parses once what names a taken element is gone',
    ({ type, needed, tied }) => {
      const full = FULL[type] as Obj;
      const less = { ...full, [needed]: (full[needed] as unknown[]).slice(0, 1) };
      const gone = tied.map((t) => t.member);
      expect(fits(type, without(less, ...gone))).toBe(true);
      // A tied list is kept empty, not left out.
      const emptied = Object.fromEntries(
        gone.filter((m) => Array.isArray(full[m])).map((m) => [m, []]),
      );
      expect(fits(type, { ...without(less, ...gone), ...emptied })).toBe(true);
      // A name that stayed behind breaks the block; a formula does not, but prints nothing.
      for (const t of tied) {
        const stayed = { ...without(less, ...gone), [t.member]: full[t.member] };
        expect(fits(type, stayed), t.member).toBe(t.formula === true);
      }
    },
  );
});
