// The look for the files of an archived month before the month leaves the database: a run becomes
// `copied` (`archive.ts`), and `finishArchiveRuns` of `packages/db/src/archive-drop.ts` drops its
// part, only after every tenant's registered file was found in the ops store with its registered
// size. The hash is not compared: neither store gives it without reading the whole file.
//
// A file that is not there, or has another size, is a fault of the run; a store that cannot be
// asked is none: the look throws and the run waits. A missing file is therefore asked for a second
// time in a way that tells a bucket or folder that is not there from a file that is not there.
import { stat } from 'node:fs/promises';
import type { ArchivedMonth, ArchiveFault, LookAtArchive, PlatformQuery } from '@erp/db';
import { isRetainedKeyOf, type OpsStore, OpsStoreError, opsStore } from './ops-store.ts';

/** Files asked for at the same time. */
const LOOK_AT_ONCE = 16;
/** Faults the sentence names; it counts the others. */
const NAMED_FAULTS = 3;

/** What the registry says of one tenant's month: its files with the run's rows, not removed. */
interface RegisteredMonth {
  tenantId: string;
  rows: number;
  files: { key: string; bytes: number }[];
  /**
   * Its file was removed because its years were over, and staff gave it no more since: nothing is
   * looked for.
   */
  expired: boolean;
}

/**
 * The registered files of the tenants of `expected` for the month, by tenant id. A file with another number of
 * rows is of another copy and says nothing of this one.
 */
export async function registeredMonths(
  query: PlatformQuery,
  month: ArchivedMonth,
): Promise<RegisteredMonth[]> {
  const rows = await query(
    `select e.key as tenant_id, e.value::bigint as rows, a.object_key as key, a.bytes,
            a.removed_at is null as live,
            a.expires_at < a.removed_at
              and coalesce(a.period_to + make_interval(years => k.audit_keep_years) < now(), true)
              as expired
       from jsonb_each_text($1::text::jsonb) e
       left join platform.retained_archives a
         on a.tenant_id = e.key::uuid and a.kind = 'audit' and a.source = 'archive'
        and a.period_from = $2::timestamptz and a.period_to = $3::timestamptz
        and a.rows = e.value::bigint
       left join platform.tenant_retention k on k.tenant_id = e.key::uuid
      order by e.key::uuid, a.object_key`,
    [JSON.stringify(month.expected), month.periodFrom, month.periodTo],
  );
  const months = new Map<string, RegisteredMonth>();
  for (const row of rows) {
    const tenantId = String(row.tenant_id);
    const found = months.get(tenantId) ?? {
      tenantId,
      rows: Number(row.rows),
      files: [],
      expired: false,
    };
    months.set(tenantId, found);
    if (row.key === null) continue;
    if (row.live === true) found.files.push({ key: String(row.key), bytes: Number(row.bytes) });
    else if (row.expired === true) found.expired = true;
  }
  return [...months.values()];
}

/** The size of a file; null when the store was reached and has none; throws when it was not. */
async function sizeOf(store: OpsStore, key: string): Promise<number | null> {
  const found = await store.stat(key);
  if (found) return found.size;
  // S3 answers `HEAD` alike for a missing file and a missing bucket; `GET` names the bucket.
  if (store.kind === 's3') {
    return (await store.readRange(key, 0, 1)) ? ((await store.stat(key))?.size ?? null) : null;
  }
  try {
    await stat(store.dir);
  } catch {
    throw new OpsStoreError('store_failed', 'the folder of the ops store is not there');
  }
  return null;
}

/** Looks for every file of `months`; null when all were found whole. */
export async function faultOf(
  store: OpsStore,
  months: readonly RegisteredMonth[],
): Promise<ArchiveFault | null> {
  const faults: ArchiveFault[] = [];
  const files: { tenantId: string; key: string; bytes: number }[] = [];
  for (const m of months) {
    if (m.files.length === 0 && !m.expired) {
      faults.push({
        code: 'archive_file_missing',
        detail: `no file with the ${m.rows} rows of tenant ${m.tenantId} is registered`,
      });
    }
    for (const f of m.files) files.push({ tenantId: m.tenantId, ...f });
  }
  for (let i = 0; i < files.length; i += LOOK_AT_ONCE) {
    const found = await Promise.all(
      files.slice(i, i + LOOK_AT_ONCE).map(async (f) => ({
        ...f,
        // A key of another shape is nobody's file: nothing can have been written there.
        size: isRetainedKeyOf(f.key, f.tenantId) ? await sizeOf(store, f.key) : null,
      })),
    );
    for (const f of found) {
      if (f.size === null) {
        faults.push({
          code: 'archive_file_missing',
          detail: `${f.key} is not in the ops store`,
        });
      } else if (f.size !== f.bytes) {
        faults.push({
          code: 'archive_file_size',
          detail: `${f.key} has ${f.size} bytes in the ops store, ${f.bytes} are registered`,
        });
      }
    }
  }
  if (faults.length === 0) return null;
  const named = faults.slice(0, NAMED_FAULTS).map((f) => f.detail);
  if (faults.length > NAMED_FAULTS) named.push(`and ${faults.length - NAMED_FAULTS} more`);
  return {
    code: faults.some((f) => f.code === 'archive_file_missing')
      ? 'archive_file_missing'
      : 'archive_file_size',
    detail: named.join('; '),
  };
}

/**
 * The look `finishArchiveRuns` is handed (`pnpm db:parts`), in `store`, else in the ops store of the
 * process.
 */
export function archiveLook(store?: OpsStore): LookAtArchive {
  return async (month, query) => {
    const at = store ?? opsStore();
    if (!at) throw new OpsStoreError('store_failed', 'production needs OPS_S3_BUCKET');
    return faultOf(at, await registeredMonths(query, month));
  };
}
