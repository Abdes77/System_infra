// The open tests, as every process knows them (design part 43, 7.3): one read of the database per
// process and 10 seconds, for the platform and for each tenant. Every answer carries `readAt`, the
// time its read began, so a caller can see how old it is: the guard gives no challenger by a list
// older than 10 seconds, which is also what a failed read leaves behind.
import { type ExperimentRow, platformApi, type TenantDb } from '@erp/db';
import type { OpenTest, Scope } from '@erp/experiments';
import { reportableError, throttledReport } from '@erp/jobs';
import { freezeDeep } from '../freeze-deep.ts';
import { reportError } from '../middleware/report.ts';
import { codeOf } from './index-row.ts';
import { openTestOf, TEST_COLUMNS, testRowOf } from './row.ts';

/** `readAt`: when the read of this list began; ISO, UTC. The list and all it holds are frozen. */
export type OpenTests = readonly OpenTest[] & { readonly readAt: string };

/** How long a list is answered before it is read again, counted from the begin of its read. */
const KEPT_MS = 10_000;
/** The lists of so many tenants are kept; the one asked for longest ago goes first. */
const MAX_TENANTS = 1_000;

/** An open test of the platform; its goals are no part of an `OpenTest`. */
const platformTestOf = ({ goals: _, ...row }: ExperimentRow): OpenTest => ({
  ...row,
  scope: 'platform',
  // Comes with the applies (track TAB3).
  returnWanted: null,
});

/** What a test may put in the place of the clock and of the two reads. */
interface Seam {
  clock(): number;
  platform(): Promise<readonly OpenTest[]>;
  tenant(db: TenantDb): Promise<readonly OpenTest[]>;
}
const real: Seam = {
  clock: () => Date.now(),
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
};
let seam = real;

interface Read {
  /** Reads count up in the order they began, whatever the clock does. */
  no: number;
  at: number;
}
/** What is kept for the platform, or for one tenant. */
interface Slot {
  kept: (Read & { list: OpenTests }) | null;
  /** The newest read that is still running. */
  running: (Read & { list: Promise<OpenTests> }) | null;
}
/** Whose tests are read, and how. */
interface Source {
  scope: Scope;
  /** For a report. */
  whose: string;
  read(): Promise<readonly OpenTest[]>;
}
const emptySlot = (): Slot => ({ kept: null, running: null });

let platform = emptySlot();
/** By tenant id, the one asked for longest ago first. */
const tenants = new Map<string, Slot>();
let reads = 0;

/** An age below zero means the clock was set back: such a read counts as old. */
function isYoung({ at }: Read): boolean {
  const age = seam.clock() - at;
  return age >= 0 && age < KEPT_MS;
}

/** One report per home and code (at most one in ten minutes): with a database away every read fails. */
function reportFailed(error: unknown, { scope, whose }: Source): void {
  const code = codeOf(error);
  throttledReport(
    reportError,
    `experiments.open:${scope}:${code}`,
    reportableError(error, `experiments: the open tests of ${whose} were not read (${code})`),
    { requestId: 'experiments.open' },
  );
}

/** Begins a read now. Its list is kept, unless one of a read that began later is kept already. */
function begin(slot: Slot, source: Source): NonNullable<Slot['running']> {
  reads += 1;
  const no = reads;
  const at = seam.clock();
  const run = async (): Promise<OpenTests> => {
    try {
      const tests = [...(await source.read())];
      const list = freezeDeep(Object.assign(tests, { readAt: new Date(at).toISOString() }));
      if (slot.kept === null || slot.kept.no < no) slot.kept = { no, at, list };
      return list;
    } catch (error) {
      reportFailed(error, source);
      throw error;
    } finally {
      if (slot.running?.no === no) slot.running = null;
    }
  };
  // One step later, so that `running` is set before the read can end.
  slot.running = { no, at, list: Promise.resolve().then(run) };
  return slot.running;
}

async function listOf(slot: Slot, source: Source, fresh = false): Promise<OpenTests> {
  if (fresh) return begin(slot, source).list;
  if (slot.kept && isYoung(slot.kept)) return slot.kept.list;
  // A read that hangs holds up those who came in its first 10 seconds, not everybody.
  const running = slot.running && isYoung(slot.running) ? slot.running : begin(slot, source);
  try {
    return await running.list;
  } catch (error) {
    if (slot.kept) return slot.kept.list;
    throw error;
  }
}

const PLATFORM: Source = {
  scope: 'platform',
  whose: 'the platform',
  read: () => seam.platform(),
};

/**
 * The open tests of the platform, at most 10 seconds old in this process. `fresh` begins a read now
 * and throws when it fails. Without it a failed read answers the list before it, which its `readAt`
 * shows, and the next call reads again; only without such a list the failure is thrown.
 */
export function openTests(opts: { fresh?: boolean } = {}): Promise<OpenTests> {
  return listOf(platform, PLATFORM, opts.fresh);
}

/** One open test of the platform as `openTests` answers it; null when it is not open. */
export async function openTest(
  id: string,
  opts: { fresh?: boolean } = {},
): Promise<(OpenTest & { readonly readAt: string }) | null> {
  const list = await openTests(opts);
  const test = list.find((t) => t.id === id.toLowerCase());
  return test ? Object.freeze({ ...test, readAt: list.readAt }) : null;
}

/** The open tests of the tenant of `db`, kept and answered as `openTests` does it. */
export function openTenantTests(db: TenantDb, opts: { fresh?: boolean } = {}): Promise<OpenTests> {
  const { tenantId } = db;
  const slot = tenants.get(tenantId) ?? emptySlot();
  tenants.delete(tenantId);
  tenants.set(tenantId, slot);
  if (tenants.size > MAX_TENANTS) {
    const [oldest] = tenants.keys();
    tenants.delete(oldest as string);
  }
  const whose = `the tenant ${tenantId}`;
  return listOf(slot, { scope: 'tenant', whose, read: () => seam.tenant(db) }, opts.fresh);
}

/** Test seam: replaces the clock or a read, and forgets every list, now and at the undo. */
export function openSeamForTests(over: Partial<Seam> = {}): () => void {
  const use = (next: Seam) => {
    seam = next;
    platform = emptySlot();
    tenants.clear();
  };
  use({ ...real, ...over });
  return () => use(real);
}
