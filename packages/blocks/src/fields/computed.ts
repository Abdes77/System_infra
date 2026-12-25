// What the blocks that show many records (list, board) or one (detail) need to know about
// computed fields: the mode of each, the values of the rows shown, and whether a read was refused
// because a field is still being calculated (docs/design/part-07.md 2.21, 2.22).
import { useEffect, useMemo, useRef } from 'react';
import {
  type BlockDataError,
  type ComputedEntry,
  type ComputedState,
  type LoadStatus,
  type TypePlans,
  useComputed,
} from '../hooks.ts';

/** The mode of each computed field of a type, by field id. */
export type ComputedModes = Readonly<Record<string, 'save' | 'read' | 'job'>>;

export function modesOf(plans: TypePlans | null): ComputedModes {
  return Object.fromEntries(Object.entries(plans?.computed ?? {}).map(([id, c]) => [id, c.mode]));
}

/**
 * Whether the record store can sort, filter and total by the field: false for a computed field
 * of mode `read`, or of a mode not known yet.
 */
export function queryable(
  field: { id: string; computed?: unknown },
  modes: ComputedModes,
): boolean {
  const mode = modes[field.id];
  return mode === undefined ? !field.computed : mode !== 'read';
}

export interface RowComputed {
  /** The computed value of one cell; `undefined` when the row's own value is the one to show. */
  entry(rowId: string, fieldId: string): ComputedEntry | undefined;
  loading: boolean;
}

const NO_IDS: readonly string[] = Object.freeze([]);
const NO_VALUES: ComputedState['values'] = Object.freeze({});

/** Answers that say the person may not read the records now, or that they are gone. */
const UNREADABLE = new Set(['NOT_FOUND', 'FORBIDDEN']);

/**
 * `useComputed`, without the values once a read is refused: the runtime keeps its last answer
 * beside the error. A refusal stands until a read succeeds, so a fault of the server after it does
 * not bring the old values back.
 */
function useReadable(typeId: string, ids: readonly string[]): ComputedState & { refused: boolean } {
  const { values, loading, error } = useComputed(typeId, ids);
  const before = useRef<string | null>(null);
  const code = error?.code;
  const open = code !== undefined || loading || ids.length === 0;
  const refused = UNREADABLE.has(code ?? '') || (open && before.current === typeId);
  useEffect(() => {
    before.current = refused ? typeId : null;
  }, [refused, typeId]);
  return { values: refused ? NO_VALUES : values, loading, error, refused };
}

/**
 * The computed values of the rows `rowIds` for the shown fields `fieldIds`; asks nothing when
 * none of them has mode `read` or `job`. The last answer of each row is kept while the next one
 * is read (a further page changes the set of ids), and only while the row is shown: after a change
 * of the person's rights the rows are read anew, and a value from before it may not come back.
 * When the read fails, a cell without an answer gets an entry with the error; when it is refused,
 * every cell asked for does.
 */
export function useRowComputed(
  typeId: string,
  rowIds: readonly string[],
  fieldIds: readonly string[],
  plans: TypePlans | null,
): RowComputed {
  const asked = fieldIds.filter((id) => {
    const mode = plans?.computed[id]?.mode;
    return mode === 'read' || mode === 'job';
  });
  const { values, loading, error, refused } = useReadable(
    typeId,
    asked.length > 0 ? rowIds : NO_IDS,
  );
  const kept = useRef({
    typeId,
    rows: new Map<string, Record<string, ComputedEntry>>(),
  });
  const shownKey = rowIds.join(',');
  useEffect(() => {
    if (kept.current.typeId !== typeId || refused) kept.current = { typeId, rows: new Map() };
    const shown = new Set(shownKey.split(','));
    for (const rowId of [...kept.current.rows.keys()]) {
      if (!shown.has(rowId)) kept.current.rows.delete(rowId);
    }
    for (const [rowId, fields] of Object.entries(values)) kept.current.rows.set(rowId, fields);
  }, [typeId, values, shownKey, refused]);

  const askedKey = asked.join(',');
  const failed = error?.code;
  return useMemo(() => {
    const needed = new Set(askedKey === '' ? [] : askedKey.split(','));
    return {
      loading,
      entry(rowId, fieldId) {
        if (!needed.has(fieldId)) return undefined;
        // An answer without the row says that the person may not read it now: nothing stands in.
        const answered = !loading && failed === undefined;
        const mine = kept.current.typeId === typeId && !refused && !answered;
        const last = mine ? kept.current.rows.get(rowId) : undefined;
        const fields = values[rowId] ?? last;
        if (fields) return fields[fieldId];
        return failed ? { value: null, partial: false, error: failed } : undefined;
      },
    };
  }, [typeId, askedKey, values, loading, failed, refused]);
}

/**
 * Reads the rows again when a `job` field stops being calculated: from then on a cell shows the
 * row's own value, and the rows in memory still hold the one from before the calculation.
 */
export function useReadWhenReady(
  computed: RowComputed,
  rowIds: readonly string[],
  fieldIds: readonly string[],
  refetch: () => void,
): void {
  const stale = fieldIds.filter((f) => rowIds.some((r) => computed.entry(r, f)?.stale)).join(',');
  // While the values are being read, a row without an answer says nothing about being ready.
  const known = rowIds.length > 0 && !computed.loading;
  const before = useRef('');
  const again = useRef(refetch);
  useEffect(() => {
    again.current = refetch;
  });
  useEffect(() => {
    if (!known) return;
    const now = stale.split(',');
    const ready = before.current !== '' && before.current.split(',').some((f) => !now.includes(f));
    before.current = stale;
    if (ready) again.current();
  }, [known, stale]);
}

const notReady = (error: BlockDataError | null): boolean =>
  error?.issues?.some((issue) => issue.code === 'field_not_ready') ?? false;

/**
 * Whether the read is refused because a field is still being calculated. It stays true while the
 * same read is asked again (a new try without data shows as pending). `key` names the read.
 */
export function useFilling(
  state: { status: LoadStatus; error: BlockDataError | null },
  key: string,
): boolean {
  const refused = notReady(state.error);
  const held = useRef<string | null>(null);
  useEffect(() => {
    if (refused) held.current = key;
    else if (state.status !== 'pending') held.current = null;
  }, [refused, state.status, key]);
  return refused || (state.status === 'pending' && held.current === key);
}
