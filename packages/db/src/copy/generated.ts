// The generated tables of a tenant that moves (docs/design/part-33.md section 10): a very large
// record type has a table of its own, made in the tenant's database alone, so the target needs it
// before a row is copied. `replayGeneratedMigrations` (../generated/replay.ts) makes it there from
// the ledger of the source; this is that call as a step of a move: nothing to do for most tenants,
// one refusal for whatever goes wrong, and never beside a standby.
import type { Env } from '../env.ts';
import { type ReplayGeneratedResult, replayGeneratedMigrations } from '../generated/replay.ts';
import { connect, standbyRefusal } from '../migrate.ts';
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

/** The names of the tenant's rows in the ledger of one database. */
async function ledgerOf(url: string, tenantId: string): Promise<string[]> {
  const sql = connect(url);
  try {
    const rows = await sql.unsafe(
      'select name from meta.generated_migrations where tenant_id = $1::uuid',
      [tenantId],
    );
    return rows.map((row) => String(row.name));
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Makes in the target the tenant's generated tables, with their columns and indexes, that it lacks.
 * For a tenant without any, the target is not opened and no lock is taken. Throws
 * `GeneratedFailedError` and nothing else.
 */
export async function replayGenerated(
  options: ReplayGeneratedCopyOptions,
): Promise<ReplayGeneratedResult> {
  const { from, to, tenantId, log, env = process.env } = options;
  try {
    const names = await ledgerOf(from, tenantId);
    if (names.length === 0) return { applied: [], present: [] };
    // A change of structure must reach a standby before its primary, and `pnpm standby:migrate`
    // leaves the generated migrations out.
    if (standbyRefusal(env)) {
      const present = new Set(await ledgerOf(to, tenantId));
      if (names.some((name) => !present.has(name))) {
        throw new GeneratedFailedError('standby_configured');
      }
    }
    return await replayGeneratedMigrations({ tenantId, from, to, log });
  } catch (cause) {
    throw failed(cause);
  }
}
