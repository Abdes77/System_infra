// The words and the asks behind a report block: the screen catalog has the words of the paper
// catalog, the texts of a value are the paper's for every type of field, and names are asked in
// portions. And the member `lazyData` of a definition.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { reportCtx, SCOPE } from '../../../print/test/report/fixtures.ts';
import { BlockDefinitionError, defineBlock } from '../../src';
import { reportTableBlock } from '../../src/blocks/report.table/definition.ts';
import { tableSettings } from '../../src/blocks/report.table/settings.ts';
import {
  filterFields,
  NO_ANSWERS,
  nameAsks,
  reportContext,
  reportTimeZone,
} from '../../src/report/context.ts';
import { i18n } from '../contract/helpers.tsx';

type Catalog = { [key: string]: string | Catalog };
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8')) as { reports: Catalog };
const flat = (c: Catalog, at = ''): [string, string][] =>
  Object.entries(c).flatMap(([k, v]) =>
    typeof v === 'string' ? [[at + k, v] as [string, string]] : flat(v, `${at}${k}.`),
  );

const page = { i18n, scope: SCOPE, recordTypes: [], timeZone: reportTimeZone() };

describe('the words', () => {
  it('of the paper catalog stand in the screen catalog, but for what only a file says', () => {
    const paper = flat(read('packages/server/src/print/locales/en.json').reports).filter(
      // Its sheets, notices and time of the data, and the copy of a shared screen (`report/screen.ts`).
      ([key]) => !/^(sheet\.|notice\.|screen\.|dataAsOf$|calculatedInvalid$)/.test(key),
    );
    const screen = new Map(flat(read('packages/i18n/locales/en.json').reports));
    expect(paper.length).toBeGreaterThan(20);
    for (const [key, text] of paper) {
      expect(screen.get(key), key).toBe(text.replace(/\{(\w+)\}/g, '{{$1}}'));
    }
  });

  it('are filled in as on paper, a name with signs of its own too', () => {
    const screen = reportContext(page, NO_ANSWERS);
    const paper = reportCtx();
    for (const [key, vars] of [
      ['reports:measure.sum', { field: 'Fee & <b>tax</b> {{x}} $t(reports:grandTotal)' }],
      ['reports:period.quarter', { quarter: 2, year: '2026' }],
      ['reports:grandTotal', undefined],
    ] as const) {
      expect(screen.t(key, vars)).toBe(paper.t(key, vars));
    }
  });

  it('of a value are the ones of the paper', () => {
    const screen = reportContext(page, NO_ANSWERS);
    const paper = reportCtx({ timeZone: page.timeZone });
    const options = [{ id: 'a', label: { en: 'A' } }];
    for (const [type, value] of [
      ['number', 1234.5],
      ['number', null],
      ['money', { amount: 1050, currency: 'JPY' }],
      ['date', '2026-02-28'],
      ['dateTime', '2026-02-28T23:30:00.000Z'],
      ['boolean', true],
      ['boolean', false],
      ['choice', 'a'],
      ['text', 'plain'],
    ] as const) {
      const field = { type, options };
      expect(screen.format(field, value), type).toBe(paper.format(field, value));
    }
    // The number of files is put in by the formatter, not by the catalog.
    expect(screen.format({ type: 'attachment' }, ['f'])).toBe('1 file');
    expect(screen.format({ type: 'attachment' }, ['f', 'g'])).toBe('2 files');
  });
});

describe('what is asked', () => {
  it('names each record, person and company once, by type, nothing for empty values', () => {
    const ref = (typeId: string) => ({ id: 'r', type: 'reference', targetTypeId: typeId });
    const user = { id: 'u', type: 'user' };
    expect(
      nameAsks([
        { field: ref('A'), value: '2' },
        { field: ref('B'), value: '1' },
        { field: { ...ref('A'), type: 'multiReference' }, value: ['1', '2'] },
        { field: user, value: 'u1' },
        { field: user, value: 'u1' },
        { field: user, value: null },
        { field: { id: 't', type: 'text' }, value: 'x' },
        { field: undefined, value: 'y' },
      ]),
    ).toEqual([
      { as: 'labels', typeId: 'A', ids: ['1', '2'] },
      { as: 'labels', typeId: 'B', ids: ['1'] },
      { as: 'people', ids: ['u1'] },
    ]);
    expect(nameAsks([])).toEqual([]);
  });

  it('finds every field of a condition', () => {
    const at = (field: string) => ({ field });
    const root = {
      op: 'or',
      args: [
        { op: 'not', arg: { op: 'eq', left: at('a'), right: at('b') } },
        { op: 'in', left: at('c'), right: [{ value: 'field' }, at('d')] },
      ],
    };
    expect(filterFields({ root })).toEqual(['a', 'b', 'c', 'd']);
    expect(filterFields(undefined)).toEqual([]);
  });
});

describe('lazyPrint of a definition', () => {
  it('is optional, a function when present, and never beside print', () => {
    const def = {
      type: 'lazy',
      version: 1,
      feature: 'core' as const,
      settings: z.object({}),
      migrate: () => ({}),
      component: async () => ({ default: () => null }),
    };
    const print = () => ({ kind: 'stack' as const, children: [] });
    const lazyPrint = async () => ({ print });
    expect(defineBlock(def).lazyPrint).toBeUndefined();
    expect(defineBlock({ ...def, lazyPrint }).lazyPrint).toBe(lazyPrint);
    expect(() => defineBlock({ ...def, lazyPrint: 'print' as never })).toThrow(
      BlockDefinitionError,
    );
    expect(() => defineBlock({ ...def, print, lazyPrint })).toThrow(BlockDefinitionError);
  });
});

describe('lazyData of a definition', () => {
  const settings = z.object({});
  const def = {
    type: 'lazy',
    version: 1,
    feature: 'core' as const,
    settings,
    migrate: () => ({}),
    component: async () => ({ default: () => null }),
  };

  it('is optional, and a function when present', () => {
    expect(defineBlock(def).lazyData).toBeUndefined();
    const lazyData = async () => ({ data: () => [] });
    expect(defineBlock({ ...def, lazyData }).lazyData).toBe(lazyData);
    expect(() => defineBlock({ ...def, lazyData: 'query' as never })).toThrow(BlockDefinitionError);
  });

  it('of the report table declares nothing without the record types or the zone', async () => {
    const needs = await reportTableBlock.lazyData?.();
    const s = tableSettings.parse({
      typeId: '50000000-0000-4000-8000-000000000001',
      groupBy: { field: 'ownerId' },
      measures: [{ key: 'n', fn: 'count' }],
    });
    expect(needs?.data(s, SCOPE)).toEqual([]);
    expect(needs?.data(s, SCOPE, [])).toEqual([]);
    expect(needs?.data(s, SCOPE, [], undefined, { timeZone: 'UTC' })).toEqual([]);
  });
});
