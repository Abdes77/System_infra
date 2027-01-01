// The open tests, as every process knows them (design part 43, 7.3): one read of the database per
// process and 10 seconds, for the platform and for each tenant (kept.ts).
import { type ExperimentRow, platformApi, type TenantDb } from '@erp/db';
import type { OpenTest } from '@erp/experiments';
import { type Kept, keptReads, type ReadOpts, seamOf } from './kept.ts';
import { openTestOf, TEST_COLUMNS, testRowOf } from './row.ts';

/** `readAt`: when the read of this list began; ISO, UTC. The list and all it holds are frozen. */
export type OpenTests = Kept<readonly OpenTest[]>;

/** An open test of the platform; its goals are no part of an `OpenTest`. */
const platformTestOf = ({ goals: _, ...row }: ExperimentRow): OpenTest => ({
  ...row,
  scope: 'platform',
});

/** The two reads; a test may put others in their place. */
interface Reads {
  platform(): Promise<readonly OpenTest[]>;
  tenant(db: TenantDb): Promise<readonly OpenTest[]>;
}
const seam = seamOf<Reads>({
  platform: async () => (await platformApi().experiments_open()).map(platformTestOf),
  tenant: (db) =>
    db.read(async (tx) => {
      const rows = await tx.query(
        `select ${TEST_COLUMNS} from tenant.experiments
          where tenant_id = $1::uuid and state in ('running', 'waits', 'watching')
          order by id`,
        [db.tenantId],
      );
      return rows.flatMap((row) => openTestOf(testRowOf(row), 'tenant') ?? []);
    }),
});

const PLATFORM = 'platform';
const platform = keptReads<readonly OpenTest[]>();
/** By tenant id, in lower case. */
const tenants = keptReads<readonly OpenTest[]>();

/**
 * The open tests of the platform, at most 10 seconds old in this process. `fresh` answers a list whose
 * read began after the call, and throws when that read fails; those who wait for it share it. Without
 * `fresh` a failed read answers the list before it, which its `readAt` shows, and the next call reads
 * again; only without such a list the failure is thrown.
 */
export function openTests(opts: ReadOpts = {}): Promise<OpenTests> {
  const source = {
    name: 'experiments.open:platform',
    what: 'the open tests of the platform were',
    read: async () => [...(await seam.reads.platform())],
  };
  return platform(PLATFORM, source, opts);
}

/** One open test of the platform as `openTests` answers it; null when it is not open. */
export async function openTest(
  id: string,
  opts: ReadOpts = {},
): Promise<(OpenTest & { readonly readAt: string }) | null> {
  const list = await openTests(opts);
  const test = list.find((t) => t.id === id.toLowerCase());
  return test ? Object.freeze({ ...test, readAt: list.readAt }) : null;
}

/** The open tests of the tenant of `db`, kept and answered as `openTests` does it. */
export function openTenantTests(db: TenantDb, opts: ReadOpts = {}): Promise<OpenTests> {
  const source = {
    name: 'experiments.open:tenant',
    what: `the open tests of the tenant ${db.tenantId} were`,
    read: async () => [...(await seam.reads.tenant(db))],
  };
  return tenants(db.tenantId.toLowerCase(), source, opts);
}

/**
 * Forgets the open tests of the platform, or of one tenant: whoever asks this process from now on
 * hears what the rows say after this call, also when a read is still under way.
 */
export function forgetOpenTests(tenantId?: string): void {
  if (tenantId === undefined) platform.forget(PLATFORM);
  else tenants.forget(tenantId.toLowerCase());
}

/** Test seam: replaces the clock or a read, and forgets all that is kept, now and at the undo. */
export const openSeamForTests = seam.replace;
