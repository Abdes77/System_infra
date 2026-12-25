// Pure helpers of the board block: the columns, the cards in them, what the block asks the record
// store for, and where a keyboard drag goes. No React here.
import type { ResolvedField, ResolvedRecordType, ResolvedView } from '@erp/config';
import type { RecordRow } from '@erp/records/model';
import type { DataNeed, Scope, TotalsQuery } from '../../contract.ts';
import { type ComputedModes, queryable } from '../../fields/computed.ts';
import { shownAmounts } from '../../fields/convertedTotal.ts';
import { formatMoney } from '../../fields/format.ts';
import type { MeasureMoney, TotalsConversion } from '../../hooks.ts';
import { viewedSettings } from '../figure/query.ts';
import { bindScope } from '../list/query.ts';
import { boardWithView } from '../view.ts';
import type { BoardSettings } from './settings.ts';

/** The id of the column of an option (`useDroppable`), and of the column of cards without one. */
export const columnDropId = (optionId: string): string => `column:${optionId}`;
export const NO_VALUE = '';

/** The single-choice field the columns come from, or `undefined` when it is missing or not one. */
export function columnField(
  type: ResolvedRecordType,
  settings: BoardSettings,
): ResolvedField | undefined {
  const f = type.fields.find((x) => x.id === settings.columnFieldId);
  return f && f.type === 'choice' ? f : undefined;
}

/** The fields shown on a card, in the order of the settings, without the ones the user cannot see. */
export function cardFields(type: ResolvedRecordType, settings: BoardSettings): ResolvedField[] {
  return settings.cardFieldIds.flatMap((id) => {
    const f = type.fields.find((x) => x.id === id);
    return f ? [f] : [];
  });
}

/**
 * The money field summed per column, or `undefined` when none is set, it is not a money field or,
 * with `modes`, the record store cannot total by it.
 */
export function sumField(
  type: ResolvedRecordType,
  settings: BoardSettings,
  modes?: ComputedModes,
): ResolvedField | undefined {
  if (!settings.sumFieldId) return undefined;
  const f = type.fields.find((x) => x.id === settings.sumFieldId);
  if (f?.type !== 'money') return undefined;
  return !modes || queryable(f, modes) ? f : undefined;
}

/** A column's sum as text, one amount per currency; a converted one first (`shownAmounts`). */
export function formatSum(
  money: readonly MeasureMoney[],
  lang: string,
  conversion?: TotalsConversion,
): string {
  const amounts = shownAmounts(money, conversion);
  return amounts.length === 0 ? '—' : amounts.map((m) => formatMoney(m, lang)).join(', ');
}

export interface BoardColumn {
  /** The option id; `NO_VALUE` for the column of cards whose value is not one of the options. */
  id: string;
  rows: RecordRow[];
}

/** The value of the column field of a row: an option id, or `NO_VALUE`. */
export function columnOf(row: RecordRow, field: ResolvedField): string {
  const v = row.values[field.id];
  return typeof v === 'string' && field.options?.some((o) => o.id === v) ? v : NO_VALUE;
}

/**
 * One column per option, in the order of the options, each with its rows in the order given. Rows
 * without a known value go to a last column that exists only when it has rows.
 */
export function boardColumns(field: ResolvedField, rows: readonly RecordRow[]): BoardColumn[] {
  const columns: BoardColumn[] = (field.options ?? []).map((o) => ({ id: o.id, rows: [] }));
  const byId = new Map(columns.map((c) => [c.id, c]));
  const rest: BoardColumn = { id: NO_VALUE, rows: [] };
  for (const row of rows) (byId.get(columnOf(row, field)) ?? rest).rows.push(row);
  return rest.rows.length > 0 ? [...columns, rest] : columns;
}

/** The totals of the money field per column; `undefined` when the board sums nothing. */
export function totalsOf(
  type: ResolvedRecordType,
  settings: BoardSettings,
  scope: Scope,
  modes?: ComputedModes,
): TotalsQuery | undefined {
  const money = sumField(type, settings, modes);
  if (!money) return undefined;
  const filter = bindScope(settings.filter, scope);
  return {
    typeId: type.id,
    ...(filter ? { filter } : {}),
    groupBy: { field: settings.columnFieldId },
    measures: [{ fn: 'sum', field: money.id }],
  };
}

/**
 * What the board reads before the user acts (`BlockDefinition.data`). A board that names a view
 * reads nothing without it. The prefetch leaves unknown fields out of the sort, as the board does.
 */
export function boardNeeds(
  own: BoardSettings,
  scope: Scope,
  _recordTypes?: unknown,
  views?: readonly ResolvedView[],
): DataNeed[] {
  const settings = viewedSettings(own, views, boardWithView);
  if (!settings) return [];
  const sort = 'sort' in settings ? settings.sort : undefined;
  const filter = bindScope(settings.filter, scope);
  const needs: DataNeed[] = [
    {
      source: 'records',
      kind: 'list',
      typeId: settings.typeId,
      ...(filter ? { filter } : {}),
      ...(sort ? { sort } : {}),
      limit: settings.pageSize,
    },
  ];
  // A converted total is not read before the money context has answered.
  if (settings.sumFieldId && !settings.convertMoney) {
    needs.push({
      source: 'records',
      kind: 'totals',
      typeId: settings.typeId,
      ...(filter ? { filter } : {}),
      groupBy: { field: settings.columnFieldId },
      measures: [{ fn: 'sum', field: settings.sumFieldId }],
    });
  }
  return needs;
}

/** The column a drop landed on: its option id, or `undefined` when it is not one of the columns. */
export function dropTarget(overId: unknown, field: ResolvedField): string | undefined {
  if (typeof overId !== 'string' || !overId.startsWith('column:')) return undefined;
  const id = overId.slice('column:'.length);
  return field.options?.some((o) => o.id === id) ? id : undefined;
}

/** The index of the centre nearest to `x`; -1 when there are none. */
export function nearestCentre(centres: readonly number[], x: number): number {
  let best = -1;
  for (let i = 0; i < centres.length; i++) {
    const c = centres[i] as number;
    if (best < 0 || Math.abs(c - x) < Math.abs((centres[best] as number) - x)) best = i;
  }
  return best;
}

/**
 * Where a keyboard drag goes on an arrow key: the horizontal centre of the next column on that
 * side of `x` (`dir` 1 is towards larger x), or `undefined` when there is none. The keys are the
 * physical arrows, so they follow the layout in either text direction.
 */
export function nextCentre(centres: readonly number[], x: number, dir: 1 | -1): number | undefined {
  const at = nearestCentre(centres, x);
  if (at < 0) return undefined;
  const sorted = [...centres].sort((a, b) => a - b);
  const i = sorted.indexOf(centres[at] as number);
  return sorted[i + dir];
}
