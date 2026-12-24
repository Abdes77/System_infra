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
/** V8 settles what these give by itself, and Node calls no hook then. pdf.js waits for one. */
const COMPILERS = ['compile', 'instantiate', 'compileStreaming', 'instantiateStreaming'] as const;

interface Limits {
  maxPageMs: number;
  maxMs: number;
}
export interface Clock {
  /** A job begins: `maxMs` and the first `maxPageMs` run. Waited for, like `page`: the time of a
   * script that runs already cannot be lengthened, so a page that follows starts in a fresh one, with
   * the window this reset gives it (else a long page would run under the window of the page before). */
  begin(limits: Limits): Promise<void>;
  /** `maxPageMs` runs again. */
  page(): Promise<void>;
  /** The job is over. What it left running has one more `maxPageMs`. */
  end(): void;
}

/** Of `process`, not documented: `_tickCallback` runs all promises and `nextTick`s that wait. */
type Below = Record<'_kill' | '_tickCallback', (...given: number[]) => unknown>;

/** Sets the clocks up, once, before the entry closes `process._kill`. */
export function startClock(): Clock {
  const { _kill: kill, _tickCallback: runWhatWaits } = process as unknown as Below;
  const later = setTimeout;
  const { nextTick, pid } = process;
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
  // What a timer set going has run with it already, so the hook after it has nothing to do.
  let hasRun = false;
  const hook = createHook({
    after() {
      if (hasRun) hasRun = false;
      else inside();
    },
  });
  // Node also calls a hook after each step of each promise, which made reading a fifth slower. Its
  // own hooks can say no to that; a Node without the sign is slower and as right.
  for (const sign of Object.getOwnPropertySymbols(hook)) {
    if (sign.description === 'kNoPromiseHook') Object.assign(hook, { [sign]: true });
  }
  hook.enable();
  for (const name of TIMERS) {
    const set = globalThis[name] as (work: () => void, ms?: unknown) => unknown;
    const bounded = (work: (...given: unknown[]) => void, ...rest: unknown[]) => {
      const ms = name === 'setImmediate' ? undefined : rest.shift();
      return set(() => {
        inside(() => work(...rest));
        hasRun = true;
      }, ms);
    };
    // With what `util.promisify` looks for.
    Object.defineProperties(bounded, Object.getOwnPropertyDescriptors(set));
    Object.defineProperty(globalThis, name, { value: bounded });
  }
  // What it runs is inside a script the clock can stop, in a stretch of its own.
  const { setImmediate: soon } = globalThis;
  for (const name of COMPILERS) {
    const compile = WebAssembly[name] as (...given: unknown[]) => Promise<unknown>;
    const bounded = (...given: unknown[]) =>
      new Promise((settled, failed) => {
        // In the same turn of the event loop, but behind what V8 runs now.
        compile(...given).then(
          (made) => nextTick(() => inside(() => settled(made))),
          (error) => nextTick(() => inside(() => failed(error))),
        );
      });
    Object.defineProperty(WebAssembly, name, { value: bounded });
  }

  function run(): Promise<void> {
    ends = Math.min(performance.now() + maxPageMs, callEnds);
    clearTimeout(timer);
    timer = later(die, Math.min(MAX_MS, Math.ceil(ends - performance.now())));
    return new Promise((go) => soon(() => go()));
  }
  return {
    begin(limits) {
      maxPageMs = limits.maxPageMs + LATER_MS;
      callEnds = performance.now() + limits.maxMs + LATER_MS;
      return run();
    },
    page: run,
    end() {
      clearTimeout(timer);
      ends = null;
    },
  };
}
