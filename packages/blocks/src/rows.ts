// One reading hook for records and for the data of a module (design part 60, 4.3): a block names a
// source, and gets the same rows and the same columns whichever of the two it is.
import type { ResolvedRecordType } from '@erp/config';
import { FIELD_TYPES, type FieldTypeKey } from '@erp/records/model';
import { useMemo, useState } from 'react';
import { fieldOf, filterableFields, isSortable, knownSort } from './blocks/list/query.ts';
import type { ViewRecordsQuery } from './contract.ts';
import { type ComputedModes, modesOf } from './fields/modes.ts';
import { type RecordsState, useBlockRuntime, useFormulaPlans, useRecordTypes } from './hooks.ts';
import { knownFilter, knownViewQuery, type RowsQuery } from './known-rows.ts';
import {
  MODULE_ROWS_UNAVAILABLE,
  type ModuleRow,
  type ModuleRowsState,
  type ModuleStatus,
  type ModuleValues,
  useModuleRows,
  type ViewColumnInfo,
  type ViewInfo,
} from './modules.ts';

/** The records of a type, or the rows of a view (`<module>.<name>`). */
export type RowsSource =
  | { readonly typeId: string }
  | { readonly view: string; readonly params?: ModuleValues };

/** A text by language, as a workspace writes it, or a catalog key, as a module names it. */
export type RowsLabel =
  | { readonly text: Readonly<Record<string, string>> }
  | { readonly key: string };

export interface RowsOption {
  readonly value: string;
  readonly label: RowsLabel;
  /** What the option of a view's column means. */
  readonly tone?: 'neutral' | 'good' | 'warn' | 'bad';
}

export interface RowsColumn {
  /** The key in `SourceRow.values`: the field id for records, the column's name for a view. */
  readonly name: string;
  readonly type: FieldTypeKey;
  readonly label: RowsLabel;
  /** The source can sort by it. */
  readonly sort: boolean;
  /** The source can filter by it. */
  readonly filter: boolean;
  /** The values of a `choice` or `multiChoice` column. */
  readonly options?: readonly RowsOption[];
}

/** One row of either source; `version` is always there for a record. */
export type SourceRow = ModuleRow;

export interface RowsState {
  /**
   * `unavailable`: the record type or the view is unknown or not for this person, or the runtime has
   * no modules. Nothing was asked then, and `columns` is empty.
   */
  status: ModuleStatus;
  /** Those this person sees, in the order of the source; known before the rows. */
  columns: readonly RowsColumn[];
  /** The rows of every page loaded so far. */
  rows: SourceRow[];
  /** The columns of a view that this person may not see; never any for records. */
  hidden: readonly string[];
  /** Null also when `unavailable`, which is no failure. */
  error: ModuleRowsState['error'];
  /** True when a further page exists. */
  hasMore: boolean;
  /** Present when the view looked at its first rows only: there are more than it can page to. */
  truncated?: true;
  /** Loads the next page; does nothing when there is none. */
  loadMore(): void;
  refetch(): void;
}

const NONE: readonly never[] = Object.freeze([]);
const UNAVAILABLE: RowsState = Object.freeze({ ...MODULE_ROWS_UNAVAILABLE, columns: NONE });
const NO_SOURCE: RowsState = Object.freeze({ ...UNAVAILABLE, status: 'success' });

// ---------- records ----------

function recordColumns(type: ResolvedRecordType, modes: ComputedModes): RowsColumn[] {
  const filterable = new Set(filterableFields(type, modes).map(({ ref }) => ref));
  return type.fields.map((field) => {
    const known = fieldOf(type, field.id);
    return {
      name: field.id,
      type: field.type,
      label: { text: field.name },
      sort: known !== undefined && isSortable(known, modes),
      // A field type this code does not know is not filtered by.
      filter: filterable.has(field.id) && Object.hasOwn(FIELD_TYPES, field.type),
      ...(field.options && {
        options: field.options.map(({ id, label }) => ({ value: id, label: { text: label } })),
      }),
    };
  });
}

/** Asks nothing: a view of no configuration (`useRecords`). */
const NO_RECORDS: ViewRecordsQuery = { viewId: '' };

function useRecordRows(typeId: string | null, { filter, sort, pageSize }: RowsQuery): RowsState {
  const runtime = useBlockRuntime('useRows');
  const type = useRecordTypes().find(({ id }) => id === typeId);
  const plans = useFormulaPlans(type?.id ?? '');
  const modes = useMemo(() => modesOf(plans), [plans]);
  const columns = useMemo(() => (type ? recordColumns(type, modes) : NONE), [type, modes]);
  const conditions =
    type &&
    knownFilter(
      filter,
      (ref) => knownSort(type, [{ field: ref, dir: 'asc' }], modes)[0] !== undefined,
    );
  const state: RecordsState = runtime.useRecords(
    type
      ? {
          typeId: type.id,
          ...(conditions && { filter: conditions }),
          ...(sort && { sort: knownSort(type, sort, modes) }),
          ...(pageSize !== undefined && { limit: pageSize }),
        }
      : NO_RECORDS,
  );
  return type ? { ...state, columns, hidden: NONE } : UNAVAILABLE;
}

// ---------- a view ----------

const viewOption = ({
  value,
  labelKey,
  tone,
}: NonNullable<ViewColumnInfo['options']>[number]): RowsOption => ({
  value,
  label: { key: labelKey },
  ...(tone && { tone }),
});

const viewColumns = ({ columns }: ViewInfo, hidden: readonly string[]): RowsColumn[] =>
  Object.entries(columns)
    .filter(([name]) => !hidden.includes(name))
    .map(([name, { type, labelKey, sort = false, filter = false, options }]) => ({
      name,
      type,
      label: { key: labelKey },
      sort,
      filter,
      ...(options && { options: options.map(viewOption) }),
    }));

/** What the answers of a view said of its columns, since the block was drawn first. */
interface Learnt {
  view: string | undefined;
  /** The columns the last answer kept from this person. */
  hidden: readonly string[];
  /** Those any answer kept: no question names them again. */
  barred: readonly string[];
  /** The filters and sorts, as text, that were refused for a column. */
  refused: readonly string[];
}
const NOTHING_LEARNT: Learnt = { view: undefined, hidden: NONE, barred: NONE, refused: NONE };

/**
 * Which columns a person may not see only an answer of the view says. A sort or a filter by one of
 * them is refused before that, so the rows are then asked without it, and once they have named the
 * hidden columns, with what is left of it. A column that is shown again is back at once, a sort or a
 * filter by it when the block is drawn anew: `barred` and `refused` only grow, because the cache
 * still holds the refusal and the older answers, and following each of them would never end.
 */
function useViewRows(source: Extract<RowsSource, { view: string }> | null, query: RowsQuery) {
  const { modules } = useBlockRuntime('useRows');
  const view = source?.view;
  const found = view === undefined ? null : (modules?.view(view) ?? null);
  const info = found?.kind === 'rows' ? found : null;
  const [kept, learn] = useState(NOTHING_LEARNT);
  const learnt = kept.view === view ? kept : { ...NOTHING_LEARNT, view };
  const { hidden, barred, refused } = learnt;

  const { filter, sort, pageSize } = info ? knownViewQuery(info.columns, query, barred) : {};
  const parts = { filter: JSON.stringify(filter), sort: JSON.stringify(sort) };
  const asked = (part: 'filter' | 'sort') =>
    parts[part] !== undefined && !refused.includes(parts[part]);
  const state = useModuleRows(
    source && {
      ...source,
      ...(filter && asked('filter') && { filter }),
      ...(sort && asked('sort') && { sort }),
      ...(pageSize !== undefined && { pageSize }),
    },
  );

  const issues = state.error?.code === 'VALIDATION' ? (state.error.issues ?? []) : [];
  const now = (['filter', 'sort'] as const).filter(
    (part) =>
      asked(part) && issues.some(({ path, code }) => path === part && code === 'unknown_column'),
  );
  // While drawing, so that neither the refusal nor a hidden column is ever on screen.
  if (now.length > 0) learn({ ...learnt, refused: [...refused, ...now.map((p) => parts[p])] });
  else if (state.status === 'success' && state.hidden.join() !== hidden.join())
    learn({
      ...learnt,
      hidden: state.hidden,
      barred: [...new Set([...barred, ...state.hidden])],
    });

  const columns = useMemo(() => (info ? viewColumns(info, hidden) : NONE), [info, hidden]);
  // The same object while nothing changed, as `useModuleRows` gives it.
  return useMemo<RowsState>(() => ({ ...state, columns, hidden }), [state, columns, hidden]);
}

// ---------- the hook ----------

/**
 * The rows of `source`, page by page, with its columns; null reads nothing. `query` names a column
 * by its `name` for both sources. A sort or a filter by a column the source does not have, or does
 * not show this person, is left out, so that a block with an old setting draws rows; for a view also
 * one by a column not marked for it. For records it is what `knownSort` leaves out: a sort by a field
 * whose type has no order is sent and refused, so offer only columns with `sort`. The source may
 * change from one to the other while the block is drawn: both are read by the same React hooks each
 * time, and the one that is not named asks nothing.
 */
export function useRows(source: RowsSource | null, query: RowsQuery = {}): RowsState {
  const view = source && 'view' in source ? source : null;
  const records = useRecordRows(source && 'typeId' in source ? source.typeId : null, query);
  const rows = useViewRows(view, query);
  if (!source) return NO_SOURCE;
  return view ? rows : records;
}
