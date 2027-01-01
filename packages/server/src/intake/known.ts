// What a load knows of the rows it wrote (docs/design/part-40-core.md C11, C13 and 5.4): the hash by
// which the next preview calls a row `unchanged`, and the owner the source names.
//
//   const mark = await loadMark(tx, projectId);          in the commit that starts the load
//   cursor: { [LOAD_MARK]: mark, ... }                   kept there until the run is over
//   markOf(cursor)?.options                              for every row of the load, never the project's
//   settleImport(..., { knownOf: await knownOf(ctx, run) })
//
// A hash that says more than the record holds hides the difference for good, a missing one costs one
// more write. So it is given only while everything is as the load began: its plan, the options that
// change a cell, and the staged rows, which a later collect, preview or load would have replaced or
// judged anew; and only for a record that holds what the row gave it (`held.ts`), because a right, a
// member or a record may have come between the hand-over and now. No value of a row leaves this file but
// the hash and the owner, which go on the link.
import { isDeepStrictEqual } from 'node:util';
import type { JsonObject, TenantDb, TenantReadTx, TenantWriteTx } from '@erp/db';
import { applyPlan, type IntakePlan, type IntakeValue, type PlanObject } from '@erp/intake';
import type { JobContext } from '@erp/jobs';
import { createAttributeCache, createRoleCache } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { type Recipient, recipientAccess } from '../notifications/recipient.ts';
import { type HandedRow, lackingOf, type Reader } from './held.ts';
import {
  hashOfRow,
  type IntakeRow,
  loadRows,
  type PreparedRow,
  prepareRow,
  type RowContext,
  rowContext,
} from './rows.ts';
import { addIssues, type Known, type KnownOf, type StagedRow } from './settle.ts';
import { type ProjectOptions, projectOwner } from './store.ts';

/** The options of a project that change a cell. */
export type CellOptions = Pick<ProjectOptions, 'defaultCountry' | 'defaultCurrency' | 'zone'>;
const CELL_OPTIONS = ['defaultCountry', 'defaultCurrency', 'zone'] as const;

/** What the rows of a load are prepared from, as it was when the load began. */
export type LoadMark = {
  options: CellOptions;
  /** The newest collect run of the project; null when none has run. */
  collectRunId: string | null;
};
/** The member of a load's cursor that holds its `LoadMark`. */
export const LOAD_MARK = 'mark';

/** The options that change a cell and the newest collect run, as they are now. */
export async function loadMark(tx: TenantReadTx, projectId: string): Promise<LoadMark> {
  const [project] = await tx.query<{ options: Partial<ProjectOptions>; collect: string | null }>(
    `select p.options,
            (select r.id::text from tenant.intake_runs r
              where r.tenant_id = p.tenant_id and r.project_id = p.id and r.kind = 'collect'
              order by r.created_at desc, r.id desc limit 1) as collect
       from tenant.intake_projects p where p.tenant_id = $1::uuid and p.id = $2::uuid`,
    [tx.tenantId, projectId],
  );
  return { options: cellOptions(project?.options), collectRunId: project?.collect ?? null };
}

function cellOptions(from: unknown): CellOptions {
  const given = (typeof from === 'object' && from !== null ? from : {}) as Record<string, unknown>;
  return Object.fromEntries(
    CELL_OPTIONS.flatMap((key) => (typeof given[key] === 'string' ? [[key, given[key]]] : [])),
  );
}

/** The mark a load keeps in its cursor, or null for a run without one. */
export function markOf(cursor: JsonObject): LoadMark | null {
  const mark = cursor[LOAD_MARK];
  if (typeof mark !== 'object' || mark === null || Array.isArray(mark)) return null;
  const { options, collectRunId } = mark;
  if (collectRunId !== null && typeof collectRunId !== 'string') return null;
  return { options: cellOptions(options), collectRunId };
}

/** The plan a run writes with and its mark, or null when anything it was made of has changed. */
async function asItBegan(
  tx: TenantReadTx,
  { projectId, runId }: { projectId: string; runId: string },
): Promise<{ plan: IntakePlan; options: CellOptions } | null> {
  const [run] = await tx.query<{ plan: IntakePlan | null; cursor: JsonObject }>(
    `select r.plan, r.cursor from tenant.intake_runs r
       join tenant.intake_projects p on p.tenant_id = r.tenant_id and p.id = r.project_id
      where r.tenant_id = $1::uuid and r.id = $2::uuid and r.project_id = $3::uuid
        and p.plan = r.plan
        and not exists (select 1 from tenant.intake_runs n
                         where n.tenant_id = r.tenant_id and n.project_id = r.project_id
                           and n.kind in ('collect', 'preview', 'load')
                           and (n.created_at, n.id) > (r.created_at, r.id))`,
    [tx.tenantId, runId, projectId],
  );
  const mark = run ? markOf(run.cursor) : null;
  if (!run?.plan || mark === null) return null;
  if (!isDeepStrictEqual(mark, await loadMark(tx, projectId))) return null;
  return { plan: run.plan, options: mark.options };
}

/** The owner a value of the source names: an address, an id or a name. */
function ownerOf(value: IntakeValue | undefined): string | null {
  if (typeof value === 'string') return value;
  return typeof value === 'object' && 'user' in value ? value.user.key : null;
}

/**
 * The `contentHash` of a loaded row this write was the last of, else null. Null too when a reference
 * to the own table is still to come, was dropped or skips the row: it is not in the record, and once
 * its parent is there the row has to be written.
 */
function hashOf(
  ctx: RowContext,
  object: PlanObject,
  row: IntakeRow,
  { pass, action }: StagedRow,
): string | null {
  if (prepareRow(ctx, object, row, 1, 'create').skip !== undefined) return null;
  const later = prepareRow(ctx, object, row, 2, action);
  if (later.skip !== undefined || later.dropped.length > 0) return null;
  if (pass === 1 && Object.keys(later.cells).length > 0) return null;
  return hashOfRow(ctx, object, row);
}

/** The code of a value the store left out because the person could not write its field at the time. */
const NOT_WRITTEN = 'field_not_writable';

/** What a pass gave the record. Without a dropped value: of it nothing was handed over, or an empty cell. */
function handedCells({ cells, dropped }: PreparedRow): Record<string, string> {
  return Object.fromEntries(Object.entries(cells).filter(([column]) => !dropped.includes(column)));
}

/** The writes of pass 1 of the rows of a second pass, by the number of the row. */
async function firstWrites(
  tx: TenantReadTx,
  runId: string,
  rows: readonly StagedRow[],
): Promise<Map<number, string>> {
  const later = rows.filter(({ pass }) => pass === 2);
  if (later.length === 0) return new Map();
  const first = await tx.query<{ rowNo: number; sourceKey: string; commandId: string }>(
    `select row_no as "rowNo", source_key as "sourceKey", command_id::text as "commandId"
       from tenant.intake_writes
      where tenant_id = $1::uuid and run_id = $2::uuid and pass = 1 and state = 'written'
        and source_object = $3 and row_no = any($4::int[])`,
    [tx.tenantId, runId, later[0]?.sourceObject ?? '', later.map(({ rowNo }) => rowNo)],
  );
  const keyOf = new Map(later.map(({ rowNo, sourceKey }) => [rowNo, sourceKey]));
  return new Map(
    first.flatMap(({ rowNo, sourceKey, commandId }) =>
      keyOf.get(rowNo) === sourceKey ? [[rowNo, commandId] as const] : [],
    ),
  );
}

/**
 * The writes of `rows`, all of one table, whose record holds all that the row gave it. A field the write
 * left as it was, though nobody said so, is told on its row as an issue: the import named no error for
 * it, and the report would count the row as if all of it had been written.
 *
 * Each pass is held against the record as that pass left it: what somebody, or a workflow the load set
 * off, wrote between the two is no value the import left out.
 */
async function heldRows(
  tx: TenantWriteTx,
  { projectId, runId }: { projectId: string; runId: string },
  { rows: ctx, ...reader }: Access,
  object: PlanObject,
  rows: readonly StagedRow[],
): Promise<Set<string>> {
  const type = ctx.tables.get(object.source)?.type;
  if (!type) return new Set();
  const first = await firstWrites(tx, runId, rows);
  /** The writes that made the record what it is, each with its own cells; null when one is not known. */
  const writesOf = (row: StagedRow): HandedRow[] | null => {
    const { pass, action, commandId } = row;
    if (pass === 1) {
      return [{ commandId, cells: handedCells(prepareRow(ctx, object, row, 1, action)) }];
    }
    const before = first.get(row.rowNo);
    if (before === undefined) return null;
    return [
      { commandId: before, cells: handedCells(prepareRow(ctx, object, row, 1, 'create')) },
      { commandId, cells: handedCells(prepareRow(ctx, object, row, 2, action)) },
    ];
  };
  const handed = rows.map((row) => ({ row, writes: writesOf(row) ?? [] }));
  const lacking = await lackingOf(
    tx,
    reader,
    type,
    handed.flatMap(({ writes }) => writes),
  );
  const staged = await tx.query<{ rowNo: number; issues: { field: string; code: string }[] }>(
    `select row_no as "rowNo", issues from tenant.intake_rows
      where tenant_id = $1::uuid and project_id = $2::uuid and object_no = $3::int
        and row_no = any($4::int[]) and issues <> '[]'`,
    [tx.tenantId, projectId, rows[0]?.objectNo ?? 0, rows.map(({ rowNo }) => rowNo)],
  );
  const issuesOf = new Map(staged.map(({ rowNo, issues }) => [rowNo, issues]));

  const held = new Set<string>();
  const untold: Parameters<typeof addIssues>[2][number][] = [];
  for (const { row, writes } of handed) {
    const known = issuesOf.get(row.rowNo) ?? [];
    const found = writes.flatMap(({ commandId }) => lacking.get(commandId) ?? []);
    if (found.length === 0 || found.length < writes.length) continue;
    // A pass before this one may have found a field that was not written.
    const isWhole = found.every(({ other }) => other.length === 0);
    if (isWhole && !known.some(({ code }) => code === NOT_WRITTEN)) held.add(row.commandId);
    const issues = found
      .flatMap(({ left }) => left)
      .flatMap((field) =>
        known.some((issue) => issue.field === field) ? [] : [{ field, code: NOT_WRITTEN }],
      );
    if (issues.length > 0) untold.push({ row, issues });
  }
  await addIssues(tx, projectId, untold);
  return held;
}

/**
 * The `KnownOf` of a load, for `settleImport` and `settleRun`: hash and owner of the staged rows, by
 * the run's own plan and the options of its mark; nothing for a run without a mark, or once the plan,
 * an option, the staged rows or their preview are not those it began with, and no hash once the owner
 * of the project is no member any more, or for a record that lacks something of its row (`heldRows`).
 * The rows are prepared with the owner's rights of now, so ask for it at every turn, close to the
 * write. Outside a transaction: it reads the person's rights.
 */
export async function knownOf(
  ctx: Pick<JobContext, 'db' | 'tenantId' | 'idempotencyKey'>,
  run: { projectId: string; runId: string },
): Promise<KnownOf> {
  const { db, tenantId, idempotencyKey } = ctx;
  const owner = await projectOwner(db, run.projectId);
  // Past the shared caches, as the batch was prepared: with the rights of 30 seconds ago the hash
  // could hold a value the hand-over had to drop.
  const person = await recipientAccess(db, tenantId, owner, idempotencyKey, null, {
    roles: createRoleCache(),
    attributes: createAttributeCache(),
  });
  return async (staged, tx) => {
    const known = new Map<string, Known>();
    const began = await asItBegan(tx, run);
    if (!began) return known;
    const access = person && (await contextOf(tx, run.projectId, began, person));
    for (const object of began.plan.objects) {
      const rows = staged.filter(({ sourceObject }) => sourceObject === object.source);
      if (rows.length === 0) continue;
      if (access) await loadRows(access.rows, object, rows);
      const held = access && (await heldRows(tx, run, access, object, rows));
      const owners = { ...object, fields: object.fields.filter(({ to }) => 'system' in to) };
      for (const row of rows) {
        const { values } = applyPlan(owners, row.columns, row.cells, began.options);
        known.set(row.commandId, {
          contentHash:
            access && held?.has(row.commandId) ? hashOf(access.rows, object, row, row) : null,
          sourceOwner: ownerOf(values.ownerId),
        });
      }
    }
    return known;
  };
}

/** What the rows are prepared with, and the records read. */
type Access = Reader & { rows: RowContext };
/** Every read of it is in the transaction of the settling. */
async function contextOf(
  tx: TenantReadTx,
  projectId: string,
  { plan, options }: { plan: IntakePlan; options: CellOptions },
  { access }: Recipient,
): Promise<Access> {
  const inside: TenantDb = { tenantId: tx.tenantId, read: (fn) => fn(tx) };
  const { schema, policy, storeDeps } = access;
  const store = createRecordStore({ ...storeDeps, db: inside });
  const rows = await rowContext({
    ...{ db: inside, projectId, plan, options },
    access: { schema, policy, store },
  });
  return { rows, store, policy };
}
