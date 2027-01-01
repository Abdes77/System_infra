// The generated tables of a tenant that moves (docs/design/part-33.md section 10): a very large
// record type has a table of its own, made in the tenant's database alone, so the target needs it
// before a row is copied. `replayGeneratedMigrations` (../generated/replay.ts) makes it there from
// the ledger of the source; this is that call as a step of a move: nothing to do for most tenants,
// one refusal for whatever goes wrong, and never beside a standby.
import type { Env } from '../env.ts';
import { type ReplayGeneratedResult, replayGeneratedMigrations } from '../generated/replay.ts';
import { connect, standbyRefusal, withTryLock } from '../migrate.ts';
import type { Refusal } from './preflight.ts';

export interface ReplayGeneratedCopyOptions {
  /** The migrator's URL of the tenant's database. */
  from: string;
  /** The migrator's URL of the database it moves to. */
  to: string;
  tenantId: string;
  log?: (line: string) => void;
  /** Where `STANDBY_URLS` is read; default: the process environment. */
  env?: Env;
  /** How long to wait for the lock of the hourly phase in each database. Default 60 s. */
  lockWaitMs?: number;
}

/**
 * The replay did not run to its end; again after the cause is gone, it goes on where it stopped.
 * `detail` is the code of the cause: the replay's own, an SQLSTATE or the driver's.
 */
export class GeneratedFailedError extends Error implements Refusal {
  readonly code = 'generated_failed';
  readonly detail: readonly [string];
  constructor(detail: string) {
    super(`the tenant's generated tables could not be made in the target: ${detail}`);
    this.name = 'GeneratedFailedError';
    this.detail = [detail];
  }
}

const CODE = /^\w{1,60}$/;

/** Only the code of the cause goes on: its texts and members may hold a URL. */
function failed(cause: unknown): GeneratedFailedError {
  if (cause instanceof GeneratedFailedError) return cause;
  const code = (cause as { code?: unknown } | null)?.code;
  return new GeneratedFailedError(typeof code === 'string' && CODE.test(code) ? code : 'unknown');
}

// The lock of the hourly phase and of the replay (../generated/replay.ts).
const LOCK = 'erp:migrate:meta';
const LOCK_WAIT_MS = 60_000;

interface Ledger {
  /** The names of the tenant's rows. */
  names: string[];
  /** A type of the tenant waits for its table: the hourly phase may be making it just now. */
  planned: boolean;
}

/**
 * The tenant's ledger in one database, read in one statement: a table the phase is making is
 * either planned still or recorded. With `settledMs`, under the lock of the phase, waited for that
 * long, so nothing is being made.
 */
async function ledgerOf(url: string, tenantId: string, settledMs?: number): Promise<Ledger> {
  const sql = connect(url);
  const read = (): Promise<Ledger> =>
    sql.begin(async (tx) => {
      await tx.unsafe("select set_config('app.tenant_id', $1, true)", [tenantId]);
      const [row] = await tx.unsafe(
        `select array(select name from meta.generated_migrations where tenant_id = $1::uuid) as names,
                exists (select from tenant.record_type_placements
                         where tenant_id = $1::uuid and state = 'planned') as planned`,
        [tenantId],
      );
      return { names: (row?.names ?? []) as string[], planned: row?.planned === true };
    }) as Promise<Ledger>;
  try {
    if (settledMs === undefined) return await read();
    const busy = () => new GeneratedFailedError('lock_busy');
    return await withTryLock(sql, LOCK, read, { ms: settledMs, busy });
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Makes in the target the tenant's generated tables, with their columns and indexes, that it lacks.
 * Called when the move is `copying`: the phase begins nothing more for the tenant then, and what it
 * began is waited for, by its lock. For a tenant without a generated table, made or planned, the
 * target is not opened and no lock is taken. Throws `GeneratedFailedError` and nothing else.
 */
export async function replayGenerated(
  options: ReplayGeneratedCopyOptions,
): Promise<ReplayGeneratedResult> {
  const { from, to, tenantId, log, env = process.env, lockWaitMs = LOCK_WAIT_MS } = options;
  try {
    const { names, planned } = await ledgerOf(from, tenantId);
    if (names.length === 0 && !planned) return { applied: [], present: [] };
    // A change of structure must reach a standby before its primary, and `pnpm standby:migrate`
    // leaves the generated migrations out.
    if (standbyRefusal(env)) {
      const wanted = await ledgerOf(from, tenantId, lockWaitMs);
      const present = new Set((await ledgerOf(to, tenantId)).names);
      if (wanted.names.some((name) => !present.has(name))) {
        throw new GeneratedFailedError('standby_configured');
      }
    }
    return await replayGeneratedMigrations({ tenantId, from, to, log, lockWaitMs });
  } catch (cause) {
    throw failed(cause);
  }
}
