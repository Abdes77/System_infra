// A capture of the fake restore source (docs/design/part-38.md §2.3 `fake`; track TRST1): each
// database of the configured environment is copied with `pg_dump -Fc` piped into `pg_restore`, as
// the local superuser (under forced row-level security any other role would dump no tenant rows),
// into `erp_rstcap_<takenAt ms>_<db tag>`, which the fake source's `open` then copies per run with
// `create database ... template`. Tests import `captureFakeSnapshot`; the `capture` sub-command of
// `pnpm tenant:restore` (TRST1S09) calls it too. It lives in tools/ because the `egress-only`
// check refuses a process module in packages/*/src.
//
// The client programs get the connection only in PG* variables (as `pgChildEnv` of
// tools/backup/pg.mjs: the process's environment without any PG* variable, plus those of the
// database), which `@erp/db/snapshot-fake` composes, so no URL leaves packages/db.
import { spawn } from 'node:child_process';
import {
  createFakeCapture,
  describeFailure,
  dropFakeDatabases,
  FakeSnapshotError,
  fakeServerPgEnv,
  fakeSnapshotDatabases,
  finishFakeCapture,
} from '../../packages/db/src/snapshot-fake.ts';

type Env = Record<string, string | undefined>;

/**
 * The schemas test files make for themselves in the shared test databases, and drop at any time.
 * `pg_dump` lists the tables first and locks them one by one, so a schema dropped in between fails
 * the whole dump ("schema ... does not exist"): a capture leaves them out. Each entry is a whole
 * name as a regular expression, and is given to `pg_dump` as a pattern as it stands: no `.`, `*`,
 * `?` or `$`, which mean something else there. Only names no migration may make
 * (tools/tenant-restore/capture.test.ts); every other schema is copied.
 */
export const PER_TEST_SCHEMAS = [
  // `scratchQueue` of @erp/db/testing
  'pgboss_t_[0-9]+_[0-9a-f]+',
  // packages/db/test/migrate/support.ts and registry/sealed-path.test.ts
  'meta_t_[0-9a-f]{8}',
  't_[0-9a-f]{8}',
  // tools/domains/test/backfill.test.ts
  'meta_td_[0-9a-f]{8}',
  // packages/server-admin/test/restore/guards.test.ts, which keeps its own (`keepSchemas`)
  't_rstguards_[0-9a-f]{10}',
  // packages/db/test/isolation-probe.test.ts and server-admin/test/fleet/stack.slow.test.ts
  'tenant_selftest',
] as const;

/** The per-test patterns a capture leaves out: all but those that match a schema to be kept. */
export function excludedSchemas(keep: readonly string[] = []): string[] {
  return PER_TEST_SCHEMAS.filter((p) => !keep.some((name) => new RegExp(`^(${p})$`).test(name)));
}

export interface CaptureOptions {
  /** The caller tag: `default` for the command, the file name for a test. */
  tag: string;
  /** The environment whose databases are copied; the process environment by default. */
  env?: Env;
  /** The moment the capture is named for; default the time just before `pg_dump` starts. */
  takenAt?: Date;
  /** Per-test schemas (`PER_TEST_SCHEMAS`) of the caller itself, which the capture must hold. */
  keepSchemas?: readonly string[];
}

/** The environment of a client program: no stray PG* variable, then those of `database`. */
function childEnv(database: string, env: Env): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (!k.startsWith('PG') && v !== undefined) out[k] = v;
  }
  return { ...out, ...fakeServerPgEnv(database, env) };
}

/** `pg_dump -Fc` of `source` piped into `pg_restore` of `capture`; rejects on any failure. */
function dumpInto(
  source: string,
  capture: string,
  env: Env,
  excluded: readonly string[],
): Promise<void> {
  return new Promise((resolve, reject) => {
    // Not compressed: the archive goes straight into `pg_restore` beside it, and packing and unpacking
    // it took ten times the processor time of the dump itself.
    const dump = spawn(
      'pg_dump',
      [
        '--format=custom',
        '--compress=0',
        '--no-password',
        ...excluded.map((p) => `--exclude-schema=${p}`),
      ],
      { env: childEnv(source, env), stdio: ['ignore', 'pipe', 'pipe'] },
    );
    // Not in one transaction: that one holds a lock for each table, index and sequence until its end, and
    // a few captures at once have no room for theirs ("out of shared memory"). One that breaks off holds
    // part of the tables; it is unfinished (`finishFakeCapture`), and nobody takes one that is.
    const restore = spawn(
      'pg_restore',
      ['--exit-on-error', '--no-password', `--dbname=${capture}`],
      { env: childEnv(capture, env), stdio: ['pipe', 'ignore', 'pipe'] },
    );
    dump.stdout.pipe(restore.stdin);
    const errors: string[] = [];
    dump.stderr.on('data', (d: Buffer) => errors.push(`pg_dump: ${d.toString()}`));
    restore.stderr.on('data', (d: Buffer) => errors.push(`pg_restore: ${d.toString()}`));
    // A broken pipe after a failure of pg_restore is reported by the exit codes below.
    restore.stdin.on('error', () => {});
    let pending = 2;
    let failed = false;
    const done = (who: string) => (code: number | null, signal: string | null) => {
      if (code !== 0) {
        failed = true;
        errors.push(`${who} ended with ${code ?? signal}`);
        if (who === 'pg_restore') dump.kill();
      }
      pending -= 1;
      if (pending > 0) return;
      if (failed) {
        const text = errors
          .join(' ')
          .replace(/postgres(?:ql)?:\/\/\S*/gi, '<url>')
          .trim();
        reject(new FakeSnapshotError('source_failed', `capture of ${source} failed: ${text}`));
      } else resolve();
    };
    dump.on('error', (e) => errors.push(`pg_dump: ${e.message}`));
    restore.on('error', (e) => errors.push(`pg_restore: ${e.message}`));
    dump.on('close', done('pg_dump'));
    restore.on('close', done('pg_restore'));
  });
}

/**
 * Copies every database of the environment into a capture of `tag` taken at `takenAt`. Answers
 * the capture names; on a failure the captures it made are dropped and the error is thrown. One that
 * could not be dropped is named in the log.
 */
export async function captureFakeSnapshot(opts: CaptureOptions): Promise<string[]> {
  const env = opts.env ?? process.env;
  const { tag } = opts;
  const databases = fakeSnapshotDatabases(env);
  const excluded = excludedSchemas(opts.keepSchemas);
  const takenAt = opts.takenAt ?? new Date();
  const made: string[] = [];
  try {
    for (const db of databases) {
      const name = await createFakeCapture({ tag, dbTag: db.dbTag, takenAt, env });
      made.push(name);
      await dumpInto(db.source, name, env, excluded);
      await finishFakeCapture(name, { tag, env });
    }
  } catch (error) {
    await dropFakeDatabases(made, { tag, env }).catch((left) =>
      // What stays is unfinished or a whole one of its database; the next sweep of the tag takes it.
      console.error(`capture: ${made.join(', ')} could not be dropped: ${describeFailure(left)}`),
    );
    throw error;
  }
  return made;
}
