// Fields added to a type that has moved, or flagged since (docs/design/part-33.md 2.11): their columns
// are asked for, filled from `extra` while people save, served, and the keys in `extra` are taken
// away. A column row goes `requested`, `added` (the generated phase made the column), `filling` (every
// save writes `extra` and the column), `live` (the column alone). Between two of these steps the store
// answers the same (`placedType`, `rowValues`).
import { parseTypeTablePlan, type TenantReadTx, type TenantWriteTx } from '@erp/db';
import type { SchemaView } from '../contract.ts';
import { isOfKind } from '../store/placement.ts';
import { columnsOf, type MoveColumn } from './columns.ts';
import {
  TYPE_MOVE_BATCH,
  TYPE_MOVE_FENCE_MAX_MS,
  TYPE_MOVE_MAX_COLUMNS,
  TYPE_MOVE_SETTLE_MS,
  TYPE_MOVE_UNFIT_RETRY_MS,
} from './constants.ts';
import type { ColumnState, PlacementState } from './decide.ts';
import {
  batchFor,
  type ColumnRow,
  changeFenced,
  changeMove,
  columnRows,
  type MoveApply,
  type MoveContext,
  type MoveError,
  type MoveOutcome,
  type MovePlacement,
  type MoveSlice,
  type MoveWrite,
  moveSlice,
  pairOf,
  timeOf,
} from './engine.ts';
import type { MoveProgress } from './progress.ts';
import { fillColumns, nextIds, stripKeys, unfitExtra } from './sql.ts';

const MOVED: readonly PlacementState[] = ['moved'];

// ---------- asking for columns ----------

/**
 * Asks for the columns and indexes the published type has and its table lacks, in one change: the new
 * fields at the end of the plan, their column rows `requested`, and the index of a field flagged since.
 * Nothing is written when nothing is missing. A field that is no longer flagged keeps its index, and
 * past `TYPE_MOVE_MAX_COLUMNS` a field stays in `extra`. `schema` is the whole published one: a formula
 * over another type has no plan without that type, and its field would get no column.
 */
export function requestFields(ctx: MoveContext, schema: SchemaView): Promise<MoveOutcome> {
  if (!schema.types.some((t) => t.id === ctx.type.id)) {
    throw new Error(`the schema given for record type ${ctx.type.id} does not have the type`);
  }
  const wanted = columnsOf(ctx.type, schema);
  return changeMove(ctx, { name: 'requestFields', from: MOVED }, async (tx, at) => {
    const rows = new Map((await columnRows(tx, ctx.type.id)).map((r) => [r.fieldId, r]));
    const plan = parseTypeTablePlan(at.plan);
    const planned = new Map(plan.columns.map((c) => [c.fieldId, c]));
    const room = Math.max(0, TYPE_MOVE_MAX_COLUMNS - plan.columns.length);
    const added = wanted
      .filter((c) => !rows.has(c.fieldId) && !planned.has(c.fieldId))
      .slice(0, room);
    const flagged = new Set(
      wanted
        .filter((c) => {
          const row = rows.get(c.fieldId);
          if (!c.indexed || row?.indexState !== 'none' || row.kind !== c.kind) return false;
          // A column made for a long text would get one index of the two a text is looked up by.
          return planned.get(c.fieldId)?.text === c.text;
        })
        .map((c) => c.fieldId),
    );
    if (added.length + flagged.size === 0) return null;
    await insertRequested(tx, ctx.type.id, added);
    await tx.query(
      `update tenant.record_type_columns set index_state = 'requested'
        where tenant_id = $1::uuid and type_id = $2::uuid and field_id = any($3::uuid[])
          and index_state = 'none'`,
      [tx.tenantId, ctx.type.id, [...flagged]],
    );
    // The old columns keep their places: an index is named by the place of its column.
    const columns = [
      ...plan.columns.map((c) => (flagged.has(c.fieldId) ? { ...c, indexed: true } : c)),
      ...added,
    ];
    return {
      event: 'changed',
      plan: parseTypeTablePlan({ ...plan, columns }),
      counts: {
        columns: added.length,
        indexes: flagged.size + added.filter((c) => c.indexed).length,
      },
    };
  });
}

async function insertRequested(
  tx: TenantWriteTx,
  typeId: string,
  columns: readonly MoveColumn[],
): Promise<void> {
  if (columns.length === 0) return;
  await tx.query(
    `insert into tenant.record_type_columns
       (tenant_id, type_id, field_id, kind, text_class, state, index_state)
     select $1::uuid, $2::uuid, c."fieldId", c.kind, c.text, 'requested',
            case when c.indexed then 'requested' else 'none' end
       from jsonb_to_recordset($3::jsonb)
         as c("fieldId" uuid, kind text, text boolean, indexed boolean)`,
    [tx.tenantId, typeId, JSON.stringify(columns)],
  );
}

// ---------- what both slices use ----------

/** `progress` with `changes` over it; a member that is undefined or an empty list or map goes. */
function progressWith(progress: MoveProgress, changes: Partial<MoveProgress>): MoveProgress {
  const isEmpty = (v: unknown): boolean =>
    v === undefined || (typeof v === 'object' && v !== null && Object.keys(v).length === 0);
  const next: Record<string, unknown> = { ...progress };
  for (const [key, value] of Object.entries(changes)) {
    if (isEmpty(value)) delete next[key];
    else next[key] = value;
  }
  return next as unknown as MoveProgress;
}

/** The column has stood in its state for as long as a transaction that saw the one before may last. */
const isSettled = (row: ColumnRow, now: Date): boolean =>
  now.getTime() - Date.parse(row.updatedAt) >= TYPE_MOVE_SETTLE_MS;

/** How many rows one change takes: each is written with every column it has. */
const batchOf = (rows: readonly ColumnRow[]): number =>
  batchFor(rows.filter((r) => r.state !== 'requested').length, TYPE_MOVE_BATCH);

async function setColumns(
  tx: TenantWriteTx,
  typeId: string,
  rows: readonly ColumnRow[],
  [from, to]: readonly [ColumnState, ColumnState],
): Promise<void> {
  await tx.query(
    `update tenant.record_type_columns set state = $5
      where tenant_id = $1::uuid and type_id = $2::uuid and field_id = any($3::uuid[]) and state = $4`,
    [tx.tenantId, typeId, rows.map((r) => r.fieldId), from, to],
  );
}

/** Calls `step` until it has nothing to write or the budget ends. */
const whileWritten = (ctx: MoveContext, step: () => Promise<MoveOutcome>): Promise<MoveSlice> =>
  moveSlice(async () => {
    for (;;) {
      if (ctx.budget.expired()) return { more: true };
      if (!(await step()).wrote) return { more: false };
    }
  });

// ---------- filling ----------

type Unfit = NonNullable<MoveProgress['unfit']>;

/**
 * The error of the placement for the values that do not fit: the one that stands while its field is
 * among them, else another of them. The error of anything else stays.
 */
function unfitError(at: MovePlacement, unfit: Unfit): { lastError?: MoveError | null } {
  const now = at.lastError as Partial<MoveError> | null;
  const stands = now?.code === 'value_not_castable';
  const named = stands && now.fieldId !== undefined ? unfit[now.fieldId] : undefined;
  const [fieldId, value] =
    named && now?.fieldId ? [now.fieldId, named] : (Object.entries(unfit)[0] ?? []);
  if (fieldId === undefined || value === undefined) return stands ? { lastError: null } : {};
  return { lastError: { code: 'value_not_castable', recordId: value.recordId, fieldId } };
}

/** `added` to `filling`, behind the fence. The pass begins anew, for it has to be whole for them too. */
const beginFilling =
  (ctx: MoveContext): MoveApply =>
  async (tx, at) => {
    const added = (await columnRows(tx, ctx.type.id)).filter((r) => r.state === 'added');
    if (added.length === 0) return null;
    await setColumns(tx, ctx.type.id, added, ['added', 'filling']);
    return {
      event: 'changed',
      progress: progressWith(at.progress, { fillCursor: undefined }),
      counts: { filling: added.length },
    };
  };

/**
 * Looks again at the values that did not fit a day ago, each in its record. A field whose value fits
 * now is filled from the start; another one waits for another day. Null when none is due.
 */
async function retryUnfit(
  ctx: MoveContext,
  tx: TenantReadTx,
  at: MovePlacement,
  filling: readonly ColumnRow[],
  now: Date,
): Promise<MoveWrite | null> {
  const unfit: Unfit = { ...at.progress.unfit };
  const due = filling.filter((r) => {
    const found = unfit[r.fieldId];
    return found && now.getTime() - Date.parse(found.at) >= TYPE_MOVE_UNFIT_RETRY_MS;
  });
  if (due.length === 0) return null;
  let fits = 0;
  for (const row of due) {
    const { recordId } = unfit[row.fieldId] as Unfit[string];
    const [still] = await unfitExtra(tx, await pairOf(tx, ctx.type, at, [row]), [recordId]);
    if (still) unfit[row.fieldId] = { recordId, at: now.toISOString() };
    else {
      delete unfit[row.fieldId];
      fits += 1;
    }
  }
  return {
    event: 'changed',
    progress: progressWith(at.progress, {
      unfit,
      ...(fits > 0 ? { fillCursor: undefined } : {}),
    }),
    ...unfitError(at, unfit),
    counts: { retried: due.length, fits },
  };
}

/**
 * One batch for every field of `rows`, or the end of their pass. A field with a value that does not fit
 * is left out from here on; the others go on.
 */
async function fillBatch(
  ctx: MoveContext,
  tx: TenantWriteTx,
  at: MovePlacement,
  rows: readonly ColumnRow[],
  limit: number,
  now: Date,
): Promise<MoveWrite> {
  const { progress } = at;
  const after = progress.fillCursor ?? null;
  const pair = await pairOf(tx, ctx.type, at, rows);
  const ids = await nextIds(tx, pair, after, limit);
  const last = ids.at(-1);
  if (last === undefined) {
    const filled = [...(progress.filled ?? []), ...rows.map((r) => r.fieldId)];
    return {
      event: 'changed',
      progress: progressWith(progress, { fillCursor: undefined, filled }),
      counts: { filled: rows.length },
    };
  }
  const found = await unfitExtra(tx, pair, ids);
  const bad = new Set(found.map((u) => u.fieldId));
  const good = rows.filter((r) => !bad.has(r.fieldId));
  const changed =
    good.length === 0
      ? 0
      : await fillColumns(
          tx,
          bad.size === 0 ? pair : await pairOf(tx, ctx.type, at, good),
          after,
          last,
        );
  const unfit: Unfit = { ...progress.unfit };
  for (const u of found) unfit[u.fieldId] = { recordId: u.recordId, at: now.toISOString() };
  return {
    event: 'copied',
    progress: progressWith(progress, {
      fillCursor: good.length === 0 ? undefined : last,
      unfit,
    }),
    ...(found.length > 0 ? unfitError(at, unfit) : {}),
    counts: { rows: ids.length, changed, unfit: found.length },
  };
}

/**
 * Fields that took a type of another kind than their column since: nothing of `extra` belongs there, so
 * their pass is over. `live` like any other, they go on being served from `extra` (`madeAs`).
 */
function passOver(at: MovePlacement, rows: readonly ColumnRow[]): MoveWrite {
  const ids = rows.map((r) => r.fieldId);
  const unfit: Unfit = { ...at.progress.unfit };
  for (const id of ids) delete unfit[id];
  return {
    event: 'changed',
    progress: progressWith(at.progress, { filled: [...(at.progress.filled ?? []), ...ids], unfit }),
    ...unfitError(at, unfit),
    counts: { passedOver: ids.length },
  };
}

/** The next step of the backfill: a retry that is due, a batch, or `live` for what has settled. */
const fillStep =
  (ctx: MoveContext): MoveApply =>
  async (tx, at) => {
    const rows = await columnRows(tx, ctx.type.id);
    const filling = rows.filter((r) => r.state === 'filling');
    if (filling.length === 0) return null;
    const now = await timeOf(ctx, tx);
    const { progress } = at;
    const filled = new Set(progress.filled);
    const others = filling.filter((r) => {
      const field = ctx.type.fields.find((f) => f.id === r.fieldId);
      return field && !isOfKind(field, r.kind) && !filled.has(r.fieldId);
    });
    if (others.length > 0) return passOver(at, others);
    const retried = await retryUnfit(ctx, tx, at, filling, now);
    if (retried) return retried;
    const ready = filling.filter((r) => filled.has(r.fieldId) && isSettled(r, now));
    if (ready.length > 0) {
      await setColumns(tx, ctx.type.id, ready, ['filling', 'live']);
      const ids = ready.map((r) => r.fieldId);
      return {
        event: 'changed',
        progress: progressWith(progress, {
          filled: [...filled].filter((id) => !ids.includes(id)),
          strip: [...new Set([...(progress.strip ?? []), ...ids])],
        }),
        counts: { live: ready.length },
      };
    }
    const open = filling.filter((r) => !filled.has(r.fieldId) && !progress.unfit?.[r.fieldId]);
    return open.length === 0 ? null : fillBatch(ctx, tx, at, open, batchOf(rows), now);
  };

/**
 * Brings every column that was made to `live`: `filling` behind the fence, the values of `extra` in
 * batches, and `live` once no transaction from before `filling` can be left. Called again while it
 * answers `more`; without it the rest waits for a time (`hasWork` says for how long).
 */
export function fillSlice(ctx: MoveContext): Promise<MoveSlice> {
  return moveSlice(async () => {
    if (ctx.budget.expired()) return { more: true };
    const rows = await ctx.db.read((tx) => columnRows(tx, ctx.type.id));
    if (rows.some((r) => r.state === 'added')) {
      const fence = await changeFenced(ctx, { name: 'fill', from: MOVED }, beginFilling(ctx), {
        maxWaitMs: Math.max(1, Math.min(TYPE_MOVE_FENCE_MAX_MS, ctx.budget.remainingMs())),
      });
      if (!fence.granted) return { more: true };
    }
    return whileWritten(ctx, () => changeMove(ctx, { name: 'fill', from: MOVED }, fillStep(ctx)));
  });
}

// ---------- the keys left in `extra` ----------

/**
 * Fields that wait for the strip without a `live` column: the key in `extra` is all there is of their
 * value then, so it stays, and the placement says that the plan and the columns do not match. Nothing
 * is known to lead here; left in the list, such a field would be work at once for ever (`hasWork`).
 */
function keepKeys(at: MovePlacement, ids: readonly string[]): MoveWrite {
  const rest = (list: readonly string[] = []) => list.filter((id) => !ids.includes(id));
  const { strip, stripping } = at.progress;
  const fields = rest(stripping?.fields);
  return {
    event: 'changed',
    progress: progressWith(at.progress, {
      strip: rest(strip),
      stripping: stripping && fields.length > 0 ? { ...stripping, fields } : undefined,
    }),
    lastError: { code: 'plan_mismatch', fieldId: ids[0] as string },
    counts: { kept: ids.length },
  };
}

const stripStep =
  (ctx: MoveContext): MoveApply =>
  async (tx, at): Promise<MoveWrite | null> => {
    const { strip = [], stripping } = at.progress;
    if (strip.length === 0) return null;
    const rows = await columnRows(tx, ctx.type.id);
    const live = new Set(rows.filter((r) => r.state === 'live').map((r) => r.fieldId));
    const without = strip.filter((id) => !live.has(id));
    if (without.length > 0) return keepKeys(at, without);
    const now = await timeOf(ctx, tx);
    // A pass keeps the fields it began with: one that became `live` since needs a whole pass too.
    const settled = rows.filter((r) => live.has(r.fieldId) && isSettled(r, now));
    const fields = stripping?.fields ?? strip.filter((id) => settled.some((r) => r.fieldId === id));
    if (fields.length === 0) return null;
    const after = stripping?.cursor ?? null;
    const pair = await pairOf(tx, ctx.type, at, []);
    const ids = await nextIds(tx, pair, after, batchOf(rows));
    const cursor = ids.at(-1);
    if (cursor === undefined) {
      return {
        event: 'changed',
        progress: progressWith(at.progress, {
          strip: strip.filter((id) => !fields.includes(id)),
          stripping: undefined,
        }),
        counts: { stripped: fields.length },
      };
    }
    const changed = await stripKeys(tx, pair, fields, after, cursor);
    return {
      event: 'copied',
      progress: progressWith(at.progress, { stripping: { fields, cursor } }),
      counts: { rows: ids.length, changed },
    };
  };

/**
 * Takes the keys of the fields in `progress.strip` out of `extra` in batches, each field only once no
 * transaction from before it was `live` can be left: one that still sees `filling` writes the key.
 */
export const stripSlice = (ctx: MoveContext): Promise<MoveSlice> =>
  whileWritten(ctx, () => changeMove(ctx, { name: 'strip', from: MOVED }, stripStep(ctx)));
