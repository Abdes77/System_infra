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
//     its version is the write's, or null while the run has not settled it, and what a batch of new
//     rows handed over makes version 1 and no other; a delete is never the write of such a row, for
//     an import only creates and changes;
//   - as `undo_command_id`, the id undo claims for the same record, nothing more is asked of the
//     row: the ledger commits it before undo writes and keeps no version of that write;
//   - by either id, the record's history has the last word (TIMPS1-F3): the write is the first one
//     of the record that the project's owner made with the id. An import, and undo, write once and
//     as that person. So a row that never got its version makes neither a later use of its id quiet,
//     after the command log forgot it, nor a write of somebody else.
//
// A job on `record.*` that makes noise asks `isQuiet` first thing, before it writes a row, and ends
// without a commit when it is true. Bookkeeping (formulas, links, search, counts) never asks.
import type { TenantDb } from '@erp/db';
import { commandIdOf, versionOfCommand, writtenBy } from '@erp/records';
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
export interface Written {
  typeId: string;
  id: string;
  version: number;
}

/**
 * The mark of the write that made this version, or null for a write no import made. Two reads by
 * index, one or two of the history more when the ledger holds the id, and no value of the record.
 * The two ways to stand in the ledger are two index scans under one `union all`: an `or` over both
 * columns would be free to read the whole ledger.
 */
export async function importMarkOf(db: TenantDb, w: Written): Promise<ImportMark | null> {
  const commandId = await commandIdOf(db, w.typeId, w.id, w.version);
  if (commandId === null) return null;
  return db.read(async (tx) => {
    const [run] = await tx.query<{
      project_id: string;
      run_id: string;
      sets_off: NoiseKind[];
      owner: string;
      undo: boolean;
    }>(
      `select r.project_id::text as project_id, r.id::text as run_id, r.sets_off,
              p.owner_user_id::text as owner, w.undo
         from (
           select w.run_id, false as undo from tenant.intake_writes w
             left join tenant.imports i on i.tenant_id = $1::uuid and i.id = w.import_id
            where w.tenant_id = $1::uuid and w.command_id = $2::uuid
              and w.type_id = $3::uuid and w.record_id = $4::uuid
              and w.state not in ('open', 'refused')
              and (w.written_version is null or w.written_version = $5::int)
              and (i.mode is distinct from 'create' or $5::int = 1)
           union all
           select run_id, true as undo from tenant.intake_writes
            where tenant_id = $1::uuid and undo_command_id = $2::uuid
              and type_id = $3::uuid and record_id = $4::uuid
         ) w
         join tenant.intake_runs r on r.tenant_id = $1::uuid and r.id = w.run_id
         join tenant.intake_projects p on p.tenant_id = $1::uuid and p.id = r.project_id
        limit 1`,
      [tx.tenantId, commandId, w.typeId, w.id, w.version],
    );
    if (!run) return null;
    const claimed = await versionOfCommand(tx, [
      { commandId, typeId: w.typeId, recordId: w.id, userId: run.owner },
    ]);
    if (claimed.get(commandId) !== w.version) return null;
    if (!run.undo) {
      // The history again, for what the write did: `writtenBy` leaves a removal out.
      const write = { recordId: w.id, commandId };
      const made = await writtenBy({ read: (fn) => fn(tx) }, w.typeId, [write]);
      if (made.get(commandId)?.version !== w.version) return null;
    }
    return { projectId: run.project_id, runId: run.run_id, setsOff: new Set(run.sets_off) };
  });
}

/** True when `kind` must not react to this write: an import made it and its run leaves `kind` out. */
export async function isQuiet(db: TenantDb, w: Written, kind: NoiseKind): Promise<boolean> {
  const mark = await importMarkOf(db, w);
  return mark !== null && !mark.setsOff.has(kind);
}
