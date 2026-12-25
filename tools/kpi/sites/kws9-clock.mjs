// The simulated hour of KWS9 (./kws9.mjs): a clock that jumps from one thing planned to the next
// and stands still while the door is slow, so that no answer takes longer than `lag` on it.
import { HOUR } from './kws9-plan.mjs';

/**
 * When the simulated hour begins: now, or at the next midnight UTC when the hour (with five
 * minutes to spare) would reach it, because the door counts addresses by the UTC day.
 */
export function hourFrom(real) {
  const midnight = (Math.floor(real / (24 * HOUR)) + 1) * 24 * HOUR;
  return real + HOUR + 5 * 60_000 > midnight ? midnight : real;
}

/** `real` is the clock of the machine: altcha reads it, so this one is never behind it. */
export function newClock({ start, lag = 10_000, atOnce = 32, real = Date.now }) {
  let at = start;
  /** Sorted, the next one last. */
  const planned = [];
  /** What is under way, by when it began; the oldest is the first. */
  const running = new Map();
  let wake = () => {};
  let failed;
  const now = () => {
    at = Math.max(at, real());
    return at;
  };
  const plan = (time, go) => {
    let low = 0;
    let high = planned.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (planned[middle].time > time) low = middle + 1;
      else high = middle;
    }
    planned.splice(low, 0, { time, go });
    wake();
  };
  /** Something under way that the clock waits for; call the answer when it is over. */
  const begin = () => {
    const mark = Symbol();
    running.set(mark, now());
    return () => {
      if (running.delete(mark)) wake();
    };
  };
  return {
    now,
    begin,
    wait: (ms) => new Promise((done) => plan(now() + ms, done)),
    /** Runs `work` as something under way. */
    async during(work) {
      const end = begin();
      try {
        return await work();
      } finally {
        end();
      }
    },
    /** Starts each `{ at, run }`, `at` in milliseconds from the start, and ends with the last. */
    async play(things) {
      let left = things.length;
      for (const { at: time, run } of things.toSorted((a, b) => b.at - a.at)) {
        plan(start + time, () => {
          run()
            .catch((error) => {
              failed ??= error;
            })
            .finally(() => {
              left -= 1;
              wake();
            });
        });
      }
      while (left > 0) {
        // What just ended goes on first: it may plan something before the next thing planned.
        await new Promise((go) => setImmediate(go));
        if (failed) throw failed;
        const next = planned.at(-1);
        const [oldest] = running.values();
        const free = running.size < atOnce && !(next?.time > oldest + lag);
        if (left > 0 && next && free) {
          planned.pop();
          at = Math.max(at, next.time);
          next.go();
        } else if (left > 0) {
          await new Promise((go) => {
            wake = go;
          });
        }
      }
      if (failed) throw failed;
    },
  };
}
