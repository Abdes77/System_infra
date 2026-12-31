// The screen entry `@erp/print/report/screen` (QU10.8): following its relative imports reaches no
// formula parser or checker, no writer and no zip library; it exports each report type's needs,
// model and printed node; the models are the ones the definitions print.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { DocNode } from '../../src/model.ts';
import * as screen from '../../src/report/screen-entry.ts';
import { fakeCtx } from '../blocks/fake-ctx.ts';
import { D, DEAL, paperCatalog, REPORT_TYPES, SCOPE } from './fixtures.ts';
import { importGraph } from './import-graph.ts';

const here = dirname(fileURLToPath(import.meta.url));

describe('@erp/print/report/screen', () => {
  const { files, packages } = importGraph('report/screen-entry.ts');

  it('reaches neither the formula parser or checker nor a writer or the zip library', () => {
    expect(files).toContain('report/calc-eval.ts');
    expect(files).toContain('report/table-model.ts');
    expect(files).not.toContain('report/calc.ts');
    expect(files).not.toContain('report/table.ts');
    for (const f of files) {
      expect(f, f).not.toMatch(/^html\//);
      expect(f, f).not.toMatch(/(^|\/)(xlsx|email)\.ts$/);
    }
    expect(packages).toContain('@erp/formula/eval');
    for (const p of packages) {
      expect(p).not.toMatch(/^@erp\/formula(\/(parse|check))?$/);
      expect(p).not.toMatch(/^@erp\/print/);
      expect(p).not.toBe('fflate');
    }
  });

  it('is the export "./report/screen" of the package', () => {
    const pkg = JSON.parse(readFileSync(resolve(here, '../../package.json'), 'utf8')) as {
      exports: Record<string, string>;
    };
    expect(pkg.exports['./report/screen']).toBe('./src/report/screen-entry.ts');
  });

  it('exports the needs, the model and the printed node of each report type', () => {
    for (const name of [
      'tableNeeds',
      'tableModel',
      'printTable',
      'tableCalcMeasures',
      'pivotNeeds',
      'pivotModel',
      'printPivot',
      'chartNeeds',
      'chartModel',
      'printChart',
      'compareNeeds',
      'compareModel',
      'printCompare',
      'listNeed',
      'listModel',
      'printList',
      'paramsNeeds',
      'itemValue',
      'printParams',
      'periodText',
      'keyText',
      'valueText',
      'nameText',
    ] as const) {
      expect(typeof new Map(Object.entries(screen)).get(name), name).toBe('function');
    }
    expect(screen.reportExport.type).toBe('report.export');
  });

  it('names one heading column of a cross table', () => {
    const settings = {
      typeId: DEAL,
      rows: { field: D.company },
      columns: { field: D.stage },
      measure: { fn: 'count' as const },
      maxColumns: 12,
      rowTotals: false,
      columnTotals: false,
    };
    const ctx = fakeCtx({ scope: SCOPE, recordTypes: REPORT_TYPES, catalog: paperCatalog() });
    const doc = screen.printPivot(settings, ctx) as DocNode & { kind: 'stack' };
    expect(doc.children.find((n) => n.kind === 'table')).toMatchObject({ headerColumns: 1 });
  });
});
