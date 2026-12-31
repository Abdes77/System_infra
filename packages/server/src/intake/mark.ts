// The import mark (docs/design/part-40-core.md, C5 to C7; autobuild/SPEC.md Q40.110): whether an
// import wrote a version of a record, and what it may set off. A record an import writes, undo
// included, sets off nothing unless its project asked for it.
//
// The mark is no member of an event and no table of its own. It is the command id the write
// claimed, which the record's history keeps (`commandIdOf`), standing in the ledger
// (`tenant.intake_writes`) that only the jobs of the intake write. A command id a person sends with
// a write of their own stands in no ledger, and one they learned from the ledger says nothing
// about another record, another version, or a write the import never made:
//
//   - the ledger row must name the type and the record of the write;
//   - as `command_id`, its state is neither `open` (not handed over) nor `refused` (never written),
//     and its version is the write's, or null while the run has not settled it;
//   - as `undo_command_id`, the id undo claims for the same record, the write is the first version
//     of the record that holds the id among those of the project's owner, as whom undo writes
//     (`versionOfCommand`). The state is not asked: the ledger commits the id before undo writes and
//     keeps no version of that write. The history is asked because the command log forgets an id
//     after 14 days: from then on whoever learned it can write the record with it again.
//
// A job on `record.*` that makes noise asks `isQuiet` first thing, before it writes a row, and ends
// without a commit when it is true. Bookkeeping (formulas, links, search, counts) never asks.
import type { TenantDb } from '@erp/db';
import { commandIdOf, versionOfCommand } from '@erp/records';
import type { NoiseKind } from './store.ts';

export type { NoiseKind } from './store.ts';

export interface ImportMark {
  projectId: string;
  /** The load the write belongs to; for a write of undo, the load it takes back. */
  runId: string;
  /** What the run may set off: the project's choice when the run started (C7). */
  setsOff: ReadonlySet<NoiseKind>;
}

/** A version of a record, as the payload of a `record.*` event names it. */
interface Written {
  typeId: string;
  id: string;
  version: number;
}

/**
 * The mark of the write that made this version, or null for a write no import made. Two reads by
 * index, a third for an id of undo, and no value of the record. The two ways to stand in the ledger
 * are two index scans under one `union all`: an `or` over both columns would be free to read the
 * whole ledger. A row that holds the id as `command_id` goes first: it needs no third read.
 */
export async function importMarkOf(db: TenantDb, w: Written): Promise<ImportMark | null> {
  const commandId = await commandIdOf(db, w.typeId, w.id, w.version);
  if (commandId === null) return null;
  const [run] = await db.read((tx) =>
    tx.query<{
      project_id: string;
      run_id: string;
      sets_off: NoiseKind[];
      of_undo: boolean;
      owner_user_id: string;
    }>(
      `select r.project_id::text as project_id, r.id::text as run_id, r.sets_off, w.of_undo,
              p.owner_user_id::text as owner_user_id
         from (
           select run_id, false as of_undo from tenant.intake_writes
            where tenant_id = $1::uuid and command_id = $2::uuid
              and type_id = $3::uuid and record_id = $4::uuid
              and state not in ('open', 'refused')
              and (written_version is null or written_version = $5::int)
           union all
           select run_id, true from tenant.intake_writes
            where tenant_id = $1::uuid and undo_command_id = $2::uuid
              and type_id = $3::uuid and record_id = $4::uuid
         ) w
         join tenant.intake_runs r on r.tenant_id = $1::uuid and r.id = w.run_id
         join tenant.intake_projects p on p.tenant_id = $1::uuid and p.id = r.project_id
        order by w.of_undo
        limit 1`,
      [tx.tenantId, commandId, w.typeId, w.id, w.version],
    ),
  );
  if (!run) return null;
  if (run.of_undo) {
    const write = { commandId, typeId: w.typeId, recordId: w.id, userId: run.owner_user_id };
    const made = await db.read((tx) => versionOfCommand(tx, [write]));
    if (made.get(commandId) !== w.version) return null;
  }
  return { projectId: run.project_id, runId: run.run_id, setsOff: new Set(run.sets_off) };
}

/** True when `kind` must not react to this write: an import made it and its run leaves `kind` out. */
export async function isQuiet(db: TenantDb, w: Written, kind: NoiseKind): Promise<boolean> {
  const mark = await importMarkOf(db, w);
  return mark !== null && !mark.setsOff.has(kind);
}
