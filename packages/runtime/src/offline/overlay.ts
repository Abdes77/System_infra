// The overlay of pending changes (docs/design/part-21.md 2.13, 4.1; Q21.9): what the user changed
// on the device stays visible until the server confirmed it. The queue's items form a
// `PendingView`; pure functions lay it over a record, a list or labels without changing the
// cached server answer (T21C applies them through TanStack Query's `select`).
//
// Every item counts, whatever its state: a change in `conflict`, `refused`, `old` or `held` keeps
// the user's value visible until they decide. Created rows enter a list only where its filter
// holds and where `placeRow` (the rule `insertRow` follows) gives them a place, so the overlay and
// the optimistic cache agree. None of the functions changes its input; each answers the input
// itself when the view changes nothing in it.
import type { RecordsQuery } from '@erp/blocks';
import { ExprError, evaluate, type Scope } from '@erp/records/expr';
import type { RecordRow, RecordTypeDef, Values, ValuesPatch } from '@erp/records/model';
import { applyPatch, type ListData, placeRow } from '../data/optimistic.ts';
import type { QueueItem } from './types.ts';

/** The pending changes of one record type. */
export interface PendingType {
  /** Records created on the device, by id, in the order of their create items. */
  readonly created: ReadonlyMap<string, RecordRow>;
  /** The merged patch of every queued update of a record, by id (created records included). */
  readonly patches: ReadonlyMap<string, ValuesPatch>;
  /** Records removed on the device. */
  readonly removed: ReadonlySet<string>;
}

/** The pending changes of the queue, by record type id. */
export type PendingView = ReadonlyMap<string, PendingType>;

interface Building {
  created: Map<string, RecordRow>;
  patches: Map<string, ValuesPatch>;
  removed: Set<string>;
}

/**
 * The view of `items`, read in `seq` order whatever their state. A create gives a row with
 * `version: 0` (not saved yet); a later update patches it and is kept in `patches` too (applying
 * the same patch twice gives the same values); a remove drops it and marks the id removed.
 * Pure: the items are not changed and the view shares no object with them.
 */
export function pendingView(items: readonly QueueItem[]): PendingView {
  const view = new Map<string, Building>();
  const sorted = [...items].sort((a, b) => a.seq - b.seq);
  for (const item of sorted) {
    let type = view.get(item.typeId);
    if (!type) {
      type = { created: new Map(), patches: new Map(), removed: new Set() };
      view.set(item.typeId, type);
    }
    const id = item.recordId;
    if (item.kind === 'create') {
      type.removed.delete(id);
      type.patches.delete(id);
      type.created.set(id, {
        id,
        typeId: item.typeId,
        ownerId: item.userId,
        createdAt: item.madeAt,
        createdBy: item.userId,
        updatedAt: item.madeAt,
        updatedBy: item.userId,
        version: 0,
        values: structuredClone((item.values ?? {}) as Values),
      });
    } else if (item.kind === 'update') {
      const patch = structuredClone((item.values ?? {}) as ValuesPatch);
      type.patches.set(id, { ...type.patches.get(id), ...patch });
      const created = type.created.get(id);
      if (created) type.created.set(id, { ...created, values: applyPatch(created.values, patch) });
    } else {
      type.created.delete(id);
      type.patches.delete(id);
      type.removed.add(id);
    }
  }
  return view;
}

/** The type's pending changes, or `undefined` when the view holds none for it. */
function changesOf(view: PendingView, typeId: string): PendingType | undefined {
  const type = view.get(typeId);
  if (!type) return undefined;
  if (type.created.size === 0 && type.patches.size === 0 && type.removed.size === 0) {
    return undefined;
  }
  return type;
}

/**
 * One record as the user sees it: `null` when removed on the device; otherwise the row (or, when
 * the server has none, the created row) with its pending patch; `null` when neither exists.
 */
export function overlayRecord(
  row: RecordRow | null,
  typeId: string,
  id: string,
  view: PendingView,
): RecordRow | null {
  const type = changesOf(view, typeId);
  if (!type) return row;
  if (type.removed.has(id)) return null;
  const base = row ?? type.created.get(id) ?? null;
  if (!base) return null;
  const patch = type.patches.get(id);
  if (!patch) return base;
  return { ...base, values: applyPatch(base.values, patch) };
}

/** True when the list's filter holds for the row; an `ExprError` counts as not holding. */
function passes(query: RecordsQuery, row: RecordRow, scope: Scope, type: RecordTypeDef): boolean {
  if (!query.filter) return true;
  try {
    return evaluate(query.filter, { type, row }, scope);
  } catch (error) {
    if (error instanceof ExprError) return false;
    throw error;
  }
}

/**
 * The pages of a list as the user sees them: removed rows leave every page, patched rows show
 * their patch (they keep their place), and each created row not already listed enters where the
 * query's filter holds for it and `placeRow` gives it a place under `query.sort`, in the order of
 * the create items. `type` is the list's record type (the filter is evaluated on it).
 */
export function overlayList(
  data: ListData,
  query: RecordsQuery,
  view: PendingView,
  scope: Scope,
  type: RecordTypeDef,
): ListData {
  const changes = changesOf(view, query.typeId);
  if (!changes) return data;

  let changed = false;
  const listed = new Set<string>();
  const pages = data.pages.map((page) => {
    let pageChanged = false;
    const rows: RecordRow[] = [];
    for (const row of page.rows) {
      if (changes.removed.has(row.id)) {
        pageChanged = true;
        continue;
      }
      listed.add(row.id);
      const patch = changes.patches.get(row.id);
      if (patch) {
        pageChanged = true;
        rows.push({ ...row, values: applyPatch(row.values, patch) });
      } else {
        rows.push(row);
      }
    }
    if (!pageChanged) return page;
    changed = true;
    return { ...page, rows };
  });

  let next: ListData = changed ? { ...data, pages } : data;
  for (const [id, row] of changes.created) {
    if (listed.has(id) || !passes(query, row, scope, type)) continue;
    const placed = placeRow(next, row, query.sort);
    if (placed) next = placed;
  }
  return next;
}

/**
 * Labels as the user sees them: removed ids leave; a created or patched record whose label field
 * holds text gets that text; a created record without one is left out; a patch that clears the
 * label field (or sets it to something other than text) removes the label. Only the asked `ids`
 * gain a label; a removed id leaves whether asked or not.
 */
export function overlayLabels(
  labels: Readonly<Record<string, string>>,
  typeId: string,
  ids: readonly string[],
  view: PendingView,
  labelFieldId?: string,
): Readonly<Record<string, string>> {
  const changes = changesOf(view, typeId);
  if (!changes) return labels;

  let next: Record<string, string> | null = null;
  const set = (id: string, text: string | null) => {
    const current = next ?? labels;
    const has = Object.hasOwn(current, id);
    if (text === null ? !has : has && current[id] === text) return;
    next ??= { ...labels };
    if (text === null) delete next[id];
    else next[id] = text;
  };
  const textOf = (value: unknown): string | null => (typeof value === 'string' ? value : null);

  for (const id of Object.keys(labels)) if (changes.removed.has(id)) set(id, null);
  for (const id of new Set(ids)) {
    if (changes.removed.has(id)) {
      set(id, null);
      continue;
    }
    const created = changes.created.get(id);
    if (created && !Object.hasOwn(labels, id)) {
      set(id, labelFieldId === undefined ? null : textOf(created.values[labelFieldId]));
      continue;
    }
    const patch = changes.patches.get(id);
    if (patch && labelFieldId !== undefined && Object.hasOwn(patch, labelFieldId)) {
      set(id, textOf(patch[labelFieldId]));
    }
  }
  return next ?? labels;
}
