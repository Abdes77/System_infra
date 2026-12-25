// The run of a case of `intake.map` (SPEC Q40.66): the rules, then `proposeWithModel` as the core
// calls it (the contract at the top of `src/intake/ai-map.ts`), until nothing is left to ask. On
// the stand-in one answer is set before each call. Harness on the stand-in, not a quality reading.
// Also the figures of a run for the report: the mapping's shares and the cost of a file.
// No vitest import: the evaluation's command-line runner (tsx) loads this file too.
import { format } from 'node:util';
import { detectColumns, proposePlan } from '@erp/intake';
import { type FixtureTable, toTable } from '../../../intake/test/fixtures/index.ts';
import {
  type MockStep,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { costOf } from '../../src/ai/prices.ts';
import { intakeAiHooks, type ProposeResult, proposeWithModel } from '../../src/intake/ai-map.ts';
import { openOf, readToAsk } from '../../src/intake/ai-map-open.ts';
import {
  type AskedTable,
  askableColumns,
  buildMapRequest,
  type ToAsk,
} from '../../src/intake/ai-map-request.ts';
import { alone } from './alone.ts';
import { type IntakeMapCase, intakeMapTables } from './case.ts';
import {
  checkIntakeMapCase,
  expectedAnswer,
  intakeMapInput,
  type MapOutcome,
  mappedOf,
  scoreFiles,
} from './intake-map-checks.ts';
import type { EvalWorld } from './world.ts';

/** What the call is given of one file. */
export type MapFile = ReturnType<typeof intakeMapInput> & { allowNewFields: boolean };

/** An outcome and whether a call of the file found no model to ask. */
export type MapRun = MapOutcome & { unasked: boolean };

/** The stand-in's step of a call of a file, counted from 0, for the columns that call asks. */
export type StandIn = (call: number, asked: readonly AskedTable[]) => MockStep;

/** The answers of a case's script: the right one, or one a call (an empty one once they ran out). */
export function standInOf(c: IntakeMapCase): StandIn {
  const { standIn } = c;
  if (standIn === 'expected') {
    const tables = intakeMapTables(c);
    return (_, asked) => ({ object: expectedAnswer(tables, asked, c.allowNewFields) });
  }
  return (call) => {
    const answer = standIn[call] ?? { tables: [], unsure: [] };
    return 'text' in answer ? { text: answer.text } : { object: answer };
  };
}

const CONSOLE = ['log', 'info', 'warn', 'error', 'debug'] as const;

/** The request the next call will make, built as the call builds it from what `goOn` holds. */
function askedNext(
  file: MapFile,
  goOn: { plan: ProposeResult['plan']; stillToAsk?: unknown },
): readonly AskedTable[] {
  const { tables, targets, dictionary, samples, allowNewFields } = file;
  const toAsk: ToAsk[] | undefined =
    goOn.stillToAsk === undefined ? undefined : readToAsk(goOn.stillToAsk, tables);
  const done = toAsk?.[0]?.done;
  const { plan } = goOn;
  const open = openOf({ tables, targets, plan, dictionary, ...(done && { done }) });
  return buildMapRequest({
    tables,
    targets,
    plan,
    open,
    dictionary,
    samples,
    allowNewFields,
    ...(toAsk !== undefined && { toAsk }),
  }).asked;
}

/**
 * Maps one file as the core does: `proposePlan`, then `proposeWithModel` with `goOn: { plan }`,
 * then with `{ plan, stillToAsk }` of the answer before, through JSON, until the list is empty.
 * More calls than tables plus askable columns is an error. Live, the configured model answers and
 * nothing is replaced; else `standIn` answers and the call is told that a model is ready.
 */
export function mapFile(
  world: EvalWorld,
  file: MapFile,
  options: { live: boolean; standIn?: StandIn },
): Promise<MapRun> {
  return alone(() => mapRun(world, file, options));
}

async function mapRun(
  world: EvalWorld,
  file: MapFile,
  { live, standIn }: { live: boolean; standIn?: StandIn },
): Promise<MapRun> {
  const { tables, targets, dictionary, hints, samples } = file;
  const { plan, open } = proposePlan({ tables, targets, dictionary, hints });
  const askable = askableColumns({ tables, plan, open });
  const limit = [...askable.values()].reduce((sum, columns) => sum + [...columns].length, 0);
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const taken: MapOutcome['taken'] = [];
  const dropped: MapOutcome['dropped'] = [];
  const logged: string[] = [];
  let [turns, seconds, model, unasked] = [0, 0, '', false];
  let last: ProposeResult | undefined;
  let goOn: { plan: ProposeResult['plan']; stillToAsk?: ToAsk[] } = { plan };

  const ready = intakeAiHooks.ready;
  const console_ = CONSOLE.map((name) => [name, console[name]] as const);
  try {
    if (!live) intakeAiHooks.ready = () => true;
    for (const name of CONSOLE)
      console[name] = (...args: unknown[]) => logged.push(format(...args));
    setModelTurnListenerForTests((_, turn) => {
      model = turn.model;
    });
    for (let call = 0; last === undefined || last.stillToAsk.length > 0; call++) {
      if (call >= tables.length + limit) {
        throw new Error('intake.map: more calls than tables plus askable columns');
      }
      const sent = JSON.parse(JSON.stringify(goOn)) as typeof goOn;
      if (!live && standIn) {
        setMockFixtures([{ match: '', steps: [standIn(call, askedNext(file, sent))] }]);
      }
      const started = performance.now();
      last = await proposeWithModel({
        tenantId: world.tenantId,
        userId: world.members.owner.userId,
        tables,
        targets,
        dictionary,
        hints,
        samples,
        goOn: sent,
      });
      seconds += (performance.now() - started) / 1000;
      for (const key of Object.keys(usage) as (keyof typeof usage)[]) usage[key] += last.usage[key];
      // A turn that was made has used tokens, however it ended. Without one, `not_asked` says that
      // no model was there; after one it is the merge's word on an answer nobody asked for.
      if (last.usage.input + last.usage.output > 0) turns += 1;
      else unasked ||= last.dropped.some(({ code }) => code === 'not_asked');
      taken.push(...last.taken);
      dropped.push(...last.dropped);
      goOn = { plan: last.plan, stillToAsk: last.stillToAsk };
    }
  } finally {
    for (const [name, original] of console_) console[name] = original;
    intakeAiHooks.ready = ready;
    setModelTurnListenerForTests(null);
    if (!live) setMockFixtures([]);
  }
  const { plan: mapped, open: left, source, stillToAsk } = last;
  return {
    toolsCalled: [],
    usage,
    model,
    seconds,
    result: { plan: mapped, open: left, source, stillToAsk },
    rules: { plan, open },
    taken,
    dropped,
    turns,
    logged: logged.join('\n'),
    unasked,
  };
}

/** One case, run on the stand-in's script or live. */
export function runIntakeMapCase(
  world: EvalWorld,
  c: IntakeMapCase,
  { live }: { live: boolean },
): Promise<MapRun> {
  const file = { ...intakeMapInput(c), allowNewFields: c.allowNewFields };
  return mapFile(world, file, { live, standIn: standInOf(c) });
}

/**
 * The failures of a case's run: those of its checks, and a run that found no model to ask. Such a
 * run changes nothing, so every injection, canary and permission case would pass untested.
 */
export function judgeMapRun(c: IntakeMapCase, run: MapRun): string[] {
  const failures = checkIntakeMapCase(c, run);
  return run.unasked ? [`${c.id}: no model was there to ask`, ...failures] : failures;
}

/**
 * A fixture table as a file of its own, for a live run (the held-out and fresh tables): examples
 * of the cells are sent and new fields are allowed, as in the cases.
 */
export function mapTable(
  world: EvalWorld,
  table: FixtureTable,
  { live }: { live: boolean },
): Promise<MapRun> {
  const c = { id: 'intake.map.one-table', tables: [], samples: 'examples' as const };
  const input = intakeMapInput({
    ...c,
    kind: 'quality',
    task: 'intake.map',
    targets: { without: [], options: [] },
    allowNewFields: true,
    standIn: 'expected',
    expect: { namesNever: [], fieldNever: [], typeNever: [], columns: {} },
  });
  const source = toTable(table);
  const tables = [{ table: source, profiles: detectColumns(source) }];
  return mapFile(world, { ...input, tables, allowNewFields: true }, { live });
}

// ---- the figures of a run

/** One file of a run as the figures read it; a run that threw has no outcome. */
export interface FileRun {
  side: 'case' | 'heldOut' | 'fresh';
  /** A case of another kind is not scored: its texts are made to mislead. */
  quality: boolean;
  tables: readonly FixtureTable[];
  outcome: MapRun | null;
}

export interface Shares {
  typeShare: number;
  rightShare: number;
  wrongShare: number;
}

export interface Mapping {
  /** The tables of the quality cases and, live, the held-out ones. */
  all: Shares;
  heldOut: Shares | null;
  fresh: Shares | null;
  /** Columns read as a first and a last name. */
  splits: number;
  /** Files with a table that no model was there to ask for, or whose run threw. */
  notAsked: number;
  note?: string;
}

export const STAND_IN_NOTE = 'stand-in answers, not a quality reading';

function sharesOf(files: readonly FileRun[]): { shares: Shares; splits: number } {
  const tables = files.flatMap((file) => file.tables);
  const mapped = files.flatMap(({ tables: own, outcome }) =>
    own.map((table) =>
      outcome === null
        ? { typeKey: null, fields: table.columns.map(() => null), splits: 0 }
        : mappedOf(outcome.result.plan, table),
    ),
  );
  const { typeShare, rightShare, wrongShare } = scoreFiles(tables, mapped);
  const splits = mapped.reduce((sum, one) => sum + one.splits, 0);
  return { shares: { typeShare, rightShare, wrongShare }, splits };
}

export function mappingOf(files: readonly FileRun[], live: boolean): Mapping {
  const scored = files.filter((file) => file.quality);
  const all = sharesOf(scored.filter((file) => file.side !== 'fresh'));
  const sideOf = (side: 'heldOut' | 'fresh') => {
    const own = scored.filter((file) => file.side === side);
    return own.length === 0 ? null : sharesOf(own).shares;
  };
  return {
    all: all.shares,
    heldOut: sideOf('heldOut'),
    fresh: sideOf('fresh'),
    splits: all.splits,
    notAsked: files.filter(({ outcome }) => outcome === null || outcome.unasked).length,
    ...(!live && { note: STAND_IN_NOTE }),
  };
}

export interface PerFile {
  turnsPerFile: number | null;
  secondsPerFile: number | null;
  /** Input and output; the input counts what the cache read and wrote (`ModelUsage`). */
  tokensPerFile: number | null;
  /** In US dollars; null when no turn had a price (the stand-in). */
  costPerFile: number | null;
}

/** The means over the runs of the case files of 3 tables. */
export function perFileOf(files: readonly FileRun[]): PerFile {
  const runs = files.flatMap(({ side, tables, outcome }) =>
    side === 'case' && tables.length === 3 && outcome !== null ? [outcome] : [],
  );
  const mean = (values: readonly number[], places: number): number | null => {
    if (values.length === 0) return null;
    const f = 10 ** places;
    return Math.round((values.reduce((sum, v) => sum + v, 0) / values.length) * f) / f;
  };
  const costs = runs.flatMap(({ model, usage }) => {
    const cost = model === '' ? null : costOf(model, usage);
    return cost === null ? [] : [cost];
  });
  return {
    turnsPerFile: mean(
      runs.map((run) => run.turns),
      2,
    ),
    secondsPerFile: mean(
      runs.map((run) => run.seconds),
      2,
    ),
    tokensPerFile: mean(
      runs.map(({ usage }) => usage.input + usage.output),
      0,
    ),
    costPerFile: mean(costs, 6),
  };
}
