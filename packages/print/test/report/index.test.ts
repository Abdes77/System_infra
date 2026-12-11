// The entry `@erp/print/report`: the names it exports, `reportDefs` and `registerReportBlocks`,
// the two feature keys, and every paper text the definitions ask for in the server's catalog.
import { FEATURES, isFeatureKey } from '@erp/config';
import { describe, expect, it } from 'vitest';
import * as entry from '../../src/report/index.ts';
import { createPrintRegistry, definePrint, PrintDefinitionError } from '../../src/walk.ts';
import { fakeCtx } from '../blocks/fake-ctx.ts';
import { D, DEAL, REPORT_TYPES, SCOPE, serverText } from './fixtures.ts';

describe('@erp/print/report', () => {
  it('exports the names of the brief', () => {
    for (const name of [
      'reportDefs',
      'registerReportBlocks',
      'rangeFilter',
      'comparisonRange',
      'periodOf',
      'withInitialPeriods',
      'buildReportSheets',
    ]) {
      expect(typeof (entry as Record<string, unknown>)[name], name).not.toBe('undefined');
    }
    expect(entry.REPORT_FORMAT_KEY).toBe('$reportFormat');
  });

  it('holds report.table, version 1 of reports.pages, with a sheet', () => {
    expect(entry.reportDefs.map((d) => d.type)).toEqual(['report.table']);
    const [table] = entry.reportDefs;
    expect(table?.feature).toBe('reports.pages');
    expect(table?.version).toBe(1);
    expect(typeof table?.sheet).toBe('function');
    expect(typeof table?.needs).toBe('function');
  });

  it('registers every definition once', () => {
    const registry = createPrintRegistry();
    entry.registerReportBlocks(registry);
    expect(registry.types()).toEqual(['report.table']);
    expect(() => entry.registerReportBlocks(registry)).toThrow(PrintDefinitionError);
  });

  it('reads the export format from the scope, pdf when absent', () => {
    expect(entry.reportFormat(SCOPE)).toBe('pdf');
    expect(entry.reportFormat({ ...SCOPE, page: { $reportFormat: 'xlsx' } })).toBe('xlsx');
    expect(entry.reportFormat({ ...SCOPE, page: { $reportFormat: 'csv' } })).toBe('pdf');
  });
});

describe('the feature keys of reports', () => {
  it('are in FEATURES with a description, and definePrint refuses an unknown key', () => {
    for (const key of ['reports.pages', 'reports.export']) {
      expect(isFeatureKey(key), key).toBe(true);
      const info = FEATURES.find((f) => f.key === key);
      expect(info?.description).toMatch(/off unless granted$/);
    }
    expect(() =>
      definePrint({
        ...entry.reportTable,
        type: 'report.unknown',
        feature: 'reports.unknown',
      }),
    ).toThrow(PrintDefinitionError);
  });
});

describe('the paper texts of the report definitions', () => {
  it('are each in the server catalog, in English', () => {
    const asked = new Set<string>();
    const ctx = fakeCtx({
      scope: SCOPE,
      recordTypes: REPORT_TYPES,
      totals: (need) =>
        need.groupBy
          ? {
              groups: [{ key: '2026-03-01', values: [1, 2, 3] }],
              truncated: false,
              computedAt: '2026-03-05T09:30:00.000Z',
            }
          : { groups: [{ key: null, values: [1, 2, 3] }], truncated: false },
    });
    const t = ctx.t;
    ctx.t = (key, vars) => {
      asked.add(key);
      return t(key, vars);
    };
    for (const period of ['day', 'week', 'month', 'quarter', 'year'] as const) {
      const settings = entry.reportTable.settings.parse({
        typeId: DEAL,
        groupBy: { field: 'createdAt', period },
        thenBy: { field: D.stage },
        measures: [
          { key: 'n', fn: 'count' },
          { key: 's', fn: 'sum', field: D.qty },
          { key: 'a', fn: 'avg', field: D.qty },
        ],
        totalRow: true,
      });
      entry.reportTable.print(settings, ctx, {});
      entry.reportTable.sheet?.(settings, ctx);
    }
    entry.buildReportSheets(
      {
        id: 'p',
        type: 'layout.stack',
        v: 1,
        settings: {},
        children: [],
      },
      { registry: createPrintRegistry(), features: [], scope: SCOPE },
      ctx,
    );
    for (const key of [
      'reports:sheet.parameters',
      'reports:sheet.parameter',
      'reports:sheet.value',
      'reports:sheet.figures',
      'reports:sheet.figure',
      'reports:sheet.earlier',
      'reports:sheet.change',
      'reports:sheet.changePercent',
      'reports:other',
      'reports:field.ownerId',
      'reports:field.createdBy',
      'reports:field.updatedAt',
      'reports:field.updatedBy',
      'reports:field.id',
      'reports:field.version',
    ]) {
      asked.add(key);
    }
    expect(asked.size).toBeGreaterThan(15);
    for (const key of asked) {
      expect(key, key).toMatch(/^reports:/);
      expect(serverText(key), key).toEqual(expect.any(String));
    }
    expect(serverText('reports:asOf')).toContain('{time}');
    expect(serverText('reports:measure.sum')).toContain('{field}');
  });
});
