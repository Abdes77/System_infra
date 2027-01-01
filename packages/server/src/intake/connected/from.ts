// From where a read of changes asks, object by object (autobuild/SPEC.md Q40.340): the one place that
// says so, and the one TIMPD replaces when a watch keeps the marks.
import type { JsonObject, TenantDb } from '@erp/db';
import type { IntakeProject, IntakeRun } from '../store.ts';
import { type Since, sinceOf } from './state.ts';

/** `whole`: every row is asked for. `changed`: what changed from `since` on. */
export type Mode = 'whole' | 'changed';

interface EarlierRun {
  id: string;
  progress: JsonObject;
  /** The sweep cut it down to its marks (`isSwept` of state.ts): nothing says what else it read. */
  swept: boolean;
  /** The objects it read to their end. */
  done: string[];
}

/**
 * How each object of `run` is read. A run of the kind `changes` goes on from the newest run that is
 * done and read the object to its end, and only for the same account at the vendor, by its id: where
 * that run kept nothing for the object the read is whole, whatever an older one kept. A swept run is
 * the last one that is asked, since it no longer says which objects it read without keeping a mark.
 */
export async function readFrom(
  db: TenantDb,
  project: IntakeProject,
  run: IntakeRun,
): Promise<ReadonlyMap<string, { mode: Mode; since: Since | null }>> {
  const account = project.sourceConfig?.account?.id ?? null;
  return db.read(async (tx) => {
    const [own] = await tx.query<{ order: string[] | null }>(
      `select progress->'order' as order from tenant.intake_runs
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, run.id],
    );
    const order = own?.order ?? [];
    const found = new Map<string, Since | null>();
    let after = run.kind === 'changes' && account !== null ? run.id : null;
    while (after !== null && found.size < order.length) {
      const [earlier]: EarlierRun[] = await tx.query<EarlierRun & JsonObject>(
        `select id::text as id, progress, not progress ? 'v' as swept,
                array(select o.key from jsonb_each(progress->'objects') o
                       where o.value->>'state' = 'done') as done
           from tenant.intake_runs
          where tenant_id = $1::uuid and project_id = $2::uuid
            and kind in ('collect', 'changes') and state = 'done'
            and (created_at, id) < (select r.created_at, r.id from tenant.intake_runs r
                                     where r.tenant_id = $1::uuid and r.id = $3::uuid)
          order by created_at desc, id desc limit 1`,
        [tx.tenantId, project.id, after],
      );
      if (earlier === undefined) break;
      for (const object of order) {
        if (found.has(object) || !(earlier.swept || earlier.done.includes(object))) continue;
        const since = sinceOf(earlier.progress, object);
        // Ids of two accounts are the same numbers, and a mark is of one of them.
        found.set(object, since?.account === account ? since : null);
      }
      after = earlier.swept ? null : earlier.id;
    }
    return new Map(
      order.map((object) => {
        const since = found.get(object) ?? null;
        return [object, { mode: since === null ? 'whole' : 'changed', since }];
      }),
    );
  });
}
