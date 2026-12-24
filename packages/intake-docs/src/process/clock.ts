// The clocks of 10.1 as the reading process counts them itself. Its caller counts the same ones and
// comes first; these are for a caller that was killed or stopped looking.
//
// A timer ends a process that waits, but never fires while JavaScript runs. `node:vm` counts the
// time of a script in a thread of Node's own and stops it, also in an endless loop. So whatever
// waits to go on runs inside such a script: after each callback Node calls a hook, before it runs
// what the callback set going, and the hook runs that itself, with the time that is left.
//
// It does not reach a call into native code that does not come back (it ends when it does), nor the
// first, synchronous part of a callback that Node calls (`readFile(path, () => { for (;;); })`),
// but for a timer's. Code that has taken over the process can get around all of it.
// test/host.test.ts tries each.
import { createHook } from 'node:async_hooks';
import { createContext, Script } from 'node:vm';

/** The caller's clocks start a little later, and its answer says more than a process that is gone. */
const LATER_MS = 1_000;
/** The longest time a timer holds; a longer one would run out at once. */
const MAX_MS = 2 ** 31 - 1;
const TIMERS = ['setTimeout', 'setInterval', 'setImmediate'] as const;

interface Limits {
  maxPageMs: number;
  maxMs: number;
}
export interface Clock {
  /** A job begins: `maxMs` and the first `maxPageMs` run. */
  begin(limits: Limits): void;
  /** `maxPageMs` runs again. */
  page(): void;
  /** The job is over. What it left running has one more `maxPageMs`. */
  end(): void;
}

/** Of `process`, not documented: `_tickCallback` runs all promises and `nextTick`s that wait. */
type Below = Record<'_kill' | '_tickCallback', (...given: number[]) => unknown>;

/** Sets the clocks up, once, before the entry closes `process._kill`. */
export function startClock(): Clock {
  const { _kill: kill, _tickCallback: runWhatWaits } = process as unknown as Below;
  const later = setTimeout;
  const { pid } = process;
  // Not `exit`, which runs JavaScript, and not `abort`, which may leave a core file with the document.
  const die = (): void => {
    kill(pid, 9);
  };

  let maxPageMs = MAX_MS;
  let callEnds = Number.POSITIVE_INFINITY;
  let ends: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const room = createContext({ work: () => {} }) as { work: () => void };
  const script = new Script('work()');
  let isInside = false;
  /** Runs `first` and all it sets going, for as long as the clocks allow. */
  function inside(first?: () => void): void {
    if (isInside) {
      first?.();
      return;
    }
    isInside = true;
    let isOver = true;
    room.work = () => {
      try {
        first?.();
        runWhatWaits();
      } finally {
        isOver = false; // not run when the time is over
      }
    };
    const left = ends === null ? maxPageMs : ends - performance.now();
    try {
      script.runInContext(room, { timeout: Math.min(MAX_MS, Math.max(1, Math.ceil(left))) });
    } finally {
      if (isOver) die();
      isInside = false;
    }
  }
  const hook = createHook({ after: () => inside() });
  // Node also calls a hook after each step of each promise, which made reading a fifth slower. Its
  // own hooks can say no to that; a Node without the sign is slower and as right.
  for (const sign of Object.getOwnPropertySymbols(hook)) {
    if (sign.description === 'kNoPromiseHook') Object.assign(hook, { [sign]: true });
  }
  hook.enable();
  for (const name of TIMERS) {
    const set = globalThis[name] as (work: () => void, ms?: number) => unknown;
    const bounded = (work: (...given: unknown[]) => void, ms?: number, ...given: unknown[]) =>
      set(() => inside(() => work(...given)), ms);
    Object.defineProperty(globalThis, name, { value: bounded });
  }

  function run(): void {
    ends = Math.min(performance.now() + maxPageMs, callEnds);
    clearTimeout(timer);
    timer = later(die, Math.min(MAX_MS, Math.ceil(ends - performance.now())));
  }
  return {
    begin(limits) {
      maxPageMs = limits.maxPageMs + LATER_MS;
      callEnds = performance.now() + limits.maxMs + LATER_MS;
      run();
    },
    page: run,
    end() {
      clearTimeout(timer);
      ends = null;
    },
  };
}
