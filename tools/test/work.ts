// Counts the work a synchronous function does, so that a test can prove how it grows with its input
// without a clock. The code under test is not changed and reports nothing itself: a step that forgot
// to report would be missed exactly when it matters. Four things are counted:
//
// 1. Its own code: V8 counts how often each function and each block (so each turn of a loop) of the
//    scripts under `packages/<name>/src` ran (precise coverage, over `node:inspector`).
// 2. Its regular expressions: each match is done again by a small backtracking matcher that counts
//    every step, those of failed tries too. It must find what the engine found; an expression it
//    does not know is an error here, never a zero.
// 3. The built-in methods of strings, arrays and typed arrays: the characters or entries they run
//    over, or make. A typed array and an `ArrayBuffer` count here when they are made, entry by entry:
//    V8 keeps their contents outside of its heap, so that the fourth count does not see them.
// 4. The memory it takes, in bytes, freed or not, in a run of its own (V8's allocation profile, every
//    object). What copies without a method of its own shows here: `{ ...all }`, `new Set(all)`,
//    `JSON.stringify`, and a string built with `+=`, which V8 copies whole once it is read.
//
// The methods are wrapped only while the function runs. The counts are the same on every machine
// and beside every load. Not seen: a built-in that is not wrapped, runs over much and makes
// nothing, such as `===` of two long strings, and what fills memory outside of V8's heap by itself:
// `structuredClone`, `TextEncoder` and the methods `Buffer` has of its own.
import { Session } from 'node:inspector';
import { isDeepStrictEqual } from 'node:util';
import { setFlagsFromString } from 'node:v8';

export class WorkLimitError extends Error {}

// ---------- the matcher ----------

type Step =
  /** One character for which `test` holds, forwards or, inside a look behind, backwards. */
  | { op: 'char'; test: (char: string) => boolean; back?: true }
  /** Try `first`; `second` when that fails. */
  | { op: 'split'; first: number; second: number }
  | { op: 'jump'; to: number }
  | { op: 'start' | 'end' | 'boundary' | 'match' }
  /** One character before (`-1`) or after (`1`) the place, not taken. */
  | { op: 'look'; side: -1 | 1; negative: boolean; test: (char: string) => boolean }
  /** What else may stand in a look ahead or behind, as steps of its own from the place on. */
  | { op: 'around'; negative: boolean; steps: Step[] }
  /** Notes where a group begins (an even `slot`) or ends, for an expression that refers to one. */
  | { op: 'save'; slot: number }
  /** What group `group` found, once more. */
  | { op: 'again'; group: number }
  /** A property of whole strings (`\p{RGI_Emoji}`): one of up to 16 units, the longest first. */
  | { op: 'strings'; test: RegExp };
/** The places noted by `save`, the last one first: a try that fails goes on with those it had. */
type Saved = { slot: number; at: number; before: Saved } | undefined;
const LONGEST_STRING = 16;
/** What stands for whole strings where a character may stand. */
const STRING_PARTS = /\\p\{(?:RGI_|Basic_|Emoji_K)|\\q/;
/** No literal: the language level of the project has none with the flag `v`. */
const STRINGS = '^\\p{RGI_Emoji}$';

const programs = new Map<string, Step[]>();
interface Parts {
  steps: Step[];
  probe: RegExp;
  /** With the flag `u` or `v`: a pair is one character. */
  wide: boolean;
  /** What a try costs that ends at its first character, by that one and the one before it. */
  misses: Map<string, number>;
}
/** The steps and the probe of an expression, by the expression itself. */
const known = new WeakMap<RegExp, Parts>();
function partsOf(re: RegExp): Parts {
  let parts = known.get(re);
  if (!parts) {
    const flags = `${re.flags.replace(/[gy]/g, '')}${re.sticky ? 'y' : 'g'}`;
    const probe = new RegExp(re.source, flags);
    parts = { steps: compile(re), probe, wide: /[uv]/.test(flags), misses: new Map() };
    known.set(re, parts);
  }
  return parts;
}

/** `re` as steps; throws for a part of the language that is not here. */
function compile(re: RegExp): Step[] {
  const id = String(re);
  const known = programs.get(id);
  if (known) return known;
  const { source } = re;
  const flags = re.flags.replace(/[gyd]/g, '');
  if (flags.replace(/[iuv]/g, '') !== '') throw new Error(`work: flags of ${id} are not known`);
  const steps: Step[] = [];
  const sets = flags.includes('v');
  const wide = sets || flags.includes('u');
  /** Groups are noted only where one is referred to. */
  const refers = /\\[1-9]/.test(source);
  let groups = 0;
  /** Inside a look behind the parts are matched from the last to the first, as the engine does. */
  let back = false;
  let at = 0;
  const unknown = (): never => {
    throw new Error(`work: ${id} has a part the counter does not know, at ${at}`);
  };
  const peek = (value: string) => source.startsWith(value, at);
  const take = (value: string): boolean => {
    if (!peek(value)) return false;
    at += value.length;
    return true;
  };
  /** The source of one character's expression: a class, an escape, `.` or the character itself. */
  const single = (): ((char: string) => boolean) => {
    const from = at;
    // With the flag `v` a class may hold another one, and one "character" may be a whole string.
    const inside = /^\[((?:\\.|[^\]\\])*)/.exec(source.slice(at))?.[1];
    if (
      sets &&
      (inside === undefined
        ? source.slice(at).search(STRING_PARTS) === 0
        : /(?<!\\)\[/.test(inside) || STRING_PARTS.test(inside))
    )
      unknown();
    if (take('[')) {
      while (at < source.length && !peek(']')) at += peek('\\') ? 2 : 1;
      at += 1;
    } else if (take('\\')) {
      if (/[1-9kbB]/.test(source[at] as string)) unknown();
      const pair = /^u[dD][89abAB][\da-fA-F]{2}\\u[dD][c-fC-F][\da-fA-F]{2}/.exec(source.slice(at));
      const long =
        (wide && pair) ||
        /^(?:[pP]\{[^}]*\}|u\{[^}]*\}|u[\da-fA-F]{4}|x[\da-fA-F]{2}|.)/.exec(source.slice(at));
      at += long ? long[0].length : unknown();
    } else {
      if (/[)*+?{|^$]/.test(source[at] as string)) unknown();
      at += wide && isPair(source, at) ? 2 : 1;
    }
    const one = new RegExp(`^(?:${source.slice(from, at)})$`, flags);
    const seen = new Map<string, boolean>();
    return (char) => {
      let is = seen.get(char);
      if (is === undefined) {
        is = one.test(char);
        seen.set(char, is);
      }
      return is;
    };
  };
  /** Puts a copy of `part` at the end, its targets moved along. */
  const paste = (part: Step[]) => {
    const base = steps.length;
    for (const step of part) {
      if (step.op === 'split') {
        steps.push({ op: 'split', first: step.first + base, second: step.second + base });
      } else if (step.op === 'jump') steps.push({ op: 'jump', to: step.to + base });
      else steps.push(step);
    }
  };
  /** What `build` appends, taken off again, with targets counted from its own start. */
  const cut = (build: () => void): Step[] => {
    const base = steps.length;
    build();
    return steps.splice(base).map((step) => {
      if (step.op === 'split')
        return { op: 'split', first: step.first - base, second: step.second - base };
      return step.op === 'jump' ? { op: 'jump', to: step.to - base } : step;
    });
  };
  const atom = (): boolean => {
    if (take('^')) steps.push({ op: 'start' });
    else if (take('$')) steps.push({ op: 'end' });
    else if (take('\\b')) steps.push({ op: 'boundary' });
    else if (peek('(?=') || peek('(?!') || peek('(?<=') || peek('(?<!')) {
      const side = peek('(?<') ? -1 : 1;
      at += side === -1 ? 3 : 2;
      const negative = take('!') || !take('=');
      const from = at;
      const test = /^(?:[)*+?{|^$(]|\\[1-9bB]|\\p\{RGI_)/.test(source.slice(at)) ? null : single();
      if (test && take(')')) steps.push({ op: 'look', side, negative, test });
      else {
        at = from;
        const outside = back;
        back = side === -1;
        const part = cut(choice);
        back = outside;
        if (!take(')')) unknown();
        steps.push({ op: 'around', negative, steps: [...part, { op: 'match' }] });
      }
    } else if (take('(')) {
      const noted = !take('?:');
      if (noted && peek('?')) unknown();
      if (noted) groups += 1;
      const slot = 2 * groups;
      if (noted && refers) steps.push({ op: 'save', slot: back ? slot + 1 : slot });
      choice();
      if (noted && refers) steps.push({ op: 'save', slot: back ? slot : slot + 1 });
      if (!take(')')) unknown();
      return true;
    } else if (/^\\[1-9](?!\d)/.test(source.slice(at))) {
      if (back || re.ignoreCase) unknown();
      steps.push({ op: 'again', group: Number(source[at + 1]) });
      at += 2;
      return true;
    } else if (sets && take('\\p{RGI_Emoji}')) {
      if (back) unknown();
      steps.push({ op: 'strings', test: new RegExp(STRINGS, 'v') });
      return true;
    } else {
      const test = single();
      steps.push(back ? { op: 'char', test, back } : { op: 'char', test });
      return true;
    }
    return false;
  };
  const sequence = () => {
    if (!back) return forwards();
    // Each part with its count as it is, but the last one first.
    const parts: Step[][] = [];
    while (at < source.length && !peek('|') && !peek(')')) parts.push(cut(() => forwards(true)));
    for (const part of parts.reverse()) paste(part);
  };
  function forwards(once = false): void {
    let first = true;
    while ((first || !once) && at < source.length && !peek('|') && !peek(')')) {
      first = false;
      let repeats = false;
      const part = cut(() => {
        repeats = atom();
      });
      const count = /^(?:([*+?])|\{(\d+)(?:(,)(\d*))?\})(\?)?/.exec(source.slice(at));
      if (!count) {
        paste(part);
        continue;
      }
      if (!repeats) unknown();
      at += count[0].length;
      const lazy = count[5] !== undefined;
      const least = count[1] ? (count[1] === '+' ? 1 : 0) : Number(count[2]);
      const most = count[1]
        ? count[1] === '?'
          ? 1
          : Infinity
        : count[3]
          ? Number(count[4] || Infinity)
          : least;
      // The engine forgets at every turn what the groups of the turn before found; here they stay.
      if (refers && most > 1 && part.some(notes)) unknown();
      const either = (on: number, off: number): Step =>
        lazy ? { op: 'split', first: off, second: on } : { op: 'split', first: on, second: off };
      for (let i = 0; i < least; i += 1) paste(part);
      if (most === Infinity) {
        const head = steps.length;
        steps.push(either(head + 1, head + part.length + 2));
        paste(part);
        steps.push({ op: 'jump', to: head });
      } else {
        const out = steps.length + (most - least) * (part.length + 1);
        for (let i = least; i < most; i += 1) {
          steps.push(either(steps.length + 1, out));
          paste(part);
        }
      }
    }
  }
  function choice(): void {
    const parts = [cut(sequence)];
    while (take('|')) parts.push(cut(sequence));
    const total = parts.reduce((sum, part) => sum + part.length + 2, 0) - 2;
    const out = steps.length + total;
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      if (!last) {
        const here = steps.length;
        steps.push({ op: 'split', first: here + 1, second: here + part.length + 2 });
      }
      paste(part);
      if (!last) steps.push({ op: 'jump', to: out });
    });
  }
  choice();
  if (at < source.length) unknown();
  steps.push({ op: 'match' });
  programs.set(id, steps);
  return steps;
}

/** Whether a step, or one in its look, notes a group. */
const notes = (step: Step): boolean =>
  step.op === 'save' || (step.op === 'around' && step.steps.some(notes));
const isWord = (char: string | undefined) => char !== undefined && /\w/.test(char);

/** The first match of `re` in `text` from `from` on, each step told to `spend`. */
export function matchOf(
  re: RegExp,
  text: string,
  from: number,
  spend: (steps: number) => void,
): { index: number; end: number } | null {
  const { steps, wide, misses } = partsOf(re);
  const next = (i: number): string =>
    wide ? String.fromCodePoint(text.codePointAt(i) as number) : (text[i] as string);
  const before = (i: number): string => {
    const pair = wide && i > 1 ? String.fromCodePoint(text.codePointAt(i - 2) as number) : '';
    return pair.length === 2 ? pair : (text[i - 1] as string);
  };
  let spent = 0;
  /** Whether the try looked at more than its first character and the one before it. */
  let looked = false;
  /** What the last match of `tryAt` had noted. */
  let kept: Saved;
  /** Where a match of `steps` that starts at `start` ends; -1 for none. */
  const tryAt = (steps: Step[], start: number, noted: Saved): number => {
    // Written by hand: `push` and `pop` are wrapped while the counter runs, and that takes longer.
    const waiting: number[] = [0, start];
    const waitingSaved: Saved[] = [noted];
    for (let held = 2; held > 0; ) {
      held -= 2;
      let pc = waiting[held] as number;
      let at = waiting[held + 1] as number;
      let saved = waitingSaved[held / 2];
      for (let on = true; on; ) {
        spend(1);
        spent += 1;
        const step = steps[pc] as Step;
        pc += 1;
        switch (step.op) {
          case 'char': {
            if (at !== start) looked = true;
            if (step.back) {
              const char = at > 0 ? before(at) : '';
              on = char !== '' && step.test(char);
              at -= char.length;
              break;
            }
            const char = at < text.length ? next(at) : '';
            on = char !== '' && step.test(char);
            at += char.length;
            break;
          }
          case 'split':
            waiting[held] = step.second;
            waiting[held + 1] = at;
            waitingSaved[held / 2] = saved;
            held += 2;
            pc = step.first;
            break;
          case 'jump':
            pc = step.to;
            break;
          case 'start':
            on = at === 0;
            break;
          case 'end':
            if (at !== start) looked = true;
            on = at === text.length;
            break;
          case 'boundary':
            if (at !== start) looked = true;
            on = isWord(text[at - 1]) !== isWord(text[at]);
            break;
          case 'look': {
            if (at !== start) looked = true;
            const there = step.side === -1 ? at > 0 : at < text.length;
            const holds = there && step.test(step.side === -1 ? before(at) : next(at));
            on = holds !== step.negative;
            break;
          }
          case 'around': {
            looked = true;
            const found = tryAt(step.steps, at, saved) >= 0;
            on = found !== step.negative;
            if (found && on) saved = kept;
            break;
          }
          case 'save':
            saved = { slot: step.slot, at, before: saved };
            break;
          case 'again': {
            looked = true;
            const [from, to] = [placeOf(saved, 2 * step.group), placeOf(saved, 2 * step.group + 1)];
            // A group that found nothing yet is found again anywhere.
            for (let i = from; on && from >= 0 && i < to; i += 1) {
              spend(1);
              on = text[at] === text[i];
              at += 1;
            }
            break;
          }
          case 'strings': {
            looked = true;
            // Every length that fits is a try of its own; the longest comes first.
            let first = -1;
            for (let to = at + 1; to <= Math.min(at + LONGEST_STRING, text.length); to += 1) {
              spend(1);
              if (!NATIVE_TEST.call(step.test, NATIVE_SLICE.call(text, at, to))) continue;
              if (first >= 0) {
                waiting[held] = pc;
                waiting[held + 1] = first;
                waitingSaved[held / 2] = saved;
                held += 2;
              }
              first = to;
            }
            on = first >= 0;
            at = first;
            break;
          }
          case 'match':
            kept = saved;
            return at;
        }
      }
    }
    return -1;
  };
  for (let start = from; start <= text.length; start += 1) {
    // No try begins at the second half of a character.
    if (wide && start > from && isPair(text, start - 1)) continue;
    // Most tries end at once, and cost the same wherever these two characters meet.
    const meets = start > 1 && start < text.length;
    const pair = meets ? `${before(start)} ${next(start)}` : '';
    const miss = meets ? misses.get(pair) : undefined;
    if (miss === undefined) {
      spent = 0;
      looked = false;
      const end = tryAt(steps, start, undefined);
      if (end >= 0) return { index: start, end };
      if (meets && !looked) misses.set(pair, spent);
    } else spend(miss);
    if (re.sticky) break;
  }
  return null;
}

const isPair = (text: string, at: number): boolean => (text.codePointAt(at) as number) > 0xffff;
const NATIVE_TEST = RegExp.prototype.test;
const NATIVE_SLICE = String.prototype.slice;
/** Where the last `save` of `slot` was; -1 for none. */
function placeOf(saved: Saved, slot: number): number {
  for (let one = saved; one; one = one.before) if (one.slot === slot) return one.at;
  return -1;
}

// ---------- the built-in methods ----------

// biome-ignore lint/suspicious/noExplicitAny: any built-in method, called as it came
type Method = (this: any, ...args: any[]) => any;

/** The characters a search runs over: up to what it finds, or to the end. */
const searched = (text: string, args: unknown[], found: number, from: number): number =>
  (found < 0 ? Math.max(text.length - from, 0) : Math.abs(found - from)) +
  String(args[0] ?? '').length;

/** What one call costs; for any method not named here `wholeCost`. */
const STRING_COST: Record<string, (text: string, args: unknown[], result: unknown) => number> = {
  at: () => 1,
  charAt: () => 1,
  charCodeAt: () => 1,
  codePointAt: () => 1,
  slice: (_text, _args, result) => (result as string).length + 1,
  substring: (_text, _args, result) => (result as string).length + 1,
  substr: (_text, _args, result) => (result as string).length + 1,
  repeat: (_text, _args, result) => (result as string).length + 1,
  startsWith: (_text, args) => String(args[0]).length,
  endsWith: (_text, args) => String(args[0]).length,
  indexOf: (text, args, result) => searched(text, args, result as number, Number(args[1] ?? 0)),
  // Backwards: to the beginning when it finds nothing.
  lastIndexOf: (text, args, result) => {
    const from = Math.max(0, Math.min(Number(args[1] ?? text.length), text.length));
    return from - Math.max(result as number, 0) + String(args[0] ?? '').length;
  },
};
const ARRAY_COST: Record<string, (list: unknown[], args: unknown[], result: unknown) => number> = {
  at: () => 1,
  push: (_list, args) => args.length,
  pop: () => 1,
  slice: (_list, _args, result) => (result as unknown[]).length + 1,
};
const TYPED = Object.getPrototypeOf(Uint8Array.prototype) as Uint8Array;
const isTyped = (value: unknown): value is Uint8Array =>
  ArrayBuffer.isView(value) && !(value instanceof DataView);
const TYPED_COST: Record<string, (list: Uint8Array, args: unknown[], result: unknown) => number> = {
  at: () => 1,
  subarray: () => 1,
  entries: (list) => list.length + 1,
  slice: (_list, _args, result) => (result as Uint8Array).length + 1,
  set: (_list, args) => ((args[0] as { length?: number }).length ?? 0) + 1,
  fill: ({ length }, [, from, to]) => {
    const place = (at: unknown, none: number) => {
      const n = at === undefined ? none : Math.trunc(Number(at)) || 0;
      return n < 0 ? Math.max(length + n, 0) : Math.min(n, length);
    };
    return Math.max(place(to, length) - place(from, 0), 0) + 1;
  },
};
/** What making one costs: its entries; one over a buffer that is there makes none. */
const madeCost = (args: unknown[], made: Uint8Array | ArrayBuffer): number =>
  args[0] instanceof ArrayBuffer || args[0] instanceof SharedArrayBuffer
    ? 1
    : (made instanceof ArrayBuffer ? made.byteLength : made.length) + 1;
const MADE = [
  ArrayBuffer,
  Int8Array,
  Uint8Array,
  Uint8ClampedArray,
  Int16Array,
  Uint16Array,
  Int32Array,
  Uint32Array,
  Float32Array,
  Float64Array,
  BigInt64Array,
  BigUint64Array,
];
const sizeOf = (value: unknown): number =>
  typeof value === 'string' || Array.isArray(value) || isTyped(value) ? value.length : 0;
/** Any other method: over the whole of what it is called on, what it is given and what it makes. */
const wholeCost = (self: unknown, args: unknown[], result: unknown): number =>
  Math.max(sizeOf(self), sizeOf(result)) + args.reduce<number>((sum, arg) => sum + sizeOf(arg), 1);
/** Methods of a string that take an expression and run it over the whole of it. */
const EXPRESSION_METHODS = ['match', 'matchAll', 'replace', 'replaceAll', 'search', 'split'];

export interface Counted<T> {
  result: T;
  /** Characters of the packages' own source (and of `also`) that ran, each as often as it ran. */
  code: number;
  /** Steps of the matcher. */
  matching: number;
  /** Characters and entries the built-in methods ran over. */
  builtIn: number;
  /** Bytes of memory taken. */
  memory: number;
}

interface Taken {
  selfSize: number;
  children: Taken[];
}

interface Range {
  startOffset: number;
  endOffset: number;
  count: number;
}
interface Script {
  url: string;
  functions: { functionName: string; isBlockCoverage: boolean; ranges: Range[] }[];
}

const FLAGS = ['compilation-cache', 'turbofan', 'maglev'];
const COUNTED = /\/packages\/[^/]+\/src\//;

/** What a piece of work may take of each count, in millions. */
export type Room = Record<'code' | 'matching' | 'builtIn' | 'memory', number>;

/** The counts of a work in millions, as far as they are at or over twice `today`: `{}` when none. */
export function overTwice(counted: Room, today: Room): Partial<Room> {
  const over: Partial<Room> = {};
  for (const kind of ['code', 'matching', 'builtIn', 'memory'] as const) {
    const millions = counted[kind] / 1_000_000;
    if (!(millions < 2 * today[kind])) over[kind] = millions;
  }
  return over;
}

export class WorkCounter {
  readonly #session = new Session();
  readonly #also: RegExp | null;

  /**
   * `also`: the address of scripts to count beside the packages' own, such as a parser that does most
   * of the work. A module of `node_modules` is not loaded anew by `vi.resetModules()`, so nothing of
   * the test file may have loaded it before `start()`; the count says so if something has.
   */
  constructor(also: RegExp | null = null) {
    this.#also = also;
  }

  /**
   * Call it before `vi.resetModules()` and the import of the code to count: V8 counts the blocks of
   * what it compiles from now on, and without its cache it compiles again what is loaded already.
   * The optimizing compilers are off meanwhile: V8 does not count the calls of optimized code, and a
   * function without a call loses the counts of its blocks too.
   */
  start(): void {
    for (const flag of FLAGS) setFlagsFromString(`--no-${flag}`);
    this.#session.connect();
    this.#post('Profiler.enable');
    this.#post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  }

  stop(): void {
    try {
      this.#post('Profiler.stopPreciseCoverage');
    } finally {
      this.#session.disconnect();
      // `maglev` stays off: Node 22 has it off by itself, and V8 does not say what it was.
      for (const flag of FLAGS) if (flag !== 'maglev') setFlagsFromString(`--${flag}`);
    }
  }

  /** The answer is there when `post` returns: the inspector of the own thread is synchronous. */
  #post(method: string, params: object = {}): unknown {
    let answer: unknown;
    let failed: Error | null = new Error(`work: no answer to ${method}`);
    this.#session.post(method, params, (error, result) => {
      failed = error;
      answer = result;
    });
    if (failed) throw failed;
    return answer;
  }

  /**
   * How many characters of the packages' own source ran since the last call. Not the sum of the
   * counts: V8 joins a block to the one around it when both ran equally often.
   */
  #codeRun(): number {
    const { result } = this.#post('Profiler.takePreciseCoverage') as { result: Script[] };
    let run = 0;
    let others = 0;
    for (const { url, functions } of result) {
      const other = this.#also?.test(url) === true;
      if (!other && !COUNTED.test(url)) continue;
      if (other) others += 1;
      for (const { functionName, isBlockCoverage, ranges } of functions) {
        if (!isBlockCoverage && ranges.some(({ count }) => count > 0) && functionName !== '') {
          throw new Error(`work: ${functionName} was compiled before the counter started`);
        }
        // The ranges of a function come nested: the first holds the others, each its own parts.
        const around: Range[] = [];
        for (const range of ranges) {
          const { startOffset, endOffset, count } = range;
          while (around.length > 0 && (around.at(-1) as Range).endOffset <= startOffset)
            around.pop();
          run += (count - (around.at(-1)?.count ?? 0)) * (endOffset - startOffset);
          around.push(range);
        }
      }
    }
    if (run === 0) throw new Error('work: nothing under packages/<name>/src ran');
    if (this.#also && others === 0) throw new Error(`work: no script is ${this.#also}`);
    return run;
  }

  /** The bytes `work` takes: each object by itself with `every` 1, else a sample every so many bytes. */
  #memoryOf(work: () => unknown, every: number): number {
    this.#post('HeapProfiler.startSampling', {
      samplingInterval: every,
      stackDepth: 1,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    let taken: { profile: { head: Taken } };
    try {
      work();
    } finally {
      taken = this.#post('HeapProfiler.stopSampling') as typeof taken;
    }
    const sum = (node: Taken): number =>
      node.children.reduce((total, child) => total + sum(child), node.selfSize);
    return sum(taken.profile.head);
  }

  /**
   * Runs `work` twice, the second time for its memory. Past `limit` steps outside its own code it is
   * stopped with a `WorkLimitError`, so that an expression that backtracks without end fails instead
   * of hanging.
   */
  count<T>(work: () => T, limit: number): Counted<T> {
    // Forgets what ran before.
    this.#post('Profiler.takePreciseCoverage');
    const steps = this.#stepsOf(work, limit);
    const code = this.#codeRun();
    return { ...steps, code, memory: this.#memoryOf(work, 1) };
  }

  /**
   * The four counts for a large input, where `count` takes a minute: its matcher runs on V8's slow
   * compiler. Here `work` runs for its code and its memory (a sample every 4 kB on average: 24 MB
   * are true to about two hundredths; with one every 32 kB they were true to five only, and twice
   * the work was now and then 2.2 times), and `same` for the other two with the fast compilers on.
   * `same` must do the same
   * on a copy of the modules loaded before `start()`, and give the same answer: V8 no longer counts what they have optimized.
   */
  countLarge<T>(work: () => T, same: () => T, limit: number): Counted<T> {
    this.#post('Profiler.takePreciseCoverage');
    const result = work();
    const code = this.#codeRun();
    setFlagsFromString('--turbofan');
    let steps: { result: T; matching: number; builtIn: number };
    try {
      steps = this.#stepsOf(same, limit);
    } finally {
      setFlagsFromString('--no-turbofan');
    }
    if (!isDeepStrictEqual(steps.result, result))
      throw new Error('work: `same` gave another answer');
    const { matching, builtIn } = steps;
    return { result, code, matching, builtIn, memory: this.#memoryOf(work, 4_096) };
  }

  /** Runs `work` and counts its steps of matching and what the built-in methods run over. */
  #stepsOf<T>(work: () => T, limit: number): { result: T; matching: number; builtIn: number } {
    let matching = 0;
    let builtIn = 0;
    // True while the counter itself or the inside of a built-in runs.
    let inside = false;
    const guard = () => {
      if (matching + builtIn > limit) throw new WorkLimitError(`more than ${limit} steps`);
    };
    const spend = (steps: number) => {
      matching += steps;
      guard();
    };
    const native = RegExp.prototype.exec;
    /** Counts one search of `re`, as the engine is about to do it. */
    const countSearch = (re: RegExp, text: string, from: number) => {
      const mine = matchOf(re, text, from, spend);
      const { probe } = partsOf(re);
      probe.lastIndex = from;
      const real = native.call(probe, text);
      const same = real ? mine?.index === real.index && mine.end === probe.lastIndex : !mine;
      if (!same) throw new Error(`work: the counter and the engine disagree on ${re}`);
      return mine;
    };
    const countAll = (re: RegExp, text: string, once: boolean) => {
      for (let from = 0; from <= text.length; ) {
        const found = countSearch(re, text, from);
        if (!found || once) return;
        from = found.end === found.index ? found.end + 1 : found.end;
      }
    };
    /** Runs the counter's own part of a call without counting it. */
    const aside = <R>(part: () => R): R => {
      inside = true;
      try {
        return part();
      } finally {
        inside = false;
      }
    };
    /** Functions handed to a built-in are the code under test again. */
    const handedOver = (args: unknown[]) =>
      args.map((arg) =>
        typeof arg === 'function'
          ? function (this: unknown, ...given: unknown[]) {
              inside = false;
              try {
                return (arg as Method).apply(this, given);
              } finally {
                inside = true;
              }
            }
          : arg,
      );
    const undo: (() => void)[] = [];
    const wrap = (
      home: object,
      name: string | symbol,
      cost: (self: never, args: unknown[], result: unknown) => number,
      ahead?: (self: never, args: unknown[]) => void,
    ) => {
      const was = Object.getOwnPropertyDescriptor(home, name) as PropertyDescriptor;
      const method = was.value as Method;
      const counted: Method = function (...args) {
        if (inside) return method.apply(this, args);
        return aside(() => {
          ahead?.(this as never, args);
          const result = method.apply(
            this,
            args.some((arg) => typeof arg === 'function') ? handedOver(args) : args,
          );
          builtIn += cost(this as never, args, result);
          guard();
          return result;
        });
      };
      undo.push(() => Object.defineProperty(home, name, was));
      Object.defineProperty(home, name, { ...was, value: counted });
    };
    const methodsOf = (home: object): string[] =>
      Object.getOwnPropertyNames(home).filter(
        (name) =>
          name !== 'constructor' &&
          typeof Object.getOwnPropertyDescriptor(home, name)?.value === 'function',
      );

    let result: T;
    try {
      // First, while the methods this uses itself are not counted yet.
      for (const name of methodsOf(TYPED)) {
        // `toString` is the very function of arrays, counted there.
        if (name !== 'toString') wrap(TYPED, name, (TYPED_COST[name] ?? wholeCost) as never);
      }
      for (const name of ['slice', 'transfer', 'transferToFixedLength']) {
        const cost = (_self: never, _args: unknown[], made: unknown) =>
          (made as ArrayBuffer).byteLength + 1;
        wrap(ArrayBuffer.prototype, name, cost);
      }
      for (const type of MADE) {
        const was = Object.getOwnPropertyDescriptor(globalThis, type.name) as PropertyDescriptor;
        undo.push(() => Object.defineProperty(globalThis, type.name, was));
        const counted: object = new Proxy(type, {
          construct(target, args, from) {
            const made = Reflect.construct(target, args, from === counted ? target : from);
            if (!inside) {
              builtIn += madeCost(args, made);
              guard();
            }
            return made;
          },
        });
        // A browser's page in a test may have it as an accessor.
        Object.defineProperty(globalThis, type.name, {
          value: counted,
          writable: true,
          configurable: true,
          enumerable: was.enumerable ?? false,
        });
      }
      wrap(TYPED, Symbol.iterator, ((self: Uint8Array) => self.length + 1) as never);
      const names = methodsOf(String.prototype);
      const listNames = methodsOf(Array.prototype);
      for (const name of names) {
        if (['toString', 'valueOf'].includes(name)) continue;
        const cost = STRING_COST[name] ?? wholeCost;
        const expression = EXPRESSION_METHODS.includes(name);
        wrap(String.prototype, name, cost as never, (self: never, args) => {
          const [re] = args;
          if (!expression || !(re instanceof RegExp)) return;
          const once = name === 'search' || (!re.global && ['match', 'replace'].includes(name));
          countAll(re, String(self), once);
        });
      }
      for (const name of listNames) {
        const cost = ARRAY_COST[name] ?? wholeCost;
        wrap(Array.prototype, name, cost as never);
      }
      const whole = (self: { length: number }) => self.length + 1;
      wrap(String.prototype, Symbol.iterator, whole as never);
      wrap(Array.prototype, Symbol.iterator, whole as never);
      for (const name of ['exec', 'test']) {
        wrap(
          RegExp.prototype,
          name,
          () => 1,
          (self: never, args) => {
            const re = self as RegExp;
            countSearch(re, String(args[0]), re.global || re.sticky ? re.lastIndex : 0);
          },
        );
      }
      result = work();
    } finally {
      inside = true;
      for (const back of undo.reverse()) back();
    }
    return { result, matching, builtIn };
  }
}
