// What stays of a record's person when the record is deleted (autobuild/SPEC.md Q41.1609): its origins
// go, and its receipts forget the person but stay. Without the receipt the next overlapping read of
// the platform would bring the person back. The tenant is the transaction's, so ids of another
// tenant name nothing here.
import { type Change, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { lockRecord } from './store.ts';

/** What was cleaned: how many origins were deleted and how many receipts changed. */
export interface Erased {
  origins: number;
  receipts: number;
}

/**
 * A receipt that is not at its end is judged by whose record it names, and by its state only as far
 * as that, because a stop after the record was made can leave it in any of the three:
 * - an old record was found for it (`matched`): the lead has no record any more, so it looks for one
 *   again and keeps its answers for that;
 * - the record was made for it: it ends, or its repeat would make the person anew.
 */
const OPEN = `state in ('new', 'waiting', 'writing')`;
const LOOKS_AGAIN = `(${OPEN} and matched is true)`;
const ENDS = `(${OPEN} and matched is not true)`;

/**
 * Deletes the origins of a record and takes its person out of its receipts, in the caller's
 * transaction. `now` is ISO text in UTC. Doing it again changes nothing.
 *
 * The receipts come first: their rows are what the job that writes a lead locks, and it writes its
 * origin while it holds one. They are locked in the order of their ids, so that two transactions
 * that forget the same record do not block each other. A receipt that is being written keeps its
 * `person_keys` when it looks again, because they keep a second lead of the same person waiting
 * until this one is written.
 */
export async function eraseOrigins(
  tx: TenantWriteTx,
  typeId: string,
  recordId: string,
  now: string,
): Promise<Erased> {
  const ids = [tx.tenantId, typeId.toLowerCase(), recordId.toLowerCase()] as const;
  await tx.query(
    `select 1 from tenant.ads_lead_receipts
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
      order by id for update`,
    [...ids],
  );
  const receipts = await tx.query(
    `update tenant.ads_lead_receipts set
        record_id = null,
        left_box = null,
        fields_box = case when ${LOOKS_AGAIN} then fields_box end,
        click_id = case when ${LOOKS_AGAIN} then click_id end,
        person_keys = case when ${LOOKS_AGAIN} and state = 'writing' then person_keys end,
        matched = case when ${LOOKS_AGAIN} then null else matched end,
        command_id = case when ${LOOKS_AGAIN} then null else command_id end,
        wait_reason = case when ${ENDS} then null else wait_reason end,
        error_code = case when ${ENDS} then null else error_code end,
        done_at = case when ${ENDS} then $4::timestamptz else done_at end,
        state = case when ${ENDS} then 'done' else state end,
        updated_at = $4::timestamptz
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
      returning 1`,
    [...ids, now],
  );
  await lockRecord(tx, ids[1], ids[2]);
  const origins = await tx.query(
    `delete from tenant.record_origins
      where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid
      returning 1`,
    [...ids],
  );
  return { origins: origins.length, receipts: receipts.length };
}

export interface CleanInput {
  typeId: string;
  recordId: string;
  now: string;
  actor: Change<unknown>['actor'];
  /** How the change is committed; default `commitChange(db, …)`. */
  commit?: <T>(change: Change<T>) => Promise<T>;
}

/**
 * `eraseOrigins` as one change of its own. Most records have no origin and no receipt: for them it
 * writes nothing at all. The look waits for an origin that is being written (`lockRecord`).
 */
export async function cleanRecord(db: TenantDb, input: CleanInput): Promise<Erased> {
  const typeId = input.typeId.toLowerCase();
  const recordId = input.recordId.toLowerCase();
  const [found] = await db.read(async (tx) => {
    await lockRecord(tx, typeId, recordId);
    return tx.query<{ any: boolean }>(
      `select exists (select 1 from tenant.record_origins
                       where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid)
           or exists (select 1 from tenant.ads_lead_receipts
                       where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid)
           as any`,
      [tx.tenantId, typeId, recordId],
    );
  });
  if (!found?.any) return { origins: 0, receipts: 0 };
  const commit = input.commit ?? (<T>(change: Change<T>) => commitChange(db, change));
  return commit<Erased>({
    actor: input.actor,
    action: 'origins.clean',
    object: { kind: 'record', id: recordId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => eraseOrigins(tx, typeId, recordId, input.now),
    audit: (erased) => ({ typeId, ...erased }),
    events: (erased) => [{ topic: 'origins.cleaned', payload: { typeId, recordId, ...erased } }],
  });
}
