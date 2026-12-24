// What a right answer to everything asked reaches on fixture tables (SPEC Q40.66): the rules and the
// stand-in's right answers through the real call. A ceiling, not a quality reading: no model is asked.
//
// Only figures and codes leave this file for the held-out and the fresh tables; the place of a miss
// is given for the other tables alone (`Miss.place`), and the caller decides whether to show it.
import { detectColumns, type IntakePlan, planIssues, planSchema } from '@erp/intake';
import { type FixtureTable, toTable } from '../../../intake/test/fixtures/index.ts';
import type { TableScore } from '../../../intake/test/score-tables.ts';
import { askableColumns, MAX_COLUMNS_ASKED } from '../../src/intake/ai-map-request.ts';
import { expectedAnswer, intakeMapInput, mappedOf, scoreFiles } from './intake-map-checks.ts';
import { type MapFile, type MapRun, mapFile } from './intake-map-run.ts';
import type { EvalWorld } from './world.ts';

/** KIMP2's targets, in percent (autobuild/SPEC.md, the KPI table). */
export const TARGET = { type: 90, right: 85, wrong: 2 } as const;

/** Fixture tables as one file, offered as the cases are: examples sent, new fields allowed. */
export function fileOf(tables: readonly FixtureTable[]): MapFile {
  const input = intakeMapInput({
    id: 'intake.map.fixture-tables',
    kind: 'quality',
    task: 'intake.map',
    tables: [],
    samples: 'examples',
    targets: { without: [], options: [] },
    allowNewFields: true,
    standIn: 'expected',
    expect: { namesNever: [], fieldNever: [], typeNever: [], columns: {} },
  });
  const own = tables.map((fixture) => {
    const table = toTable(fixture);
    return { table, profiles: detectColumns(table) };
  });
  return { ...input, tables: own, allowNewFields: true };
}

/** The tables in files of `size`, in their order; no file has two tables of one name. */
export function filesOf(tables: readonly FixtureTable[], size: number): FixtureTable[][] {
  const left = [...tables];
  const files: FixtureTable[][] = [];
  while (left.length > 0) {
    const file: FixtureTable[] = [];
    for (let at = 0; at < left.length && file.length < size; ) {
      const table = left[at] as FixtureTable;
      if (file.some(({ name }) => name === table.name)) at += 1;
      else file.push(...left.splice(at, 1));
    }
    files.push(file);
  }
  return files;
}

export interface CeilingRun {
  tables: readonly FixtureTable[];
  run: MapRun;
  /** By table, the columns some call asked about. */
  asked: ReadonlyMap<string, ReadonlySet<string>>;
  /** The tables whose type some call asked. */
  typeAsked: ReadonlySet<string>;
  /** The columns the rules left to ask. */
  askable: number;
  /** The characters of the right answer, by call. */
  answers: readonly number[];
}

/** One file with the right answer to everything it asks. */
export async function runRight(
  world: EvalWorld,
  tables: readonly FixtureTable[],
): Promise<CeilingRun> {
  const asked = new Map<string, Set<string>>();
  const typeAsked = new Set<string>();
  const answers: number[] = [];
  const file = fileOf(tables);
  const run = await mapFile(world, file, {
    live: false,
    standIn: (_, now) => {
      for (const { source, typeOpen, columns } of now) {
        if (typeOpen) typeAsked.add(source);
        const own = asked.get(source) ?? new Set<string>();
        for (const column of columns) own.add(column);
        asked.set(source, own);
      }
      const object = expectedAnswer(tables, now, true);
      answers.push(JSON.stringify(object).length);
      return { object };
    },
  });
  const askable = [...askableColumns({ tables: file.tables, ...run.rules }).values()];
  return {
    tables,
    run,
    asked,
    typeAsked,
    askable: askable.reduce((sum, columns) => sum + columns.length, 0),
    answers,
  };
}

/** The files in their order; of an error only its class is told, for its text may quote a cell. */
export async function runAll(
  world: EvalWorld,
  files: readonly (readonly FixtureTable[])[],
): Promise<CeilingRun[]> {
  const runs: CeilingRun[] = [];
  for (const tables of files) {
    try {
      runs.push(await runRight(world, tables));
    } catch (error) {
      throw new Error(`a file threw: ${error instanceof Error ? error.name : 'no error'}`);
    }
  }
  return runs;
}

/** Whether a plan has the shape of one and no error against its file and the targets. */
export function isValidPlan(tables: readonly FixtureTable[], plan: IntakePlan): boolean {
  if (!planSchema.safeParse(plan).success) return false;
  const file = fileOf(tables);
  const against = { tables: file.tables.map(({ table }) => table), targets: file.targets };
  return planIssues(plan, against).every(({ level }) => level !== 'error');
}

// ---- what the right answers did not reach

export interface Miss {
  /** `<table id> <header>`, for the tables that may be shown. */
  place: string;
  /** The merge's code for it, or what else became of it. */
  code: string;
}

/** The right answers that are not in the plan, and the fields wrong that the rules had not wrong. */
export function missesOf({ tables, run, asked, typeAsked }: CeilingRun): Miss[] {
  return tables.flatMap((table) => {
    const after = mappedOf(run.result.plan, table);
    const before = mappedOf(run.rules.plan, table);
    const isTypeRight = after.typeKey === table.type;
    const own = run.dropped.filter((one) => one.table === table.name);
    const codeOf = (column: string | null) =>
      own.find((one) => one.column === column)?.code ?? 'no_code';
    const misses: Miss[] = [];
    if (typeAsked.has(table.name) && !isTypeRight) {
      misses.push({ place: `${table.id} (type)`, code: codeOf(null) });
    }
    table.columns.forEach((column, n) => {
      const place = `${table.id} ${column}`;
      const want = table.expect[n]?.field ?? null;
      const got = after.fields[n] ?? null;
      const isRight = got === want && (got === null || isTypeRight);
      if (isRight) return;
      if (got !== null) {
        // Under another type the same key is another field.
        const same = before.fields[n] === got && before.typeKey === after.typeKey;
        if (!same) misses.push({ place, code: 'newly_wrong' });
        else if (want !== null && asked.get(table.name)?.has(column)) {
          // The rules' wrong field stands although the right one was answered.
          misses.push({ place, code: codeOf(column) });
        }
      } else if (asked.get(table.name)?.has(column)) misses.push({ place, code: codeOf(column) });
    });
    return misses;
  });
}

/** The columns with a field that is not right in the end and that no call asked about. */
export function neverAsked({ tables, run, asked }: CeilingRun): Miss[] {
  return tables.flatMap((table) => {
    const after = mappedOf(run.result.plan, table);
    return table.columns.flatMap((column, n): Miss[] => {
      const want = table.expect[n]?.field ?? null;
      if (want === null || after.fields[n] === want) return [];
      if (asked.get(table.name)?.has(column)) return [];
      const code = after.fields[n] === null ? 'never_asked' : 'settled_wrong';
      return [{ place: `${table.id} ${column}`, code }];
    });
  });
}

// ---- the figures

const planScore = (runs: readonly CeilingRun[], planOf: (run: MapRun) => IntakePlan): TableScore =>
  scoreFiles(
    runs.flatMap(({ tables }) => tables),
    runs.flatMap(({ tables, run }) => tables.map((table) => mappedOf(planOf(run), table))),
  );

/** With the stand-in's right answers. */
export const rightScore = (runs: readonly CeilingRun[]) =>
  planScore(runs, (run) => run.result.plan);
/** What the rules alone made of the same files. */
export const rulesScore = (runs: readonly CeilingRun[]) => planScore(runs, (run) => run.rules.plan);

/**
 * How many columns that expect no field name a record of another table of their file. A fixture table
 * is judged by itself, so the scorer counts such a reference as wrong; it need not be.
 */
export const linksOf = (runs: readonly CeilingRun[], planOf: (run: MapRun) => IntakePlan) =>
  runs
    .flatMap(({ tables, run }) =>
      tables.map((table) => {
        const object = planOf(run).objects.find(({ source }) => source === table.name);
        return (object?.fields ?? []).filter(
          ({ from, transform }) =>
            transform.kind === 'reference' &&
            'column' in from &&
            (table.expect[table.columns.indexOf(from.column)]?.field ?? null) === null,
        ).length;
      }),
    )
    .reduce((sum, count) => sum + count, 0);

/** One line of figures; `targets` puts KIMP2's beside them and says where one is missed. */
export function scoreLine(name: string, score: TableScore, targets = false): string {
  const { typeShare, typeRight, tables, rightShare, right, withField, wrongShare, wrong } = score;
  const against = (isMet: boolean, target: string) =>
    targets ? `, target ${target}${isMet ? '' : ' MISSED'}` : '';
  return [
    `${name}: type ${typeShare} % (${typeRight} of ${tables}${against(typeShare >= TARGET.type, `${TARGET.type} %`)})`,
    `right ${rightShare} % (${right} of ${withField}${against(rightShare >= TARGET.right, `${TARGET.right} %`)})`,
    `wrong ${wrongShare} % (${wrong}${against(wrongShare <= TARGET.wrong, `at most ${TARGET.wrong} %`)})`,
    `wrongTypes ${score.wrongTypes}, openTypes ${score.openTypes}`,
  ].join(', ');
}

/** How many files took no call, 1, 2, and 3 or more, and what was asked in them. */
export function callsLine(name: string, runs: readonly CeilingRun[]): string {
  const count = (is: (turns: number) => boolean) => runs.filter(({ run }) => is(run.turns)).length;
  const columns = runs.reduce(
    (sum, { asked }) => sum + [...asked.values()].reduce((own, set) => own + set.size, 0),
    0,
  );
  const most = Math.max(0, ...runs.map(({ run }) => run.turns));
  const over = runs.filter(({ run, askable }) => {
    return run.turns > Math.ceil(askable / MAX_COLUMNS_ASKED);
  }).length;
  return (
    `${name}: ${runs.length} files; calls 0: ${count((n) => n === 0)}, 1: ${count((n) => n === 1)}, ` +
    `2: ${count((n) => n === 2)}, 3 and more: ${count((n) => n >= 3)} (most ${most}, ` +
    `${over} files above one call for every ${MAX_COLUMNS_ASKED} open columns); columns asked ${columns}`
  );
}

/** The size of the right answers; four characters are taken for a token. */
export function answerLine(name: string, runs: readonly CeilingRun[]): string {
  const sizes = runs.flatMap(({ answers }) => answers);
  const most = Math.max(0, ...sizes);
  const mean = Math.round(sizes.reduce((sum, size) => sum + size, 0) / Math.max(1, sizes.length));
  const said = (size: number) => `${size} characters (${Math.ceil(size / 4)} tokens)`;
  return `${name}: the right answer of a call has ${said(mean)}, the largest ${said(most)}`;
}

/** The codes of misses with their counts, for tables nobody may read. */
export function codesOf(misses: readonly Miss[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const { code } of misses) counts[code] = (counts[code] ?? 0) + 1;
  return counts;
}
