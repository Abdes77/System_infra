// Which rows the vendor called deleted (autobuild/SPEC.md Q40.340). Of a row and a deletion of one id
// in one run the later one counts: the ids are kept as pages of the kind `deleted` in
// `tenant.intake_source_info`, an id once, and a row that comes takes its id out again. Nothing is
// deleted here; whoever asks (`goneOf`, TIMPD) is told nothing until the object was read to its end.
//
// A source may name one id a page, so small pages are put together: the pages of a run stay few
// enough to go in one commit when its object is started again.
import type { TenantReadTx, TenantWriteTx } from '@erp/db';
import type { Cell } from '@erp/intake';
import { addSourceInfo, rowBytes } from '../stage.ts';
import { isSwept, READ_MAX, stateOf } from './state.ts';

/** The object of a run that is read. */
export interface GoneAt {
  projectId: string;
  runId: string;
  object: string;
}

/** The most ids one page takes up; a page of the vendor holds no more either. */
const PAGE_IDS = 1_000;
/** With one of these nobody is said to be gone: the read may not have seen who is there. */
const IN_DOUBT = ['too_many_folders', 'deleted_not_kept', 'list_may_be_short'];

/** The pages of the run for the object; its parameters are `$1` to `$4`. */
const OWN = `s.tenant_id = $1::uuid and s.project_id = $2::uuid and s.run_id = $3::uuid
  and s.kind = 'deleted' and s.object = $4`;
const ownOf = (tx: TenantReadTx | TenantWriteTx, { projectId, runId, object }: GoneAt) => [
  tx.tenantId,
  projectId,
  runId,
  object,
];

/**
 * Keeps the ids the vendor calls deleted on page `seq`, in the commit of that page. `kept`: how many
 * were not known yet and are kept now. `full`: with them there are more than `READ_MAX.gone`, and the
 * rest is not kept.
 */
export async function noteGone(
  tx: TenantWriteTx,
  at: GoneAt & { seq: number },
  ids: readonly string[],
): Promise<{ kept: number; full: boolean }> {
  const given = [...new Set(ids)];
  if (given.length === 0) return { kept: 0, full: false };
  const [held] = await tx.query<{ n: number; known: string[] }>(
    `select (select coalesce(sum(jsonb_array_length(s.items)), 0)::int
               from tenant.intake_source_info s where ${OWN}) as n,
            array(select i.id from tenant.intake_source_info s
                   cross join lateral jsonb_array_elements_text(s.items) as i(id)
                    join unnest($5::text[]) as g(id) on g.id = i.id
                   where ${OWN}) as known`,
    [...ownOf(tx, at), given],
  );
  const { n = 0, known = [] } = held ?? {};
  const old = new Set(known);
  const fresh = given.filter((id) => !old.has(id));
  const fits = fresh.slice(0, Math.max(0, READ_MAX.gone - n));
  if (fits.length > 0) {
    const [last] = await tx.query<{ seq: number; items: string[] }>(
      `select s.seq, s.items from tenant.intake_source_info s where ${OWN}
        order by s.seq desc limit 1`,
      ownOf(tx, at),
    );
    const joins = last !== undefined && last.items.length + fits.length <= PAGE_IDS;
    await addSourceInfo(tx, {
      projectId: at.projectId,
      runId: at.runId,
      kind: 'deleted',
      object: at.object,
      seq: joins ? last.seq : at.seq,
      items: joins ? [...last.items, ...fits] : fits,
    });
  }
  return { kept: fits.length, full: fits.length < fresh.length };
}

/** Takes the ids that came as rows out of those kept as gone; how many were among them. */
export async function notGone(
  tx: TenantWriteTx,
  at: GoneAt,
  ids: readonly string[],
): Promise<number> {
  const pages = await tx.query<{ n: number }>(
    // Once over all pages: inlined into the update it would run again for each of them.
    `with hit as materialized (
       select s.seq, count(g.id)::int as n,
              coalesce(jsonb_agg(i.id) filter (where g.id is null), '[]') as rest
         from tenant.intake_source_info s
        cross join lateral jsonb_array_elements_text(s.items) as i(id)
         left join (select distinct u.id from unnest($5::text[]) as u(id)) g on g.id = i.id
        where ${OWN}
        group by s.seq having count(g.id) > 0)
     update tenant.intake_source_info s set items = hit.rest
       from hit where ${OWN} and s.seq = hit.seq
     returning hit.n`,
    [...ownOf(tx, at), ids],
  );
  return pages.reduce((sum, { n }) => sum + n, 0);
}

/** Takes the rows with these ids out of the table that is being staged; how many there were. */
export async function unstage(
  tx: TenantWriteTx,
  { projectId, object }: Pick<GoneAt, 'projectId' | 'object'>,
  ids: readonly string[],
): Promise<number> {
  const rows = await tx.query<{ cells: Cell[] }>(
    `delete from tenant.intake_rows r using tenant.intake_objects o
      where o.tenant_id = $1::uuid and o.project_id = $2::uuid and o.object_key = $3
        and r.tenant_id = $1::uuid and r.project_id = $2::uuid and r.object_no = o.object_no
        and r.read_id = any($4::text[])
      returning r.cells`,
    [tx.tenantId, projectId, object, ids],
  );
  if (rows.length === 0) return 0;
  await tx.query(
    `update tenant.intake_objects set rows = rows - $4::int, bytes = bytes - $5::bigint
      where tenant_id = $1::uuid and project_id = $2::uuid and object_key = $3`,
    // A connected source gives no places, so a row is as large as its cells.
    [tx.tenantId, projectId, object, rows.length, rows.reduce((n, r) => n + rowBytes(r.cells), 0)],
  );
  return rows.length;
}

/** Forgets what the run kept as gone for these objects, in the commit that starts them again. */
export async function forgetGone(
  tx: TenantWriteTx,
  { projectId, runId }: Pick<GoneAt, 'projectId' | 'runId'>,
  objects: readonly string[],
): Promise<void> {
  await tx.query(
    `delete from tenant.intake_source_info
      where tenant_id = $1::uuid and project_id = $2::uuid and run_id = $3::uuid
        and kind = 'deleted' and object = any($4::text[])`,
    [tx.tenantId, projectId, runId, objects],
  );
}

/**
 * The ids of `object` that are gone at the vendor, as far as the run knows. Null: it says nothing,
 * for the object was not read to its end, or the read has a notice that leaves a doubt, or its pages
 * are not all there any more (a later run writes over them).
 */
export async function goneOf(
  tx: TenantReadTx | TenantWriteTx,
  runId: string,
  object: string,
): Promise<ReadonlySet<string> | null> {
  const [run] = await tx.query<{
    projectId: string;
    progress: Parameters<typeof stateOf>[0];
    cursor: Parameters<typeof stateOf>[1];
  }>(
    `select project_id::text as "projectId", progress, cursor from tenant.intake_runs
      where tenant_id = $1::uuid and id = $2::uuid and kind in ('collect', 'changes')`,
    [tx.tenantId, runId],
  );
  if (run === undefined || isSwept(run.progress, run.cursor)) return null;
  const told = stateOf(run.progress, run.cursor).progress.objects[object];
  if (told?.state !== 'done') return null;
  if (IN_DOUBT.some((code) => Object.hasOwn(told.notices, code))) return null;
  const ids = await tx.query<{ id: string }>(
    `select i.id from tenant.intake_source_info s
      cross join lateral jsonb_array_elements_text(s.items) as i(id) where ${OWN}`,
    ownOf(tx, { projectId: run.projectId, runId, object }),
  );
  return ids.length === told.gone ? new Set(ids.map(({ id }) => id)) : null;
}
