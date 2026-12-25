// `report.list` (design part 10, 4.3): the rows of one record type as a `table` and as a sheet.
// One list need whose `fields` are the columns and whose filter holds the range. The settings'
// `limit` is the screen's page size; an export reads at most 1,000 rows for a PDF and 10,000 for
// a spreadsheet, by the format in `scope.page` (`REPORT_FORMAT_KEY`), and says "first n rows"
// when the list reached that number.

import type { RecordRow } from '@erp/records/model';
import type { DocNode, XlsxCell, XlsxSheet } from '../model.ts';
import { PRINT_LIMITS } from '../model.ts';
import {
  definePrint,
  type PrintCtx,
  type PrintListNeed,
  type PrintNeedsEnv,
  type Scope,
} from '../walk.ts';
import {
  fieldHeading,
  moneyCell,
  type ReportDef,
  type ReportField,
  reportField,
  reportFormat,
  valueText,
} from './common.ts';
import { blockFilter } from './range.ts';
import { type ListSettings, listSettingsDef } from './settings/list.ts';
import { ctxEnv, frame, titleOf } from './shared.ts';

type ListDef = ReportDef<ListSettings>;

/** Most rows an export reads: a PDF 1,000, a spreadsheet 10,000 (spec default). */
export const REPORT_LIST_PDF_ROWS = 1000;
export const REPORT_LIST_XLSX_ROWS = 10000;

export const listCap = (scope: Scope): number =>
  reportFormat(scope) === 'xlsx' ? REPORT_LIST_XLSX_ROWS : REPORT_LIST_PDF_ROWS;

/** The list need of the settings; `null` when the range's field is unknown to the person. */
export function listNeed(
  settings: ListSettings,
  scope: Scope,
  env: PrintNeedsEnv | undefined,
): PrintListNeed | null {
  const own = blockFilter(settings, scope, env);
  if (!own) return null;
  return {
    source: 'records',
    kind: 'list',
    typeId: settings.typeId,
    ...(own.filter ? { filter: own.filter } : {}),
    ...(settings.sort ? { sort: settings.sort.map((s) => ({ field: s.field, dir: s.dir })) } : {}),
    max: listCap(scope),
    fields: [...new Set(settings.columns)],
  };
}

export interface ListModel {
  title: string;
  columns: (ReportField | undefined)[];
  rows: RecordRow[];
  /** The list reached the cap: more rows may exist. */
  capped: boolean;
  cap: number;
}

export function listModel(settings: ListSettings, ctx: PrintCtx): ListModel {
  const need = listNeed(settings, ctx.scope, ctxEnv(ctx));
  const cap = listCap(ctx.scope);
  const rows = (need ? ctx.list(need) : null) ?? [];
  return {
    title: titleOf(settings.title, ctx),
    columns: settings.columns.map((id) => reportField(ctx.recordTypes, settings.typeId, id)),
    rows: rows.slice(0, cap),
    capped: rows.length >= cap,
    cap,
  };
}

/** The value of a field in a row: a system field is a member of the row, a custom one a value. */
function cellValue(row: RecordRow, field: ReportField): unknown {
  if (field.system) {
    return (row as unknown as Record<string, unknown>)[field.id];
  }
  return Object.hasOwn(row.values, field.id) ? row.values[field.id] : null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const isMoney = (v: unknown): v is { amount: number; currency: string } =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as { amount?: unknown }).amount === 'number' &&
  typeof (v as { currency?: unknown }).currency === 'string';

export function printList(settings: ListSettings, ctx: PrintCtx): DocNode {
  const model = listModel(settings, ctx);
  const rows = model.rows.slice(0, PRINT_LIMITS.tableRows);
  const content: DocNode[] = [
    {
      kind: 'table',
      columns: model.columns.map((f) => fieldHeading(ctx, f)),
      rows: rows.map((r) =>
        model.columns.map((f) => (f ? valueText(ctx, f, cellValue(r, f)) : '')),
      ),
      align: model.columns.map((f) =>
        f?.type === 'number' || f?.type === 'money' ? 'end' : 'start',
      ),
    },
  ];
  if (model.capped) {
    content.push({
      kind: 'text',
      text: ctx.t('reports:firstRows', { count: model.cap }),
      style: 'muted',
    });
  }
  return frame(ctx, model.title, content, undefined);
}

function listSheet(settings: ListSettings, ctx: PrintCtx): XlsxSheet {
  const model = listModel(settings, ctx);
  const rows: XlsxCell[][] = model.rows.map((r) =>
    model.columns.map((f): XlsxCell => {
      if (!f) return null;
      const value = cellValue(r, f);
      if (f.type === 'money' && isMoney(value)) return moneyCell(value);
      if (value === null || value === undefined) return null;
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (f.type === 'date' && typeof value === 'string' && DATE.test(value))
        return { date: value };
      return valueText(ctx, f, value);
    }),
  );
  if (model.capped) {
    rows.push([
      ctx.t('reports:firstRows', { count: model.cap }),
      ...model.columns.slice(1).map(() => null),
    ]);
  }
  return {
    name: model.title !== '' ? model.title : ctx.t('reports:sheet.list'),
    columns: model.columns.map((f) => ({ title: fieldHeading(ctx, f) })),
    rows,
  };
}

export const reportList = definePrint<ListSettings, ListDef>({
  ...listSettingsDef,
  feature: 'reports.pages',
  needs: (settings, scope, env) => {
    const need = listNeed(settings, scope, env);
    return need ? [need] : [];
  },
  print: (settings, ctx) => printList(settings, ctx),
  sheet: (settings, ctx) => ({ kind: 'sheet', sheet: listSheet(settings, ctx) }),
});
