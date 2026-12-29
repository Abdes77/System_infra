// Vitest glue for the standby tests: a private cluster or a migrated pair (tools/standby/pg-local.mjs)
// started in `beforeAll` and stopped, with every other cluster of the file, in `afterAll`; and what the
// two KSB5 tests share: everything a command prints, and the secrets in a text.
import { format } from 'node:util';
import { afterAll, beforeAll, vi } from 'vitest';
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
