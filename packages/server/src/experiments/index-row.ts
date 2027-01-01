// The index row of a tenant's test (design part 43): the signpost on the platform side by which
// staff find the test, codes only (`platform.experiment_index`). It is written after a move was
// committed, in another database and so in no transaction with it: a move stands without its row,
// and `resendIndexRows` writes what is missing or behind. The platform keeps the row with the
// higher `rev`, so writing one twice or late does no harm.
import { platformApi, type TenantDb } from '@erp/db';
import { reportableError, throttledReport } from '@erp/jobs';
import { reportError } from '../middleware/report.ts';
import type { TestRow } from './row.ts';

/** What the row says about a test. */
type IndexedTest = Pick<TestRow, 'id' | 'kind' | 'state' | 'outcome' | 'rev'>;

const CODE = /^[A-Z0-9_]{1,40}$/;

/** The code of a failed call, or `unknown`: what a report may say of an error. */
export function codeOf(error: unknown): string {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' && CODE.test(code) ? code : 'unknown';
}

/** Reports a row that was not written, by ids and a code: the error's own message stays here. */
function reportUnwritten(db: TenantDb, testId: string, error: unknown, requestId: string): void {
  const code = codeOf(error);
  throttledReport(
    reportError,
    `experiments.index:${code}`,
    reportableError(
      error,
      `experiments: the index row of the test ${testId} of the tenant ${db.tenantId} was not written (${code})`,
    ),
    { requestId },
  );
}

async function put(db: TenantDb, test: IndexedTest): Promise<void> {
  const { id, kind, state, outcome, rev } = test;
  await platformApi().experiment_index_put(db.tenantId, id, kind, state, outcome, rev);
}

/** Writes the index row of a test whose move is committed. A failure is reported, never thrown. */
export async function putIndexRow(
  db: TenantDb,
  test: IndexedTest,
  requestId: string,
): Promise<void> {
  try {
    await put(db, test);
  } catch (error) {
    reportUnwritten(db, test.id, error, requestId);
  }
}

/**
 * Writes the index rows of the open tests and of those changed since `since` (`updated_at`, the time
 * their last move was given), in the order of their ids: at most `limit`, after the test `after`.
 * `sent` is how many the platform took or already had; `next` is the `after` of the next page, null
 * on the last. A row that is refused because the index holds the test under another tenant is
 * reported and left out; any other failure is thrown, because every further row would meet it too.
 * When `signal` ends no further row is sent; the caller, who knows its signal, sees a cut page.
 */
export async function resendIndexRows(
  db: TenantDb,
  {
    since,
    limit,
    after,
    signal,
  }: { since: Date; limit: number; after?: string; signal?: AbortSignal },
): Promise<{ sent: number; next: string | null }> {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError('resendIndexRows: the limit must be a whole number from 1');
  }
  const rows = await db.read((tx) =>
    tx.query<IndexedTest>(
      `select id, kind, state, outcome, rev from tenant.experiments
        where tenant_id = $1::uuid
          and (state in ('running', 'waits', 'watching') or updated_at >= $2::timestamptz)
          and ($3::uuid is null or id > $3::uuid)
        order by id
        limit $4::int`,
      [db.tenantId, since.toISOString(), after ?? null, limit + 1],
    ),
  );
  const page = rows.slice(0, limit);
  let sent = 0;
  for (const test of page) {
    if (signal?.aborted) break;
    try {
      await put(db, test);
      sent += 1;
    } catch (error) {
      if (codeOf(error) !== 'TEST_TAKEN') throw error;
      reportUnwritten(db, test.id, error, 'experiments.index');
    }
  }
  return { sent, next: rows.length > limit ? (page.at(-1)?.id ?? null) : null };
}
