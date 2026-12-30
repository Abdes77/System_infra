// A finished load, as design 5.4 of docs/design/part-40-core.md leaves one (TIMPS2S01; autobuild/
// SPEC.md "Where the track starts"): the tests of the undo need one, and no load exists yet. The
// records are written through the record store the caller gives, each with a command id of its own;
// the project, the run, the ledger and the links are plain rows.
//
// It is written from the design and imports nothing of `src/intake/`, so that a mistake there does
// not hide here. It needs a tenant, a store and the owner's id and nothing else, so it works for a
// workspace of `intakeWorkspace()`, for the isolation world and for a tenant of the restore suite.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import type { IntakePlan } from '@erp/intake';
import type { CreateInput, RecordStore } from '@erp/records';
import { asMigrator } from '../settings-module/rows.ts';

/** One write the load makes. */
export interface LoadRow {
  /** The table of the source and the row's own id there. */
  object: string;
  key: string;
  typeId: string;
  /**
   * The record. One that is there is changed; one that is not is created with this id. Left out:
   * the record this row already became, in this load or (its link) in one before, else a new one.
   */
  recordId?: string;
  values: CreateInput['values'];
  /** 1 the row (default), 2 its references to its own object, 3 owner or person field, 4 files. */
  pass?: 1 | 2 | 3 | 4;
}

export interface LoadOf {
  tenantId: string;
  /** Writes the records, and reads them to know their version: it has to see all it writes. */
  store: Pick<RecordStore, 'get' | 'create' | 'update'>;
  /** Whose project it is. */
  ownerId: string;
  /** The project of a load before; left out: a new one. */
  projectId?: string;
  /** What the run wrote with; null for a run that keeps none. */
  plan: IntakePlan | null;
  /** Default 1. */
  planVersion?: number;
  rows: readonly LoadRow[];
  kind?: 'load' | 'people';
  /** What the run may set off; default nothing. */
  setsOff?: readonly ('workflows' | 'notifications' | 'webhooks' | 'integrations' | 'ai')[];
  /** Default 0. */
  finishedDaysAgo?: number;
  /** The run ended before it looked at what it wrote: every row stays `handed`, no link moves. */
  unsettled?: boolean;
}

/** What became of a row, by the answer of the store. */
export interface LoadedRow {
  object: string;
  key: string;
  typeId: string;
  pass: number;
  recordId: string;
  commandId: string;
  /** From 1 in the order of the rows. */
  seq: number;
  /** The version the store answered. */
  version: number;
  action: 'create' | 'update';
}
export interface LoadedRun {
  projectId: string;
  runId: string;
  rows: LoadedRow[];
}

const keyOf = (row: Pick<LoadRow, 'object' | 'key'>): string =>
  JSON.stringify([row.object, row.key]);

/** A new project of `ownerId`, open, whose plan is the one the run writes with. */
async function addProject(load: LoadOf): Promise<string> {
  const id = newId();
  await asMigrator(
    load.tenantId,
    `insert into tenant.intake_projects
       (tenant_id, id, name, owner_user_id, source_kind, options, plan, version)
     values ($1::uuid, $2::uuid, 'Loaded run', $3::uuid, 'files', $4::jsonb, $5::jsonb, $6::int)`,
    [
      load.tenantId,
      id,
      load.ownerId,
      JSON.stringify({ setsOff: load.setsOff ?? [] }),
      load.plan && JSON.stringify(load.plan),
      load.plan ? (load.planVersion ?? 1) : 0,
    ],
  );
  return id;
}

async function addRun(load: LoadOf, projectId: string): Promise<string> {
  const id = newId();
  await asMigrator(
    load.tenantId,
    `insert into tenant.intake_runs
       (tenant_id, id, project_id, kind, state, plan, plan_version, sets_off,
        created_at, started_at, progress_at, finished_at)
     select $1::uuid, $2::uuid, $3::uuid, $4, 'done', $5::jsonb, $6::int, $7::text[], t, t, t, t
       from (select now() - $8::int * interval '1 day' as t) at`,
    [
      load.tenantId,
      id,
      projectId,
      load.kind ?? 'load',
      load.plan && JSON.stringify(load.plan),
      load.plan ? (load.planVersion ?? 1) : null,
      [...(load.setsOff ?? [])],
      load.finishedDaysAgo ?? 0,
    ],
  );
  return id;
}

/** The record the row became in an earlier load of the project. */
async function linkedTo(load: LoadOf, projectId: string, row: LoadRow): Promise<string | null> {
  const [link] = await asMigrator<{ id: string }>(
    load.tenantId,
    `select record_id::text as id from tenant.intake_links
      where tenant_id = $1::uuid and project_id = $2::uuid and source_object = $3
        and source_key = $4 and type_id = $5::uuid`,
    [load.tenantId, projectId, row.object, row.key, row.typeId],
  );
  return link?.id ?? null;
}

/** The end of a written row: the ledger says what the store answered, and the link follows. */
async function settle(
  load: LoadOf,
  at: { projectId: string; runId: string },
  row: LoadedRow,
  values: LoadRow['values'],
): Promise<void> {
  const { tenantId } = load;
  await asMigrator(
    tenantId,
    `update tenant.intake_writes set state = 'written', action = $3, written_version = $4::int
      where tenant_id = $1::uuid and command_id = $2::uuid`,
    [tenantId, row.commandId, row.action, row.version],
  );
  const link = [tenantId, at.projectId, row.object, row.key];
  if (row.pass === 1) {
    // The row itself: the link is made, or tells of the last load; what a person changed
    // meanwhile still shows, because the version only moves to the very next one.
    const hash = createHash('sha256')
      .update(JSON.stringify([at.projectId, values]))
      .digest('hex');
    await asMigrator(
      tenantId,
      `insert into tenant.intake_links as l
         (tenant_id, project_id, source_object, source_key, type_id, record_id, record_version,
          content_hash, source_changed_at, run_id)
       values ($1::uuid, $2::uuid, $3, $4, $5::uuid, $6::uuid, $7::int, $8, now(), $9::uuid)
       on conflict (tenant_id, project_id, source_object, source_key) do update
          set record_version = case when excluded.record_version = l.record_version + 1
                                    then excluded.record_version else l.record_version end,
              content_hash = excluded.content_hash,
              source_changed_at = excluded.source_changed_at, run_id = excluded.run_id
        where l.type_id = excluded.type_id and l.record_id = excluded.record_id`,
      [...link, row.typeId, row.recordId, row.version, hash, at.runId],
    );
    return;
  }
  // A later pass adds to the record of a row that has its link.
  await asMigrator(
    tenantId,
    `update tenant.intake_links set record_version = $7::int
      where tenant_id = $1::uuid and project_id = $2::uuid and source_object = $3
        and source_key = $4 and type_id = $5::uuid and record_id = $6::uuid
        and record_version = $7::int - 1`,
    [...link, row.typeId, row.recordId, row.version],
  );
}

/** Makes the run and all it wrote, row by row in the order given; see the top of this file. */
export async function loadedRun(load: LoadOf): Promise<LoadedRun> {
  const { tenantId, store } = load;
  const projectId = load.projectId ?? (await addProject(load));
  const runId = await addRun(load, projectId);
  // Where a row stood in staging: the later passes name the place of the row they add to.
  const places = new Map<string, Map<string, number>>();
  for (const { object, key } of load.rows) {
    const keys = places.get(object) ?? new Map<string, number>();
    places.set(object, keys.set(key, keys.get(key) ?? keys.size + 1));
  }
  const objects = [...places.keys()];
  const became = new Map<string, string>();
  // Runs of kind `people` write without an import. One a pass, gone since: over, whatever it did.
  const importOf = new Map<number, { id: string; lines: number }>();
  const rows: LoadedRow[] = [];
  for (const [i, given] of load.rows.entries()) {
    const { object, key, typeId, values, pass = 1 } = given;
    const recordId =
      given.recordId ??
      became.get(keyOf(given)) ??
      (await linkedTo(load, projectId, given)) ??
      newId();
    became.set(keyOf(given), recordId);
    const commandId = newId();
    const handed = pass > 2 ? null : (importOf.get(pass) ?? { id: newId(), lines: 0 });
    if (handed) importOf.set(pass, { ...handed, lines: handed.lines + 1 });
    // The ledger first, as a load hands a row over: the mark of the write needs it.
    await asMigrator(
      tenantId,
      `insert into tenant.intake_writes
         (tenant_id, command_id, run_id, seq, import_id, line, object_no, row_no, pass, type_id,
          record_id, source_object, source_key, state)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6::int, $7::int, $8::int, $9::int,
               $10::uuid, $11::uuid, $12, $13, 'handed')`,
      [
        ...[tenantId, commandId, runId, i + 1, handed?.id ?? null, handed?.lines ?? null],
        objects.indexOf(object) + 1,
        places.get(object)?.get(key),
        ...[pass, typeId, recordId, object, key],
      ],
    );
    const before = await store.get(typeId, recordId);
    const { version } = before
      ? await store.update(typeId, recordId, {
          expectedVersion: before.version,
          values,
          commandId,
        })
      : await store.create(typeId, { id: recordId, values, commandId });
    const action = before ? 'update' : 'create';
    const row = { object, key, typeId, pass, recordId, commandId, seq: i + 1, version, action };
    rows.push(row as LoadedRow);
    if (!load.unsettled) await settle(load, { projectId, runId }, row as LoadedRow, values);
  }
  return { projectId, runId, rows };
}
