// The sheets of a report page (design part 10, 2.25 and 4.3): the page is walked in order with
// the walk's own rules (visibility, feature, migration, slots; `@erp/print/walk`), and each
// report definition's `sheet` gives a sheet of its own, a row of "Figures" or rows of
// "Parameters". The workbook holds "Parameters" first, then the sheets in page order with
// "Figures" where its first row came from; at most `PRINT_LIMITS.xlsxSheets` sheets.
import type { BlockNode } from '@erp/config';
import { PRINT_LIMITS, type XlsxCell, type XlsxSheet } from '../model.ts';
import {
  featureOn,
  migrated,
  type PrintCtx,
  type PrintWalk,
  shows,
  slotNodes,
  throughNodes,
} from '../walk.ts';
import type { ReportDef, ReportSheet } from './common.ts';

/** Column titles for rows of a shared sheet, as many as its widest row has cells. */
function sharedColumns(
  titles: readonly string[],
  rows: readonly XlsxCell[][],
): XlsxSheet['columns'] {
  const width = rows.reduce((w, r) => Math.max(w, r.length), titles.length);
  return Array.from({ length: width }, (_, i) => ({ title: titles[i] ?? '' }));
}

/**
 * The sheets of the page. `leftOut` counts what the workbook does not hold: a node with no
 * definition and nothing inside it, a definition without `sheet` and without slots (not a report
 * block), settings that cannot be migrated, a `sheet` that throws, and sheets past the limit.
 * Hidden nodes and nodes of a feature the tenant lacks are left out silently, as in `buildTree`.
 */
export function buildReportSheets(
  root: BlockNode,
  walk: PrintWalk,
  ctx: PrintCtx,
): { sheets: XlsxSheet[]; leftOut: number } {
  let leftOut = 0;
  let hasParams = false;
  const params: XlsxCell[][] = [];
  const figures: XlsxCell[][] = [];
  /** Sheets in page order; `'figures'` marks where the shared sheet "Figures" goes. */
  const order: (XlsxSheet | 'figures')[] = [];

  const take = (result: ReportSheet | null): void => {
    if (result === null || result === undefined) return;
    if (result.kind === 'sheet') order.push(result.sheet);
    else if (result.kind === 'params') {
      hasParams = true;
      params.push(...result.rows);
    } else {
      if (!order.includes('figures')) order.push('figures');
      figures.push(...result.rows);
    }
  };

  const visit = (node: BlockNode): void => {
    if (!shows(node.visibleWhen, walk.scope)) return;
    const def = walk.registry.get(node.type) as ReportDef<unknown> | undefined;
    if (!def) {
      const inside = throughNodes(node);
      // A leaf of another kind (a screen block) is content the workbook lacks; the page's
      // root is the frame, not content.
      if (inside.length === 0 && node !== root) leftOut += 1;
      for (const child of inside) visit(child);
      return;
    }
    if (!featureOn(def, walk)) return;
    const m = migrated(def, node);
    if (!m) {
      leftOut += 1;
      return;
    }
    if (typeof def.sheet === 'function') {
      try {
        take(def.sheet(m.settings, ctx));
      } catch {
        leftOut += 1;
      }
    } else if (def.slots === undefined) {
      leftOut += 1;
    }
    for (const child of Object.values(slotNodes(def, node)).flat()) visit(child);
  };
  visit(root);

  const sheets: XlsxSheet[] = [];
  if (hasParams) {
    sheets.push({
      name: ctx.t('reports:sheet.parameters'),
      columns: sharedColumns(
        [ctx.t('reports:sheet.parameter'), ctx.t('reports:sheet.value')],
        params,
      ),
      rows: params,
    });
  }
  for (const entry of order) {
    if (entry !== 'figures') {
      sheets.push(entry);
      continue;
    }
    sheets.push({
      name: ctx.t('reports:sheet.figures'),
      columns: sharedColumns(
        [
          ctx.t('reports:sheet.figure'),
          ctx.t('reports:sheet.value'),
          ctx.t('reports:sheet.earlier'),
          ctx.t('reports:sheet.change'),
          ctx.t('reports:sheet.changePercent'),
        ],
        figures,
      ),
      rows: figures,
    });
  }
  const max = PRINT_LIMITS.xlsxSheets;
  if (sheets.length > max) leftOut += sheets.length - max;
  return { sheets: sheets.slice(0, max), leftOut };
}
