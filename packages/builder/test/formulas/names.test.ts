// `formulaNames` offers exactly the names the formula language resolves (`formulaEnv` of
// `@erp/records/formula`, which the server's check uses), on a schema with every field type.
import {
  type ConfigDoc,
  effectiveConfig,
  type FieldBody,
  type FieldOption,
  toSchemaView,
} from '@erp/config';
import { FORMULA_SYSTEM_NAMES, formulaEnv } from '@erp/records/formula';
import { type FormulaPurpose, planFormula } from '@erp/records/formula/server';
import { FIELD_TYPE_KEYS } from '@erp/records/model';
import { describe, expect, it } from 'vitest';
import type { FormulaName } from '../../src/formulas/LazyFormulaEditor.tsx';
import { formulaNames } from '../../src/formulas/names.ts';
import { type TypeView, typesOf } from '../../src/schema-editor/model.ts';

const id = (n: number) => `0190f300-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [DEAL, COMPANY, TASK, HANDOVER, OWNER, NOTES] = [1, 2, 3, 4, 5, 6].map(id) as [
  string,
  string,
  string,
  string,
  string,
  string,
];

const type = (typeId: string, key: string, name: string, pluralName: string) => ({
  id: typeId,
  kind: 'record_type' as const,
  key,
  rev: 1,
  body: { name: { en: name }, pluralName: { en: pluralName }, storage: 'json' as const },
});
let last = 100;
const field = (typeId: string, key: string, more: Partial<FieldBody> = {}) => {
  last += 1;
  return {
    id: id(last),
    kind: 'field' as const,
    key,
    rev: 1,
    body: { typeId, type: 'text' as const, name: { en: `The ${key}` }, order: last, ...more },
  };
};

const OPTIONS: FieldOption[] = [
  { id: 'open', label: { en: 'Open', de: 'Offen' } },
  { id: 'won', label: { en: 'Won' } },
];
const extra = (t: string): Partial<FieldBody> =>
  t === 'choice' || t === 'multiChoice'
    ? { options: OPTIONS }
    : t === 'reference' || t === 'multiReference'
      ? { targetTypeId: COMPANY }
      : {};

const doc = {
  schemaVersion: 1,
  objects: [
    type(DEAL, 'deal', 'Deal', 'Deals'),
    type(COMPANY, 'company', 'Company', 'Companies'),
    type(TASK, 'task', 'Task', 'Tasks'),
    type(HANDOVER, 'handover', 'Handover', 'Handovers'),
    type(OWNER, 'owner', 'Owner record', 'Owner records'),
    type(NOTES, 'x_text', 'Note', 'Notes'),
    // One field of every type there is.
    ...FIELD_TYPE_KEYS.map((t) =>
      field(DEAL, `x_${t.toLowerCase()}`, { type: t, name: { en: t, de: `${t} DE` }, ...extra(t) }),
    ),
    // A field named like a system name wins over it, an unusable one too.
    field(DEAL, 'updated_by', { type: 'attachment' }),
    field(DEAL, 'created_at'),
    field(COMPANY, 'name'),
    field(COMPANY, 'parent', { type: 'reference', targetTypeId: COMPANY }),
    field(TASK, 'deal', { type: 'reference', targetTypeId: DEAL }),
    field(TASK, 'hours', { type: 'number' }),
    // Two references to one type: a name for each.
    field(HANDOVER, 'from_deal', { type: 'reference', targetTypeId: DEAL }),
    field(HANDOVER, 'to_deal', { type: 'reference', targetTypeId: DEAL }),
    // Reverse names that a system name and a field take.
    field(OWNER, 'deal', { type: 'reference', targetTypeId: DEAL }),
    field(NOTES, 'deal', { type: 'reference', targetTypeId: DEAL }),
  ],
} as unknown as ConfigDoc;

const effective = effectiveConfig({ layers: [], doc });
const types = typesOf(effective.objects, new Set());
const schema = toSchemaView(effective);

/** Every text that could be a name in this schema. */
const candidates = [
  ...FORMULA_SYSTEM_NAMES.keys(),
  'version',
  'ownerId',
  'nothing',
  ...types.flatMap((t) => [t.key, ...t.fields.map((f) => f.key)]),
  ...types.flatMap((t) => t.fields.map((f) => `${t.key}_by_${f.key}`)),
];
/** The names the language resolves on a type, with what each is. */
function resolved(typeId: string, cross: boolean): Record<string, 'value' | 'reverse'> {
  const env = formulaEnv(schema, typeId);
  const out: Record<string, 'value' | 'reverse'> = {};
  for (const name of candidates) {
    const info = env.field(name);
    if (info) {
      if (!info.unusable) out[name] = 'value';
    } else if (cross && env.reverse(name)) out[name] = 'reverse';
  }
  return out;
}
const asResolved = (names: readonly FormulaName[]) =>
  Object.fromEntries(names.map((n) => [n.name, n.kind === 'reverse' ? 'reverse' : 'value']));
const offered = (typeId: string, cross = true) =>
  formulaNames(types, typeId, { cross, lang: 'en' });
const find = (names: readonly FormulaName[], name: string) => {
  const found = names.find((n) => n.name === name);
  if (!found) throw new Error(`${name} is not offered`);
  return found;
};

describe('formulaNames', () => {
  it.each(types.map((t) => [t.key, t.id]))(
    'offers on %s every name the language resolves, and no other',
    (_key, typeId) => {
      for (const cross of [true, false]) {
        const names = offered(typeId, cross);
        expect(asResolved(names)).toEqual(resolved(typeId, cross));
        expect(new Set(names.map((n) => n.name)).size).toBe(names.length);
      }
    },
  );

  it('offers behind a relation what the language resolves on the related type', () => {
    const deal = offered(DEAL);
    const company = find(deal, 'x_reference');
    expect(company.kind).toBe('relation');
    const behind = company.children?.() ?? [];
    expect(asResolved(behind)).toEqual(resolved(COMPANY, false));
    // A type that points to itself: as deep as it is asked, never by itself.
    const parent = find(find(behind, 'parent').children?.() ?? [], 'parent');
    expect(asResolved(parent.children?.() ?? [])).toEqual(resolved(COMPANY, false));

    const task = find(deal, 'task');
    expect(task).toMatchObject({ kind: 'reverse', label: 'Tasks' });
    expect(asResolved(task.children?.() ?? [])).toEqual(resolved(TASK, false));
    expect(find(deal, 'handover_by_to_deal').label).toBe('Handovers (The to_deal)');
  });

  it('gives each kind and its label in the language asked for', () => {
    const names = formulaNames(types, DEAL, {
      cross: true,
      lang: 'de',
      systemLabel: (f) => `[${f}]`,
    });
    expect(find(names, 'x_number')).toEqual({
      name: 'x_number',
      label: 'number DE',
      kind: 'field',
    });
    expect(find(names, 'owner')).toEqual({ name: 'owner', label: '[ownerId]', kind: 'system' });
    for (const key of ['x_choice', 'x_multichoice']) {
      expect(find(names, key).options).toEqual([
        { id: 'open', label: 'Offen' },
        { id: 'won', label: 'Won' },
      ]);
    }
    // Without a label from the caller a system name shows as it is written.
    expect(find(offered(DEAL), 'owner').label).toBe('owner');
  });

  it('knows the system names of the language, each for its system field', () => {
    const names = formulaNames(types, COMPANY, { cross: false, lang: 'en', systemLabel: (f) => f });
    expect(names.filter((n) => n.kind === 'system').map((n) => [n.name, n.label])).toEqual([
      ...FORMULA_SYSTEM_NAMES,
    ]);
  });

  it('leads only to names the check takes, for each purpose', () => {
    const codes = (purpose: FormulaPurpose, src: string) => {
      const r = planFormula(schema, DEAL, src, purpose);
      return r.ok ? [] : r.issues.map((i) => i.code);
    };
    for (const [purpose, cross] of [
      ['default', false],
      ['showWhen', false],
      ['computed', true],
      ['rule', true],
    ] as const) {
      const paths = offered(DEAL, cross).flatMap((n) =>
        n.kind === 'reverse'
          ? (n.children?.() ?? []).map((c) => `COUNT(${n.name}.${c.name}) > 0`)
          : [n.name, ...(n.children?.() ?? []).map((c) => `${n.name}.${c.name}`)].map(
              (path) => `ISBLANK(${path})`,
            ),
      );
      expect(paths.length).toBeGreaterThan(15);
      for (const src of paths) expect([src, ...codes(purpose, src)]).toEqual([src]);
    }
    // The way over a relation, which `cross: false` leaves out, is refused there.
    for (const purpose of ['default', 'showWhen'] as const) {
      expect(codes(purpose, 'ISBLANK(x_reference.name)')).toEqual(['not_allowed_here']);
    }
  });

  it('draws a type it does not know, and one with odd fields, without breaking', () => {
    const odd = (key: string, body: Record<string, unknown>) => ({
      id: id(900),
      key,
      body: { typeId: DEAL, name: {}, order: 1, ...body } as unknown as FieldBody,
    });
    const strange: TypeView = {
      ...(types.find((t) => t.id === DEAL) as TypeView),
      fields: [
        odd('later', { type: 'aTypeOfTomorrow' }),
        odd('proto', { type: 'constructor' }),
        odd('no_target', { type: 'reference' }),
        odd('gone', { type: 'reference', targetTypeId: id(999) }),
        odd('empty', { type: 'choice' }),
        odd('plain', { type: 'number' }),
      ],
    };
    const names = formulaNames([strange], DEAL, { cross: true, lang: 'en' });
    expect(names.filter((n) => n.kind !== 'system')).toEqual([
      { name: 'gone', label: 'gone', kind: 'field' },
      { name: 'empty', label: 'empty', kind: 'field' },
      { name: 'plain', label: 'plain', kind: 'field' },
    ]);
    expect(formulaNames(types, id(998), { cross: true, lang: 'en' })).toEqual([]);
  });
});
