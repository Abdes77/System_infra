// The workspace's storage limit (`storage.bytes`) for files from outside (TINB4S08g): an attachment
// that comes with a message, and a website visitor's upload. Nobody who sends one can be shown a
// limit, so a refusal says yes or no here and nothing more: the visitor gets the widget's one
// refusal, and a message is stored, assessed and answered without its file, with the note every file
// that could not be stored has. Records are another matter: no customer's message or lead is refused
// for a full `records.count` (docs/DECISIONS.md, TINB4S08g).
//
// `storageLeft` decides, so without a limit, and where the limits only observe, there is room. The
// limits are the ones a member's own upload is asked by: those of the runtime row with the billing
// state applied (`tenantAllowance`), because the storage limit of a trial is in its offer only.
import { platformApi, type TenantDb, type TenantRuntime, type TenantWriteTx } from '@erp/db';
import { storageLeft } from '../kept-files/storage.ts';
import { limitsMode } from '../limits/mode.ts';
import { quotaLimit, STORAGE_BYTES } from '../limits/quota.ts';
import { tenantAllowance } from '../middleware/allowance.ts';
import type { UsageCounters } from '../usage.ts';
import { lockAll } from './leads-resolve.ts';

/** What a workspace's limits are worked out from: its runtime row. */
export type WorkspaceRow = Pick<TenantRuntime, 'features' | 'limits'>;

async function limitsOf(tenantId: string): Promise<Record<string, number>> {
  const runtime = await platformApi().tenant_runtime(tenantId);
  return runtime === null ? {} : (await tenantAllowance(tenantId, runtime)).limits;
}

/**
 * Asks, for the files of one run of a job, whether the workspace of `db` has room for one of `bytes`
 * bytes. A job's context has no limits, so they are read at the first question and never for a
 * message without a file. Each question reads the stored sum again, so a file kept just before
 * counts. It reserves nothing: runs at the same moment can see the same room.
 */
export function inboundRoom(db: TenantDb): (bytes: number) => Promise<boolean> {
  let limits: Promise<Record<string, number>> | undefined;
  return async (bytes) => {
    limits ??= limitsOf(db.tenantId);
    const refusal = await storageLeft({ tenantId: db.tenantId, limits: await limits }, db, bytes);
    return refusal === null;
  };
}

/** The limits a visitor's upload is asked by, from the runtime row the widget's service read. */
export const visitorLimits = async (tenantId: string, row: WorkspaceRow) =>
  (await tenantAllowance(tenantId, row)).limits;

/**
 * Whether a visitor may start an upload of `bytes` bytes, asked inside the change that writes its
 * row, before the row. The stored sum leaves out an upload that was not sent yet, so all of them of
 * all visitors are added, and a lock of the workspace lets one start at a time ask and write: visitors
 * never pass the limit together. It is held to the end of the change; without a limit, and where the
 * limits only observe, it is not taken. What they observe is added to `usage`, for the caller to write
 * after the change: written here it would be waited for on a second connection with this one held.
 */
export async function visitorRoom(
  tx: TenantWriteTx,
  limits: Readonly<Record<string, number>>,
  bytes: number,
  usage: UsageCounters,
): Promise<boolean> {
  if (quotaLimit(limits, STORAGE_BYTES.key) === null) return true;
  const { tenantId } = tx;
  if (limitsMode(limits) === 'enforce') await lockAll(tx, [`inbox.widget.upload:${tenantId}`]);
  const [unsent] = await tx.query<{ bytes: string | number }>(
    `select coalesce(sum(size), 0)::bigint as bytes from tenant.file_objects
      where tenant_id = $1::uuid and kind = 'attachment' and uploaded_by is null
        and status = 'uploading' and deleted_at is null`,
    [tenantId],
  );
  // The sum is read in this change, for the same reason.
  const here: TenantDb = { tenantId, read: (fn) => fn(tx) };
  const add = bytes + Number(unsent?.bytes ?? 0);
  return (await storageLeft({ tenantId, limits, usage }, here, add)) === null;
}
