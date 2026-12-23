// Vitest glue for the standby tests: a private cluster or a migrated pair (tools/standby/pg-local.mjs)
// started in `beforeAll` and stopped, with every other cluster of the file, in `afterAll`; and what the
// two KSB5 tests share: everything a command prints, and the secrets in a text; and a database of the
// registry on such a pair (`addRegistryPair`).
import { randomBytes } from 'node:crypto';
import { format } from 'node:util';
import { afterAll, beforeAll, vi } from 'vitest';
import { migrate } from '../../../packages/db/src/migrate.ts';
import { loadSecretKeys } from '../../../packages/db/src/seal.ts';
import { saveStandby, setStandbyCredential } from '../../../packages/db/src/standby-registry.ts';
import { addDatabase, setCredential, setDatabase } from '../../db/databases.mjs';
import { closeDb, connectDb } from '../connect.mjs';
import { startCluster, startPair, stopAll } from '../pg-local.mjs';

type Cluster = Awaited<ReturnType<typeof startCluster>>;
type Pair = Awaited<ReturnType<typeof startPair>>;
type ClusterOptions = Parameters<typeof startCluster>[0];
type PairOptions = Parameters<typeof startPair>[0];

/** Starting a pair: two initdb runs, two starts and two full migrations. */
export const PAIR_START_MS = 240_000;
export const CLUSTER_START_MS = 60_000;

function use<T extends { stop(): Promise<void> }>(
  start: () => Promise<T>,
  timeoutMs: number,
): () => T {
  let value: T | undefined;
  beforeAll(async () => {
    value = await start();
  }, timeoutMs);
  afterAll(async () => {
    try {
      await value?.stop();
    } finally {
      await stopAll();
    }
  }, timeoutMs);
  return () => {
    if (!value) throw new Error('the cluster has not started (beforeAll failed or has not run)');
    return value;
  };
}

/** A migrated primary-and-standby pair for the file; call the returned function inside a test. */
export function usePair(options?: PairOptions): () => Pair {
  return use(() => startPair(options), PAIR_START_MS);
}

/** One private cluster for the file; call the returned function inside a test. */
export function useCluster(options?: ClusterOptions): () => Cluster {
  return use(() => startCluster(options), CLUSTER_START_MS);
}

/** What `run` returns, with everything it printed to stdout and stderr (`console` and the streams). */
export async function captureOutput<T>(run: () => Promise<T> | T) {
  const parts: string[] = [];
  const write = (chunk: unknown) => {
    parts.push(String(chunk));
    return true;
  };
  const spies = [
    vi.spyOn(process.stdout, 'write').mockImplementation(write),
    vi.spyOn(process.stderr, 'write').mockImplementation(write),
    ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation((...args: unknown[]) => {
        parts.push(`${format(...args)}\n`);
      }),
    ),
  ];
  try {
    return { value: await run(), text: parts.join('') };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

/**
 * The lines of `text` that hold a secret: a connection URL, or `marker` or its first 8 characters (a
 * message that cut a value would show its start only).
 */
export function leaksOf(text: string, marker: string): string[] {
  return text
    .split('\n')
    .filter((line) => line.includes(marker.slice(0, 8)) || /postgres(ql)?:\/\//i.test(line));
}

/** Runs `run` on a connection of its own to `url`. */
export async function onDatabase<T>(
  url: string,
  run: (sql: ReturnType<typeof connectDb>) => Promise<T>,
): Promise<T> {
  const sql = connectDb(url, 'standby-test');
  try {
    return await run(sql);
  } finally {
    await closeDb(sql);
  }
}

const SEALED_ROLES = ['migrator', 'replicator', 'client', 'admin'] as const;

/**
 * Makes `erp_<id>` on both clusters of `pair` a database of the registry with a standby, as an
 * operator would: migrated under an environment that names it, so that it holds its own id; from
 * then on only its row and its sealed credentials lead to it. The rows stand on the platform of `a`:
 * the database active, its standby `copying` (nothing copies yet: `standby:init` is the caller's).
 * Returns the key ring and the environment of the pair with it, which does not name the database.
 * `secretKeys` is the DATABASE_SECRET_KEYS of an earlier one of the same pair of clusters.
 */
export async function addRegistryPair(
  pair: Pair,
  id: string,
  secretKeys = `k1:${randomBytes(32).toString('base64')}`,
) {
  const db = `erp_${id}`;
  const named = `MIGRATOR_TENANT_DATABASE_URL_${id.toUpperCase()}`;
  await Promise.all(
    [
      { cluster: pair.a, env: pair.primaryEnv },
      { cluster: pair.b, env: pair.standbyEnv },
    ].map(async ({ cluster, env }) => {
      await cluster.createDatabase(db);
      await migrate({ env: { ...env, [named]: cluster.url(db, 'migrator') }, log: () => {} });
    }),
  );
  const DATABASE_SECRET_KEYS = secretKeys;
  const keys = loadSecretKeys({ DATABASE_SECRET_KEYS });
  const env: Record<string, string | undefined> = {
    ...pair.primaryEnv,
    ...pair.standbyVars,
    DATABASE_SECRET_KEYS,
  };
  await onDatabase(pair.a.url('erp', 'migrator'), async (sql) => {
    await addDatabase(sql, { id, kind: 'shared', region: 'eu', host: 'local' });
    await saveStandby(sql, { id, host: 'local', region: 'eu-second', state: 'copying' });
    for (const role of SEALED_ROLES) {
      await setCredential(sql, { id, role }, pair.a.url(db, role), keys);
      await setStandbyCredential(sql, { id, role }, pair.b.url(db, role), keys);
    }
    await setDatabase(sql, { id, state: 'active' }, { vars: env, keys, secrets: [] });
  });
  return { env, keys, db };
}
