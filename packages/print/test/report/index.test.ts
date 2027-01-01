// The entry `@erp/print/report`: the names it exports, `reportDefs` and `registerReportBlocks`,
// the two feature keys, and every paper text the definitions ask for in the server's catalog.
import { FEATURES, isFeatureKey } from '@erp/config';
import { describe, expect, it } from 'vitest';
import * as entry from '../../src/report/index.ts';
import { createPrintRegistry, definePrint, PrintDefinitionError } from '../../src/walk.ts';
import { fakeCtx, row } from '../blocks/fake-ctx.ts';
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
      'calculatedIssues',
      'planCalculated',
      'evalCalculated',
    ]) {
      expect(typeof (entry as Record<string, unknown>)[name], name).not.toBe('undefined');
    }
    expect(entry.REPORT_FORMAT_KEY).toBe('$reportFormat');
  });

  it('holds the seven report types of design 4.3, version 1, each with a sheet', () => {
    expect(entry.reportDefs.map((d) => d.type)).toEqual([
      'report.params',
      'report.table',
      'report.pivot',
      'report.chart',
      'report.compare',
      'report.list',
      'report.export',
    ]);
    for (const def of entry.reportDefs) {
      expect(def.feature, def.type).toBe(
        def.type === 'report.export' ? 'reports.export' : 'reports.pages',
      );
      expect(def.version, def.type).toBe(1);
      expect(typeof def.sheet, def.type).toBe('function');
    }
    const withNeeds = entry.reportDefs.filter((d) => typeof d.needs === 'function');
    expect(withNeeds.map((d) => d.type)).toEqual([
      'report.params',
      'report.table',
      'report.pivot',
      'report.chart',
      'report.compare',
      'report.list',
    ]);
  });

  it('registers every definition once', () => {
    const registry = createPrintRegistry();
    entry.registerReportBlocks(registry);
    expect(registry.types()).toEqual(entry.reportDefs.map((d) => d.type));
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
    // The other types: totals with two columns (so the pivot has an "Other") and two series, a
    // list, and a record, each context noting the texts it is asked for.
    const listed = (c: typeof ctx) => {
      const original = c.t;
      c.t = (key, vars) => {
        asked.add(key);
        return original(key, vars);
      };
      return c;
    };
    const more = listed(
      fakeCtx({
        scope: SCOPE,
        recordTypes: REPORT_TYPES,
        totals: (need) => ({
          groups: need.thenBy
            ? [
                { key: 'a', key2: 'x', values: [1] },
                { key: 'a', key2: 'y', values: [2] },
              ]
            : need.groupBy
              ? [
                  { key: 'x', values: [1] },
                  { key: 'y', values: [2] },
                ]
              : [{ key: null, values: [1] }],
          truncated: false,
        }),
        lists: {
          [DEAL]: [row(DEAL, '80000000-0000-4000-8000-000000000001', { [D.name]: 'x' })],
        },
      }),
    );
    const listCtx = more;
    const pivot = entry.reportPivot.settings.parse({
      typeId: DEAL,
      rows: { field: D.stage },
      columns: { field: D.won },
      measure: { fn: 'count' },
      maxColumns: 1,
      rowTotals: true,
      columnTotals: true,
    });
    const chart = entry.reportChart.settings.parse({
      typeId: DEAL,
      groupBy: { field: D.stage },
      seriesBy: { field: D.won },
      measure: { fn: 'count' },
      kind: 'bar',
    });
    const compare = entry.reportCompare.settings.parse({
      typeId: DEAL,
      dateFieldId: D.closed,
      fromVar: 'from',
      toVar: 'to',
      measure: { fn: 'count' },
      compareWith: 'previousPeriod',
    });
    const list = entry.reportList.settings.parse({ typeId: DEAL, columns: [D.name] });
    const params = entry.reportParams.settings.parse({
      items: [
        { kind: 'period', fromVar: 'from', toVar: 'to', initial: 'none' },
        { kind: 'record', var: 'r', typeId: DEAL },
        { kind: 'choice', var: 'c', typeId: DEAL, fieldId: D.stage },
        { kind: 'user', var: 'u' },
        { kind: 'text', var: 't' },
        { kind: 'number', var: 'n' },
      ],
    });
    for (const [def, settings] of [
      [entry.reportPivot, pivot],
      [entry.reportChart, chart],
      [entry.reportCompare, compare],
      [entry.reportParams, params],
    ] as const) {
      def.print(settings as never, more, {});
      def.sheet?.(settings as never, more);
    }
    entry.reportList.print(list, listCtx, {});
    entry.reportList.sheet?.(list, listCtx);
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
      'reports:firstRows',
      'reports:chart.alt',
      'reports:chart.altSeries',
      'reports:chart.pieSeries',
      'reports:compare.earlier',
      'reports:compare.change',
      'reports:compare.changePercent',
      'reports:compare.up',
      'reports:compare.down',
      'reports:compare.same',
      'reports:compare.percent',
      'reports:params.period',
      'reports:params.from',
      'reports:params.to',
      'reports:params.record',
      'reports:params.choice',
      'reports:params.user',
      'reports:params.text',
      'reports:params.number',
      'reports:sheet.pivot',
      'reports:sheet.chart',
      'reports:sheet.list',
      'reports:field.ownerId',
      'reports:field.createdBy',
      'reports:field.updatedAt',
      'reports:field.updatedBy',
      'reports:field.id',
      'reports:field.version',
      'reports:calculatedInvalid',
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
    expect(serverText('reports:calculatedInvalid')).toContain('{count}');
  });
});
