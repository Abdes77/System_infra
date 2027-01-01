// Pure helpers of the calendar block: which sources the user can see, the range filter of a
// source and what the block declares it reads (`BlockDefinition.data`). No React here; the shell
// imports this file through the definition, so it stays small and does not import `model.ts`.

import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import type { Expr, ExprNode, Scope } from '@erp/records/expr';
import type { DataNeed, RecordsQuery } from '../../contract.ts';
import { namesThings } from '../../fields/format.ts';
import { andExpr, bindScope } from '../list/query.ts';
import { utcMonthBounds } from './month.ts';
import type { CalendarSettings, CalendarSource } from './settings.ts';

/** Rows per page of a source; the component loads at most `CALENDAR_MAX_PAGES` pages. */
export const CALENDAR_PAGE_SIZE = 200;
export const CALENDAR_MAX_PAGES = 5;

export type DateKind = 'date' | 'dateTime';

/** A source the user can show: its records may be read, its type and start field are visible. */
export interface VisibleSource {
  /** The index of the source in the settings. */
  index: number;
  source: CalendarSource;
  type: ResolvedRecordType;
  kind: DateKind;
  /** A visible end field of the start's type; absent otherwise (the entry has no end). */
  end?: ResolvedField;
  /** The title field when visible, else the type's label field when visible. */
  title?: ResolvedField;
  /** A visible single-choice colour field. */
  color?: ResolvedField;
}

const isDateKind = (type: string): type is DateKind => type === 'date' || type === 'dateTime';

/**
 * The sources whose type and start field are among the record types the user sees. A type he may
 * not read is among them when another action is allowed (create, for example): its source is left
 * out, because its records would only be refused.
 */
export function visibleSources(
  settings: CalendarSettings,
  recordTypes: readonly ResolvedRecordType[],
): VisibleSource[] {
  const out: VisibleSource[] = [];
  settings.sources.forEach((source, index) => {
    const type = recordTypes.find((t) => t.id === source.typeId);
    const start = type?.fields.find((f) => f.id === source.startFieldId);
    if (!type?.access.read.allow || !start || !isDateKind(start.type)) return;
    const fieldOf = (id: string | undefined) =>
      id === undefined ? undefined : type.fields.find((f) => f.id === id);
    const end = fieldOf(source.endFieldId);
    const color = fieldOf(source.colorFieldId);
    // A field that holds an id (a person, a record) names no entry: the type's label does.
    const title = [source.titleFieldId, type.labelFieldId]
      .map(fieldOf)
      .find((f) => f !== undefined && namesThings(f.type));
    out.push({
      index,
      source,
      type,
      kind: start.type,
      ...(end && end.type === start.type ? { end } : {}),
      ...(title ? { title } : {}),
      ...(color && color.type === 'choice' ? { color } : {}),
    });
  });
  return out;
}

const compare = (op: 'lt' | 'gte', field: string, value: string): ExprNode => ({
  op,
  left: { field },
  right: { value },
});

/**
 * The records of a source in a range (`bounds` typed for the start field: days for `date`,
 * instants for `dateTime`): `start < end and start >= from`, and with an end field
 * `start < end and (start >= from or end >= from)`, so an entry that began before the range but
 * reaches into it is shown.
 */
export function rangeFilter(source: VisibleSource, bounds: { start: string; end: string }): Expr {
  const startField = source.source.startFieldId;
  const before = compare('lt', startField, bounds.end);
  const from = compare('gte', startField, bounds.start);
  if (!source.end) return { v: 1, root: { op: 'and', args: [before, from] } };
  const reaches = compare('gte', source.end.id, bounds.start);
  return { v: 1, root: { op: 'and', args: [before, { op: 'or', args: [from, reaches] }] } };
}

/**
 * The `useRecords` query of a source over a range, `bounds` typed for its start field
 * (`rangeBounds` of `model.ts` in the component).
 */
export function sourceQuery(
  source: VisibleSource,
  bounds: { start: string; end: string },
  scope: Scope,
): RecordsQuery {
  const filter = andExpr(bindScope(source.source.filter, scope), rangeFilter(source, bounds));
  return {
    typeId: source.type.id,
    ...(filter ? { filter } : {}),
    sort: [{ field: source.source.startFieldId, dir: 'asc' }],
    limit: CALENDAR_PAGE_SIZE,
  };
}

/**
 * What the calendar reads before the user acts: per visible source, the month of `scope.today`
 * (date-time bounds in UTC: there is no browser zone here). Without the record types the field
 * types are unknown and a range value could not be typed, so nothing is declared.
 */
export function calendarNeeds(
  settings: CalendarSettings,
  scope: Scope,
  recordTypes?: readonly ResolvedRecordType[],
): DataNeed[] {
  if (!recordTypes) return [];
  const today = scope.today ?? scope.now.slice(0, 10);
  return visibleSources(settings, recordTypes).map((source) => ({
    source: 'records',
    kind: 'list',
    ...sourceQuery(source, utcMonthBounds(today, source.kind), scope),
  }));
}
