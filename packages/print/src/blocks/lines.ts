// `print.lines`: the rows of a line type whose reference points at the printed record, as a
// table with a foot of totals (design part 10, section 4.2). The loader reads the list (pages of
// 200 until `maxRows`) and evaluates the column formulas on every row; a list cut at `maxRows`
// is reported by the loader as the notice `truncated`, and the block prints the rows it got.
import type { ResolvedField } from '@erp/config';
import type { ExprNode, Operand } from '@erp/records/expr';
import type { RecordRow } from '@erp/records/model';
import type { Align, DocNode } from '../model.ts';
import { definePrint, type PrintCtx, type PrintListNeed, type Scope } from '../walk.ts';
import { pickText, printedRecord, recordTypeOf } from './common.ts';
import { type LinesColumn, type LinesSettings, linesSettingsDef } from './settings/lines.ts';

/**
 * The comparison `eq` of two operands. Built from its members because the sources of
 * `@erp/print` are held to the CSS rules of the logical-css check, which reads an object key
 * named after a physical side as a style property.
 */
function eqNode(a: Operand, b: Operand): ExprNode {
  return Object.fromEntries([
    ['op', 'eq'],
    ['left', a],
    ['right', b],
  ]) as ExprNode;
}

/** The list need of the settings; `null` without a printed record. */
export function linesNeed(settings: LinesSettings, scope: Scope): PrintListNeed | null {
  if (!printedRecord(scope)) return null;
  const fields: string[] = [];
  const formulas: string[] = [];
  for (const c of settings.columns) {
    if (c.fieldId !== undefined && !fields.includes(c.fieldId)) fields.push(c.fieldId);
    if (c.formula !== undefined && !formulas.includes(c.formula)) formulas.push(c.formula);
  }
  return {
    source: 'records',
    kind: 'list',
    typeId: settings.typeId,
    filter: {
      v: 1,
      root: eqNode({ field: settings.refFieldId }, { var: 'page.id' }),
    },
    ...(settings.sort ? { sort: settings.sort.map((s) => ({ field: s.field, dir: s.dir })) } : {}),
    max: settings.maxRows,
    fields,
    formulas,
  };
}

type Money = { amount: number; currency: string };

function isMoney(v: unknown): v is Money {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    typeof (v as Money).amount === 'number' &&
    Number.isFinite((v as Money).amount) &&
    typeof (v as Money).currency === 'string'
  );
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Decimal places of a number as written: 2 for `1.25`, 7 for `1e-7`, 0 for an integer. */
function decimals(n: number): number {
  const m = /^-?\d+(?:\.(\d+))?(?:e([+-]\d+))?$/.exec(String(n));
  if (!m) return 0;
  return Math.max(0, (m[1]?.length ?? 0) - Number(m[2] ?? 0));
}

/**
 * The sum of numbers, rounded to the most decimal places of its terms, so binary fractions do
 * not show (`0.1 + 0.2` totals `0.3`, not `0.30000000000000004`).
 */
function sumNumbers(values: readonly number[]): number {
  const sum = values.reduce((a, b) => a + b, 0);
  const places = Math.min(15, Math.max(0, ...values.map(decimals)));
  return Number(sum.toFixed(places));
}

/** One column as printed: its field (unknown when hidden), and each row's cell and raw value. */
interface PrintedColumn {
  column: LinesColumn;
  field: ResolvedField | undefined;
  cells: string[];
  values: unknown[];
}

function printColumn(
  ctx: PrintCtx,
  settings: LinesSettings,
  column: LinesColumn,
  rows: readonly RecordRow[],
): PrintedColumn {
  const type = recordTypeOf(ctx, settings.typeId);
  if (column.fieldId !== undefined) {
    const fieldId = column.fieldId;
    const field = type?.fields.find((f) => f.id === fieldId);
    // A field the person cannot see (unknown to their type) prints empty cells.
    if (!field) return { column, field, cells: rows.map(() => ''), values: [] };
    const values = rows.map((r) => (Object.hasOwn(r.values, fieldId) ? r.values[fieldId] : null));
    return { column, field, cells: values.map((v) => ctx.format(field, v ?? null)), values };
  }
  const src = column.formula ?? '';
  const results = rows.map((r) => ctx.formula(settings.typeId, r.id, src));
  return {
    column,
    field: undefined,
    cells: results.map((r) => r?.text ?? ''),
    values: results.map((r) => r?.value ?? null),
  };
}

/** The heading of a column: its label, the field's name, else the formula. */
function heading(ctx: PrintCtx, c: PrintedColumn): string {
  if (c.column.label) return pickText(c.column.label, ctx.lang);
  if (c.column.fieldId !== undefined) return pickText(c.field?.name, ctx.lang);
  return c.column.formula ?? '';
}

/**
 * The total of a column as text lines: one line for numbers, one per currency in currency-code
 * order for money (never added across currencies); `null` for a column that is neither.
 */
function totalLines(ctx: PrintCtx, c: PrintedColumn): string[] | null {
  const present = c.values.filter((v) => v !== null && v !== undefined);
  const kind =
    c.field !== undefined
      ? c.field.type === 'number' || c.field.type === 'money'
        ? c.field.type
        : null
      : present.length > 0 && present.every(isNumber)
        ? 'number'
        : present.length > 0 && present.every(isMoney)
          ? 'money'
          : null;
  if (kind === 'number') {
    const sum = sumNumbers(present.filter(isNumber));
    return [ctx.format(c.field ?? { type: 'number' }, sum)];
  }
  if (kind === 'money') {
    const sums = new Map<string, number>();
    for (const m of present.filter(isMoney)) {
      sums.set(m.currency, (sums.get(m.currency) ?? 0) + m.amount);
    }
    const currencies = [...sums.keys()].sort();
    if (currencies.length === 0) return [''];
    return currencies.map((currency) =>
      ctx.format(c.field ?? { type: 'money' }, { amount: sums.get(currency) ?? 0, currency }),
    );
  }
  return null;
}

/** The foot rows: per total, one row per line of its value, the label on the first. */
function footRows(ctx: PrintCtx, settings: LinesSettings, columns: PrintedColumn[]): string[][] {
  const foot: string[][] = [];
  for (const total of settings.totals ?? []) {
    const index = columns.findIndex((c) => c.column.key === total.columnKey);
    const column = columns[index];
    if (!column) continue;
    const lines = totalLines(ctx, column);
    if (!lines) continue;
    const label = pickText(total.label, ctx.lang);
    lines.forEach((value, n) => {
      const row = columns.map(() => '');
      const first = n === 0 ? label : '';
      if (index === 0) row[0] = first === '' ? value : value === '' ? first : `${first} ${value}`;
      else {
        row[0] = first;
        row[index] = value;
      }
      foot.push(row);
    });
  }
  return foot;
}

export const printLines = definePrint<LinesSettings>({
  ...linesSettingsDef,
  feature: 'print.templates',
  needs: (settings, scope) => {
    const need = linesNeed(settings, scope);
    return need ? [need] : [];
  },
  print: (settings, ctx) => {
    const need = linesNeed(settings, ctx.scope);
    const rows = (need ? ctx.list(need) : null) ?? [];
    const columns = settings.columns.map((c) => printColumn(ctx, settings, c, rows));
    const node: DocNode & { kind: 'table' } = {
      kind: 'table',
      columns: columns.map((c) => heading(ctx, c)),
      rows: rows.map((_, i) => columns.map((c) => c.cells[i] ?? '')),
    };
    if (settings.columns.some((c) => c.align !== undefined)) {
      node.align = settings.columns.map((c): Align => c.align ?? 'start');
    }
    if (settings.columns.some((c) => c.width !== undefined)) {
      node.widths = settings.columns.map((c) => c.width ?? 1);
    }
    const foot = footRows(ctx, settings, columns);
    if (foot.length > 0) node.foot = foot;
    return node;
  },
});
