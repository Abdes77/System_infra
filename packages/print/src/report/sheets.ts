// The sheets of a report page (design part 10, 2.25 and 4.3): the page is walked in order with
// the walk's own rules (visibility, feature, migration, slots; `@erp/print/walk`), and each
// report definition's `sheet` gives a sheet of its own, a row of "Figures" or rows of
// "Parameters". The workbook holds "Parameters" first, then the sheets in page order with
// "Figures" where its first row came from; at most `PRINT_LIMITS.xlsxSheets` sheets. When the
// records were read on the reporting copy, "Data as of" is the last row of "Parameters". The
// calculated columns with issues of the visible `report.table` nodes are counted
// (`calculatedInvalid`; `calculatedIssues` gives the same count for a PDF).
import type { BlockNode } from '@erp/config';
import { PRINT_LIMITS, type XlsxCell, type XlsxSheet } from '../model.ts';
import {
  featureOn,
  migrated,
  offeredNodes,
  type PrintCtx,
  type PrintWalk,
  shows,
  slotNodes,
} from '../walk.ts';
import type { ReportDef, ReportSheet } from './common.ts';
import type { TableSettings } from './settings/table.ts';
import { reportTable, tableCalculatedInvalid } from './table.ts';

/** What the page walk gives each report definition it reaches: its settings, migrated. */
type Visitor = {
  /** A definition the walk reaches with its migrated settings. */
  def(def: ReportDef<unknown>, settings: unknown): void;
  /** A node the walk cannot use: no definition and nothing inside, or unmigratable settings. */
  leftOut(): void;
};

/**
 * Walks the page in order with the walk's own rules: hidden nodes and nodes of a feature the
 * tenant lacks (a tab's too) are skipped silently, as in `buildTree`; slots and the nodes inside a container
 * without a definition are walked.
 */
function walkReport(root: BlockNode, walk: PrintWalk, visitor: Visitor): void {
  const visit = (node: BlockNode): void => {
    if (!shows(node.visibleWhen, walk.scope)) return;
    const def = walk.registry.get(node.type) as ReportDef<unknown> | undefined;
    if (!def) {
      const inside = offeredNodes(node, walk.features);
      // A leaf of another kind (a screen block) is content the workbook lacks; the page's
      // root is the frame, not content.
      if (inside.length === 0 && node !== root) visitor.leftOut();
      for (const child of inside) visit(child);
      return;
    }
    if (!featureOn(def, walk)) return;
    const m = migrated(def, node);
    if (!m) {
      visitor.leftOut();
      return;
    }
    visitor.def(def, m.settings);
    for (const child of Object.values(slotNodes(def, node)).flat()) visit(child);
  };
  visit(root);
}

/** The calculated columns with issues of one definition's settings; 0 for other types. */
function invalidOf(def: ReportDef<unknown>, settings: unknown, ctx: PrintCtx): number {
  if (def.type !== reportTable.type) return 0;
  return tableCalculatedInvalid(settings as TableSettings, ctx.recordTypes);
}

/**
 * The calculated columns with issues of the visible `report.table` nodes of the page, walked
 * with the walk's rules: the count `buildReportSheets` gives as `calculatedInvalid`, for a PDF.
 */
export function calculatedIssues(root: BlockNode, walk: PrintWalk, ctx: PrintCtx): number {
  let count = 0;
  walkReport(root, walk, {
    def: (def, settings) => {
      count += invalidOf(def, settings, ctx);
    },
    leftOut: () => {},
  });
  return count;
}

/** Column titles for rows of a shared sheet, as many as its widest row has cells. */
function sharedColumns(
  titles: readonly string[],
  rows: readonly XlsxCell[][],
): XlsxSheet['columns'] {
  const width = rows.reduce((w, r) => Math.max(w, r.length), titles.length);
  return Array.from({ length: width }, (_, i) => ({ title: titles[i] ?? '' }));
}

/** "Data as of" and the instant as every `dateTime`, in the language and time zone of `ctx`. */
export function dataAsOfLine(ctx: PrintCtx, at: Date): { label: string; value: string } {
  return {
    label: ctx.t('reports:dataAsOf'),
    value: ctx.format({ type: 'dateTime' }, at.toISOString()),
  };
}

/**
 * The sheets of the page. `leftOut` counts what the workbook does not hold: a node with no
 * definition and nothing inside it, a definition without `sheet` and without slots (not a report
 * block), settings that cannot be migrated, a `sheet` that throws, and sheets past the limit.
 * Hidden nodes and nodes of a feature the tenant lacks are left out silently, as in `buildTree`.
 * `calculatedInvalid` counts the calculated columns with issues of the visible `report.table`
 * nodes (their cells are empty).
 *
 * With `dataAsOf` (how old the records of the reporting copy are) its line is the last row of
 * "Parameters", a sheet made for it when the page has no parameters. It takes no other sheet's
 * place: when the page's own sheets fill the workbook, the line is the last row of the first.
 */
export function buildReportSheets(
  root: BlockNode,
  walk: PrintWalk,
  ctx: PrintCtx,
  dataAsOf: Date | null = null,
): { sheets: XlsxSheet[]; leftOut: number; calculatedInvalid: number } {
  let leftOut = 0;
  let calculatedInvalid = 0;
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

  walkReport(root, walk, {
    def: (def, settings) => {
      if (typeof def.sheet === 'function') {
        try {
          take(def.sheet(settings, ctx));
        } catch {
          leftOut += 1;
        }
      } else if (def.slots === undefined) {
        leftOut += 1;
      }
      calculatedInvalid += invalidOf(def, settings, ctx);
    },
    leftOut: () => {
      leftOut += 1;
    },
  });

  const max = PRINT_LIMITS.xlsxSheets;
  const line = dataAsOf === null ? null : dataAsOfLine(ctx, dataAsOf);
  const asOfRow: XlsxCell[] | null = line && [line.label, line.value];
  const ownSheet = asOfRow !== null && (hasParams || order.length < max);
  if (ownSheet) params.push(asOfRow);

  const sheets: XlsxSheet[] = [];
  if (hasParams || ownSheet) {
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
  const [first] = sheets;
  if (asOfRow && !ownSheet && first) sheets[0] = { ...first, rows: [...first.rows, asOfRow] };
  if (sheets.length > max) leftOut += sheets.length - max;
  return { sheets: sheets.slice(0, max), leftOut, calculatedInvalid };
}
