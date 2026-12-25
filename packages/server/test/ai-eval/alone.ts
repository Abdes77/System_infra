// One run of an evaluation case at a time. The fixtures, listeners, hooks and settings a run
// replaces belong to the process and the draft it moves to the tenant. A test runner that gives a
// case up at its time limit does not stop it: it runs on, and without this its writes and its
// clean-up would reach into the next case. No vitest import: the command-line runner (tsx) loads
// this file too.
import { setImmediate } from 'node:timers/promises';

/** Settles once every run started so far has ended; never rejects. */
let runs: Promise<unknown> = Promise.resolve();

/**
 * Runs `fn` once every run started before it has ended, however it ended. A run that never ended
 * would hold up all later ones. `fn` starts no run of its own: it would wait for itself.
 */
export function alone<T>(fn: () => Promise<T>): Promise<T> {
  const run = runs.then(fn);
  runs = run.catch(() => {});
  return run;
}

/**
 * Settles once no run is left, those included that a test given up at its limit starts one
 * directly after another. A test file that runs cases waits for it after each test, so that the
 * wait is not taken from the next one's time.
 */
export async function runsSettled(): Promise<void> {
  let seen: Promise<unknown>;
  do {
    seen = runs;
    await seen;
    // The test that started the run goes on first, and may start its next one.
    await setImmediate();
  } while (seen !== runs);
}
