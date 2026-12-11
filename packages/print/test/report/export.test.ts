// `report.export` (design part 10, 4.3, feature `reports.export`): its settings (one or two
// formats, optional paper and orientation), the paper the export reads from them, and that it
// prints nothing, needs nothing and has no sheet.
import { describe, expect, it } from 'vitest';
import { exportPaper, reportExport } from '../../src/report/export.ts';
import { buildReportSheets, registerReportBlocks } from '../../src/report/index.ts';
import { buildTree, collectNeeds, createPrintRegistry } from '../../src/walk.ts';
import { node, reportCtx, reportWalk, SCOPE } from './fixtures.ts';

const ok = (s: unknown) => reportExport.settings.safeParse(s).success;

describe('report.export settings', () => {
  it('accepts one or two formats, the paper and the orientation', () => {
    expect(ok({ formats: ['pdf'] })).toBe(true);
    expect(ok({ formats: ['xlsx'] })).toBe(true);
    expect(ok({ formats: ['pdf', 'xlsx'], paper: 'Letter', orientation: 'landscape' })).toBe(true);
    expect(ok({ formats: ['xlsx', 'pdf'], paper: 'A4', orientation: 'portrait' })).toBe(true);
  });

  it('refuses what design 4.3 does not allow', () => {
    expect(ok({})).toBe(false);
    expect(ok({ formats: [] })).toBe(false);
    expect(ok({ formats: ['pdf', 'xlsx', 'pdf'] })).toBe(false);
    expect(ok({ formats: ['pdf', 'pdf'] })).toBe(false);
    expect(ok({ formats: ['csv'] })).toBe(false);
    expect(ok({ formats: ['pdf'], paper: 'A5' })).toBe(false);
    expect(ok({ formats: ['pdf'], paper: 'a4' })).toBe(false);
    expect(ok({ formats: ['pdf'], orientation: 'sideways' })).toBe(false);
  });

  it('is version 1 of reports.export, migrated by parsing', () => {
    expect(reportExport.type).toBe('report.export');
    expect(reportExport.version).toBe(1);
    expect(reportExport.feature).toBe('reports.export');
    expect(reportExport.migrate({ formats: ['pdf'] }, 1)).toEqual({ formats: ['pdf'] });
  });
});

describe('report.export paper', () => {
  it('reads the paper and the orientation from its settings, A4 portrait by default', () => {
    expect(exportPaper(reportExport.settings.parse({ formats: ['pdf'] }))).toEqual({
      size: 'A4',
      orientation: 'portrait',
    });
    expect(
      exportPaper(
        reportExport.settings.parse({
          formats: ['pdf'],
          paper: 'Letter',
          orientation: 'landscape',
        }),
      ),
    ).toEqual({ size: 'Letter', orientation: 'landscape' });
    expect(
      exportPaper(reportExport.settings.parse({ formats: ['pdf'], orientation: 'landscape' })),
    ).toEqual({ size: 'A4', orientation: 'landscape' });
  });
});

describe('report.export print', () => {
  const settings = reportExport.settings.parse({ formats: ['pdf', 'xlsx'] });

  it('prints nothing, needs nothing and gives no sheet', () => {
    const ctx = reportCtx();
    expect(reportExport.print(settings, ctx, {})).toBeNull();
    expect(reportExport.needs).toBeUndefined();
    expect(reportExport.sheet?.(settings, ctx)).toBeNull();
    expect(ctx.calls.totals).toEqual([]);
  });

  it('is in the walk only with the feature reports.export', () => {
    const block = node('report.export', { formats: ['pdf'] });
    const on = reportWalk(SCOPE, { features: ['reports.export'] });
    expect(collectNeeds(block, on)).toEqual([]);
    const off = reportWalk(SCOPE, { features: ['reports.pages'] });
    expect(buildTree(block, off, reportCtx())).toEqual({
      tree: { kind: 'stack', children: [] },
      notices: [],
    });
    // The walk calls a null print "empty"; the export ignores that notice for this type.
    const withFeature = buildTree(block, on, reportCtx());
    expect(withFeature.tree).toEqual({ kind: 'stack', children: [] });
    expect(withFeature.notices).toEqual([
      { nodeId: block.id, type: 'report.export', reason: 'empty' },
    ]);
  });

  it('adds nothing to the workbook and does not count as left out', () => {
    const registry = createPrintRegistry();
    registerReportBlocks(registry);
    const walk = reportWalk(SCOPE, { features: ['reports.pages', 'reports.export'] });
    const page = node(
      'layout.stack',
      {},
      { children: [node('report.export', { formats: ['xlsx'] })] },
    );
    expect(buildReportSheets(page, walk, reportCtx())).toEqual({
      sheets: [],
      leftOut: 0,
      calculatedInvalid: 0,
    });
  });
});
