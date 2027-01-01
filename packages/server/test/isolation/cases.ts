// `it` for a file whose cases share a world and run jobs in it. At its time limit vitest reports a
// case as failed and starts the next one, but the body of the case runs on: the jobs it still has
// to run write into the world the next case compares, and one slow case turns two red. A file that
// takes `it` from here awaits `casesEnded()` first in its `afterEach`: it waits for the body itself,
// its `finally` blocks included, so nothing of a case is left when the next one starts, unless the
// body outlives the limit of that hook too. The case that ran out of time stays red; no limit changes.
import { it as vitestIt } from 'vitest';

/** The bodies that have not ended, each as a promise that never rejects. */
const running = new Set<Promise<void>>();

/** `it` of vitest for an async body that `casesEnded` can wait for. */
export function it(title: string, body: () => Promise<void>, timeout?: number): void {
  vitestIt(
    title,
    () => {
      const run = body();
      const ended = run.then(
        () => {},
        () => {},
      );
      running.add(ended);
      void ended.then(() => running.delete(ended));
      return run;
    },
    timeout,
  );
}

/**
 * Resolves when every body that was started has ended, also one whose case timed out. A body is waited
 * for once: one that never ends fails the hook of its own case, not of every case after it.
 */
export async function casesEnded(): Promise<void> {
  const bodies = [...running];
  running.clear();
  await Promise.all(bodies);
}
