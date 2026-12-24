// `report.params` (design part 10, 4.3): its settings (six kinds of item, 1 to 8), the record
// needs of the record items that have a value, the `keyValues` of the values (period from and to,
// the label of a record from its type's label field, an option label, a person's name, text,
// a number), and its rows of the sheet "Parameters".
import { describe, expect, it } from 'vitest';
import type { DocNode } from '../../src/model.ts';
import { reportParams } from '../../src/report/params.ts';
import type { ParamsSettings } from '../../src/report/settings/params.ts';
import { collectNeeds } from '../../src/walk.ts';
import { COMPANY, F, row } from '../blocks/fake-ctx.ts';
import { D, DEAL, node, REPORT_TYPES, reportCtx, reportWalk, SCOPE, WON } from './fixtures.ts';

const ok = (s: unknown) => reportParams.settings.safeParse(s).success;
const parse = (items: object[]): ParamsSettings => reportParams.settings.parse({ items });
const env = { recordTypes: REPORT_TYPES, timeZone: 'Europe/Amsterdam' };

const ACME = '30000000-0000-4000-8000-000000000002';
const period = { kind: 'period', fromVar: 'from', toVar: 'to', initial: 'thisMonth' };
const company = { kind: 'record', var: 'company', typeId: COMPANY };

/** The company type of the fixtures with a label field, as the person's resolved type. */
const typesWithLabel = REPORT_TYPES.map((t) =>
  t.id === COMPANY ? { ...t, labelFieldId: F.companyName } : t,
);
const withLabel = { recordTypes: typesWithLabel, timeZone: 'Europe/Amsterdam' };
const scopeOf = (vars: Record<string, unknown>) => ({ ...SCOPE, vars }) as typeof SCOPE;

function printed(s: ParamsSettings, c: ReturnType<typeof reportCtx>) {
  const doc = reportParams.print(s, c, {}) as DocNode & { kind: 'keyValues' };
  expect(doc.kind).toBe('keyValues');
  return doc.rows;
}

function sheetRows(s: ParamsSettings, c: ReturnType<typeof reportCtx>) {
  const result = reportParams.sheet?.(s, c);
  if (result?.kind !== 'params') throw new Error('no params');
  return result.rows;
}

describe('report.params settings', () => {
  it('accepts an item of each kind', () => {
    expect(
      ok({
        items: [
          { ...period, label: { en: 'Period' } },
          { ...company, label: { en: 'Customer' } },
          { kind: 'choice', var: 'stage', typeId: DEAL, fieldId: D.stage },
          { kind: 'user', var: 'owner' },
          { kind: 'text', var: 'note' },
          { kind: 'number', var: 'minimum' },
        ],
      }),
    ).toBe(true);
    for (const initial of [
      'thisMonth',
      'lastMonth',
      'thisQuarter',
      'lastQuarter',
      'thisYear',
      'lastYear',
      'last12Months',
      'none',
    ]) {
      expect(ok({ items: [{ ...period, initial }] })).toBe(true);
    }
  });

  it('accepts 1 to 8 items and refuses the rest', () => {
    const text = (i: number) => ({ kind: 'text', var: `v${i}` });
    expect(ok({ items: [text(0)] })).toBe(true);
    expect(ok({ items: Array.from({ length: 8 }, (_, i) => text(i)) })).toBe(true);
    expect(ok({ items: [] })).toBe(false);
    expect(ok({ items: Array.from({ length: 9 }, (_, i) => text(i)) })).toBe(false);
    expect(ok({})).toBe(false);
  });

  it('refuses an item that lacks what its kind needs', () => {
    expect(ok({ items: [{ kind: 'period', fromVar: 'from', toVar: 'to' }] })).toBe(false);
    expect(ok({ items: [{ ...period, initial: 'someday' }] })).toBe(false);
    expect(ok({ items: [{ ...period, toVar: undefined }] })).toBe(false);
    expect(ok({ items: [{ kind: 'record', var: 'c' }] })).toBe(false);
    expect(ok({ items: [{ kind: 'choice', var: 'c', typeId: DEAL }] })).toBe(false);
    expect(ok({ items: [{ kind: 'user' }] })).toBe(false);
    expect(ok({ items: [{ kind: 'date', var: 'd' }] })).toBe(false);
    expect(ok({ items: [{ kind: 'text', var: '1x' }] })).toBe(false);
  });

  it('is version 1 of reports.pages, migrated by parsing', () => {
    expect(reportParams.type).toBe('report.params');
    expect(reportParams.version).toBe(1);
    expect(reportParams.feature).toBe('reports.pages');
    expect(reportParams.migrate({ items: [period] }, 1)).toEqual(parse([period]));
  });
});

describe('report.params needs', () => {
  it('asks a record for each record item that has a value, with its label field', () => {
    const s = parse([period, company, { ...company, var: 'other', typeId: DEAL }]);
    const scope = scopeOf({ company: ACME, other: null });
    expect(reportParams.needs?.(s, scope, withLabel)).toEqual([
      { source: 'records', kind: 'record', typeId: COMPANY, id: ACME, fields: [F.companyName] },
    ]);
  });

  it('asks nothing for an unset variable, a number, a type the person cannot see', () => {
    const s = parse([company]);
    expect(reportParams.needs?.(s, scopeOf({ company: null }), withLabel)).toEqual([]);
    expect(reportParams.needs?.(s, scopeOf({ company: '' }), withLabel)).toEqual([]);
    expect(reportParams.needs?.(s, scopeOf({ company: 5 }), withLabel)).toEqual([]);
    expect(reportParams.needs?.(s, scopeOf({}), withLabel)).toEqual([]);
    expect(
      reportParams.needs?.(s, scopeOf({ company: ACME }), { ...withLabel, recordTypes: [] }),
    ).toEqual([]);
    expect(reportParams.needs?.(s, scopeOf({ company: ACME }))).toEqual([]);
  });

  it('asks a record without fields for a type that has no label field', () => {
    expect(reportParams.needs?.(parse([company]), scopeOf({ company: ACME }), env)).toEqual([
      { source: 'records', kind: 'record', typeId: COMPANY, id: ACME },
    ]);
  });

  it('collects through the walk exactly the needs the print asks for', () => {
    const s = parse([period, company]);
    const walk = reportWalk(scopeOf({ company: ACME }), { recordTypes: typesWithLabel });
    const collected = collectNeeds(node('report.params', s), walk);
    expect(collected).toHaveLength(1);
    expect(collected[0]).toMatchObject({ kind: 'record', id: ACME });
  });
});

describe('report.params print', () => {
  const company1 = row(COMPANY, ACME, { [F.companyName]: 'Acme B.V.' });
  const ctxOf = (vars: Record<string, unknown>, more: object = {}) =>
    reportCtx({
      scope: scopeOf(vars),
      recordTypes: typesWithLabel,
      records: [company1],
      people: { u1: 'Ann Smith' },
      ...more,
    });

  const s = parse([
    period,
    { ...company, label: { en: 'Customer' } },
    { kind: 'choice', var: 'stage', typeId: DEAL, fieldId: D.stage },
    { kind: 'user', var: 'owner' },
    { kind: 'text', var: 'note', label: { en: 'Note' } },
    { kind: 'number', var: 'minimum' },
  ]);
  const vars = {
    from: '2026-03-01',
    to: '2026-03-31',
    company: ACME,
    stage: WON,
    owner: 'u1',
    note: 'Quarter close',
    minimum: 1500,
  };

  it('prints the values: period from and to, the record label, option label, name, text, number', () => {
    expect(printed(s, ctxOf(vars))).toEqual([
      { label: 'Period (from)', value: 'Mar 1, 2026' },
      { label: 'Period (to)', value: 'Mar 31, 2026' },
      { label: 'Customer', value: 'Acme B.V.' },
      { label: 'Choice', value: 'Won' },
      { label: 'Person', value: 'Ann Smith' },
      { label: 'Note', value: 'Quarter close' },
      { label: 'Number', value: '1,500' },
    ]);
  });

  it('prints the option label in the language of the context', () => {
    expect(printed(s, ctxOf(vars, { lang: 'nl' }))[3]?.value).toBe('Gewonnen');
  });

  it('prints the empty text for what is not set, the neutral words for a record not seen', () => {
    const rows = printed(s, ctxOf({ company: ACME }, { records: [] }));
    expect(rows.map((r) => r.value)).toEqual(['—', '—', 'Not available', '—', '—', '—', '—']);
    const unset = printed(s, ctxOf({}, { records: [] }));
    expect(unset.map((r) => r.value)).toEqual(['—', '—', '—', '—', '—', '—', '—']);
  });

  it('falls back to the label of the record for a type without a label field', () => {
    const plain = ctxOf(vars, {
      recordTypes: REPORT_TYPES,
      labels: { [`${COMPANY}:${ACME}`]: 'Acme (label)' },
    });
    expect(printed(parse([company]), plain)[0]?.value).toBe('Acme (label)');
  });
});

describe('report.params sheet', () => {
  it('gives a row per item: label, then the dates, the value', () => {
    const ctx = reportCtx({
      scope: scopeOf({
        from: '2026-03-01',
        to: '2026-03-31',
        company: ACME,
        stage: WON,
        owner: 'u1',
        note: 'Quarter close',
        minimum: 1500,
      }),
      recordTypes: typesWithLabel,
      records: [row(COMPANY, ACME, { [F.companyName]: 'Acme B.V.' })],
      people: { u1: 'Ann Smith' },
    });
    const s = parse([
      period,
      company,
      { kind: 'choice', var: 'stage', typeId: DEAL, fieldId: D.stage },
      { kind: 'user', var: 'owner' },
      { kind: 'text', var: 'note' },
      { kind: 'number', var: 'minimum' },
    ]);
    expect(sheetRows(s, ctx)).toEqual([
      ['Period', { date: '2026-03-01' }, { date: '2026-03-31' }],
      ['Record', 'Acme B.V.'],
      ['Choice', 'Won'],
      ['Person', 'Ann Smith'],
      ['Text', 'Quarter close'],
      ['Number', 1500],
    ]);
  });

  it('has empty cells for unset variables', () => {
    const ctx = reportCtx({ scope: scopeOf({}), recordTypes: typesWithLabel });
    const s = parse([period, { kind: 'text', var: 'note' }, { kind: 'number', var: 'n' }]);
    expect(sheetRows(s, ctx)).toEqual([
      ['Period', null, null],
      ['Text', null],
      ['Number', null],
    ]);
  });
});
