// Reads the case files of @erp/automations: `load('choose.json')` answers plain objects typed with
// `src/contract.ts`. The files are the specification of the functions; nothing here works an
// expected answer out. How a value is written in the files:
//   { "from": "<name>", "set": { "trial.full": true, "figures.0.mean": 0.2 } }
//       the start of that name in `starts.json` with changes (`set` may be left out). A path is
//       dotted, a number is an index, the value replaces what is there. Every part of a path but
//       the last must exist. As the content of `contents.json` the start "base" is the base of the
//       definition of that case.
//   { "$number": "-Infinity" }    a number JSON cannot hold: Infinity, -Infinity or NaN
//   { "$repeat": ["a", 8000] }    that text, repeated so many times
import { readFileSync } from 'node:fs';
import type {
  Act,
  ActAnswer,
  AutomationDef,
  AutomationState,
  Choice,
  ChooseInput,
  ContentProblem,
  FigureDef,
  NextStep,
  ReturnCause,
  ReturnFacts,
  StaffLimits,
  StageFacts,
  StageTotals,
} from '../../src/contract.ts';

export interface Case<In, Out> {
  id: string;
  clause: string;
  say: string;
  in: In;
  out: Out;
}
export interface CaseFile<C> {
  about: string;
  cases: C[];
}

export interface Starts {
  about: string;
  definitions: Record<string, AutomationDef>;
  states: Record<string, AutomationState>;
  returnFacts: Record<string, ReturnFacts>;
  stageFacts: Record<string, StageFacts>;
}

export interface ChooseOut {
  drawOpen: boolean;
  number: number;
  /** The own base, or the number of the version whose content it is. */
  content: 'base' | number;
  why: Choice['why'];
  counted: boolean;
}
export type ReturnAnswer = null | { cause: ReturnCause; code: string } | { stay: 'elsewhere' };

type Stage = 1 | 2 | 3 | 4;
/** The functions of `numbers.json`: their arguments by name, and their answer. */
export interface NumberFns {
  splitLeast: { args: { share: number; index: number }; out: number };
  tenantsOnNew: { args: { stage: Stage; total: number }; out: number };
  armOfTenant: { args: { place: number; stage: Stage; tenants: number }; out: 'new' | 'old' };
  stageMost: {
    args: { early: FigureDef; before: { mean: number; notZero: number } };
    out: number | null;
  };
  burstLeast: {
    args: { highest: number; daysOfHistory: number; yesterday: number | null };
    out: number | null;
  };
  harm: {
    args: {
      stages: StageTotals[];
      p: {
        mean: number;
        type: FigureDef['type'];
        better: FigureDef['better'];
        nonZero?: { new: number; old: number };
      };
    };
    out: { enough: boolean; harm: number; lower: number; worse: boolean };
  };
  harmOfTenants: {
    args: { changes: { new: number[]; old: number[] }; better: FigureDef['better'] };
    out: { enough: boolean; worse: boolean };
  };
}
/** `near`: numbers of the answer are compared by distance, at most this far apart. */
export type NumberCase<F extends keyof NumberFns = keyof NumberFns> = {
  [K in F]: Case<{ fn: K; args: NumberFns[K]['args'] }, NumberFns[K]['out'] | 'throws'> & {
    near?: number;
  };
}[F];

export interface CaseFiles {
  'starts.json': Starts;
  'definitions.json': CaseFile<Case<AutomationDef, 'ok' | 'throws'>>;
  'contents.json': CaseFile<
    Case<{ definition: AutomationDef; content: unknown }, 'ok' | ContentProblem[]>
  >;
  'acts.json': CaseFile<
    Case<{ definition: AutomationDef; limits: StaffLimits; act: Act }, ActAnswer>
  >;
  'choose.json': CaseFile<
    Case<
      { definition: AutomationDef; state: AutomationState | null; input: ChooseInput },
      ChooseOut
    >
  >;
  'return.json': CaseFile<Case<ReturnFacts, ReturnAnswer>>;
  'next.json': CaseFile<Case<StageFacts, NextStep | 'throws'>>;
  'numbers.json': CaseFile<NumberCase>;
}

type Members = Record<string, unknown>;
type StartGroup = 'definitions' | 'states' | 'returnFacts' | 'stageFacts';

const isObject = (value: unknown): value is Members =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** An own member, also one called `__proto__`. */
function put(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

const NUMBERS: Record<string, number> = {
  Infinity: Number.POSITIVE_INFINITY,
  '-Infinity': Number.NEGATIVE_INFINITY,
  NaN: Number.NaN,
};

/** A deep copy with the numbers and texts JSON does not hold put in their places. */
function revive(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(revive);
  if (!isObject(value)) return value;
  if (Object.hasOwn(value, '$number')) {
    const found = Object.entries(NUMBERS).find(([name]) => name === value.$number);
    if (!found) throw new Error(`"${String(value.$number)}" is no name of a number`);
    return found[1];
  }
  if (Object.hasOwn(value, '$repeat')) {
    const [text, times] = value.$repeat as [string, number];
    return text.repeat(times);
  }
  const copy = {};
  for (const [key, member] of Object.entries(value)) put(copy, key, revive(member));
  return copy;
}

/** Puts `value` at the dotted `path` of `target`. */
export function change(target: unknown, path: string, value: unknown): void {
  const keys = path.split('.');
  const last = keys.pop() ?? '';
  let place = target;
  for (const key of keys) {
    if (typeof place !== 'object' || place === null || !Object.hasOwn(place, key)) {
      throw new Error(`the path "${path}" does not exist: "${key}"`);
    }
    place = (place as Members)[key];
  }
  if (typeof place !== 'object' || place === null) {
    throw new Error(`the path "${path}" does not exist: nothing can hold "${last}"`);
  }
  if (Array.isArray(place) && !(/^\d+$/.test(last) && Number(last) <= place.length)) {
    throw new Error(`the path "${path}" does not exist: "${last}" is no place of the list`);
  }
  put(place, last, value);
}

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));

const START_GROUPS: readonly StartGroup[] = ['definitions', 'states', 'returnFacts', 'stageFacts'];

/** `{ from, set }` as a value of its own; anything else as it stands. */
function build(written: unknown, startOf: (name: string) => unknown): unknown {
  if (!isObject(written) || !Object.hasOwn(written, 'from')) return revive(written);
  const { from, set = {}, ...others } = written;
  if (typeof from !== 'string' || !isObject(set) || Object.keys(others).length > 0) {
    throw new Error('a start is written { "from": "<name>", "set": { … } }');
  }
  const value = revive(startOf(from));
  for (const [path, member] of Object.entries(set)) change(value, path, revive(member));
  return value;
}

/** One `in` as it is written, with its starts and changes put together. */
function buildIn(file: string, written: unknown, starts: Members): unknown {
  const from = (group: StartGroup) => (name: string) => {
    const named = starts[group] as Members;
    if (!Object.hasOwn(named, name)) throw new Error(`${group} has no start "${name}"`);
    return named[name];
  };
  if (file === 'definitions.json') return build(written, from('definitions'));
  if (file === 'return.json') return build(written, from('returnFacts'));
  if (file === 'next.json') return build(written, from('stageFacts'));
  if (file === 'numbers.json') return revive(written);
  const { definition, content, state, input, ...others } = written as Members;
  const built: Members = { definition: build(definition, from('definitions')) };
  if (file === 'contents.json') {
    built.content = build(content, (name) => {
      if (name !== 'base') throw new Error(`a content has no start "${name}"`);
      return (built.definition as Members).base;
    });
  }
  if (file === 'choose.json') {
    const { remembered, ...rest } = input as Members;
    built.state = build(state, from('states'));
    built.input = { ...rest, remembered: build(remembered, from('states')) };
  }
  return { ...built, ...(revive(others) as Members) };
}

/** Every call reads the file again and answers objects nobody else holds. */
export function load<F extends keyof CaseFiles>(file: F): CaseFiles[F] {
  const starts = read('starts.json') as Members;
  if (file === 'starts.json') {
    const built: Members = { about: starts.about };
    for (const group of START_GROUPS) built[group] = revive(starts[group]);
    return built as unknown as CaseFiles[F];
  }
  const { cases, ...others } = read(file) as { cases: Case<unknown, unknown>[] };
  const built = cases.map((c) => {
    try {
      return { ...c, in: buildIn(file, c.in, starts), out: revive(c.out) };
    } catch (error) {
      throw new Error(`${file}, ${c.id}: ${(error as Error).message}`);
    }
  });
  return { ...others, cases: built } as unknown as CaseFiles[F];
}

/** The cases of `numbers.json` for one function. */
export function numbersOf<F extends keyof NumberFns>(fn: F): NumberCase<F>[] {
  return load('numbers.json').cases.filter((c) => c.in.fn === fn) as unknown as NumberCase<F>[];
}
