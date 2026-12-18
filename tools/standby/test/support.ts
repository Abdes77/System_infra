// Vitest glue for the standby tests: a private cluster or a migrated pair (tools/standby/pg-local.mjs)
// started in `beforeAll` and stopped, with every other cluster of the file, in `afterAll`.
import { afterAll, beforeAll } from 'vitest';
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
