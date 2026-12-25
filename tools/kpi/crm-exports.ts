// KIMP1a (design part 40, M15): the fixture exports of known systems sent through the import.
// `--print` writes nothing; `--step <id>` writes autobuild/kpi.json and docs/KPI_LOG.md; `--gate`
// exits 1 while a system is below its target, a file is unread or an export has no profile.
// Run: pnpm exec tsx tools/kpi/crm-exports.ts [--print] [--gate] [--step <id>]

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { EXPORTS } from '../../templates/crm/intake/fixtures/index.ts';
import { crmProfiles, runExport } from '../seed/crm-exports-run.ts';
import { type SystemScore, score, TARGETS, type Tally } from '../seed/crm-exports-score.ts';
import { logRow } from './k3.mjs';
import { gateExit, isMain, repoRoot, writeReading } from './lib.mjs';

export const TARGET_TEXT =
  `for each system: ${TARGETS.recognised * 100} % of the tables recognised and ` +
  `${TARGETS.wrong} wrongly, ${TARGETS.rows * 100} % of the rows end as values or a coded issue, ` +
  `at least ${TARGETS.columns * 100} % of the columns right; every file read, every export with ` +
  'a profile';

export interface Measured {
  /** One for each system and, last, `all`. */
  scores: SystemScore[];
  /** Export and file: what went in by the tables of the generator. */
  unread: string[];
  /** The exports whose system has no profile. */
  noProfile: string[];
}

export async function measure(): Promise<Measured> {
  const profiles = crmProfiles();
  const runs = await Promise.all(EXPORTS.map((made) => runExport(made, { profiles })));
  return {
    scores: score(EXPORTS, runs),
    unread: runs.flatMap(({ id, unread }) => unread.map((file) => `${id}/${file}`)),
    noProfile: EXPORTS.filter(({ profile }) => !profiles.some(({ id }) => id === profile)).map(
      ({ id }) => id,
    ),
  };
}

// ---------- the figures as text ----------

/** In per cent with one decimal, rounded down: a miss never reads as 100. */
const percent = ({ right, of }: Tally) => (of === 0 ? 0 : Math.floor((right * 1000) / of) / 10);

const figuresOf = ({ counts, wrong }: SystemScore) => ({
  recognised: percent(counts.recognised),
  wrong,
  rows: percent(counts.rows),
  columns: percent(counts.columns),
});

function figureText({ counts, wrong }: SystemScore): string {
  const shown = (tally: Tally) => `${percent(tally)} % (${tally.right} of ${tally.of})`;
  return (
    `recognised ${shown(counts.recognised)}, wrong ${wrong}, rows ${shown(counts.rows)}, ` +
    `columns ${shown(counts.columns)}`
  );
}

const listed = (counts: Record<string, number>) =>
  Object.entries(counts)
    .map(([key, rows]) => `${key} ${rows}`)
    .join(', ') || 'none';
const limitText = ({ limits }: SystemScore) => `limits: ${listed(limits)}`;
const refusedText = ({ missingRequired: { rows, fields } }: SystemScore) =>
  `missing required: ${rows === 0 ? 'none' : `${rows} rows (${listed(fields)})`}`;
const names = (list: string[]) => list.join(', ') || 'none';

const systemsOf = ({ scores }: Measured) => scores.filter(({ system }) => system !== 'all');

function totalOf({ scores }: Measured): SystemScore {
  const total = scores.find(({ system }) => system === 'all');
  if (!total) throw new Error('no score of all systems');
  return total;
}

const passes = (measured: Measured) =>
  totalOf(measured).pass && measured.unread.length === 0 && measured.noProfile.length === 0;

export function reportLines(measured: Measured): string[] {
  const { scores, unread, noProfile } = measured;
  return [
    ...scores.flatMap((one) => [
      `${one.system}: ${figureText(one)}: ${one.pass ? 'met' : 'missed'}`,
      `  ${limitText(one)}`,
      `  ${refusedText(one)}`,
      // Those of `all` stand under their systems.
      ...(one.system === 'all' ? [] : one.misses).map(
        (miss) =>
          `  wrong column ${miss.export} ${miss.table} "${miss.column}" (${miss.key}), ` +
          `row ${miss.row}: expected ${miss.expected}, got ${miss.got}`,
      ),
    ]),
    `unread: ${names(unread)}`,
    `no profile: ${names(noProfile)}`,
    `READINGS ${JSON.stringify({
      ...Object.fromEntries(scores.map((one) => [one.system, figuresOf(one)])),
      unread,
      noProfile,
    })}`,
  ];
}

/** Writes the reading and its row of the KPI log under `root`. */
function write(measured: Measured, step: string, root: string, day: string) {
  const total = totalOf(measured);
  const detail = [
    ...systemsOf(measured).map(
      (one) => `${one.system}: ${figureText(one)}, ${limitText(one)}, ${refusedText(one)}`,
    ),
    `unread: ${names(measured.unread)}`,
    `no profile: ${names(measured.noProfile)}`,
  ].join('; ');
  const pass = passes(measured);
  const value = figuresOf(total);
  const reading = { value, target: TARGET_TEXT, pass, detail, notBuilt: undefined };
  writeReading('KIMP1a', reading, root);
  mkdirSync(join(root, 'docs'), { recursive: true }); // `logRow` writes into an existing folder
  const verdict = `target ${pass ? 'met' : 'missed'}`;
  logRow(
    root,
    `| ${day} | ${step} | KIMP1a | ${figureText(total)} | ${verdict}; ${detail.replaceAll('|', '/')} |`,
  );
}

// ---------- the command ----------

interface Flags {
  print: boolean;
  step: string | undefined;
}

/** Null for an unknown flag and for `--step` without a value. */
function readFlags(argv: readonly string[]): Flags | null {
  const flags: Flags = { print: false, step: undefined };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--print') flags.print = true;
    else if (argv[i] === '--step') {
      const value = argv[++i];
      if (value === undefined || !/^[\w.]+(?:-[\w.]+)*$/.test(value)) return null;
      flags.step = value;
    } else if (argv[i] !== '--gate') return null;
  }
  return flags;
}

export interface CommandOptions {
  measured?: () => Promise<Measured>;
  root?: string;
  out?: (line: string) => void;
}

/** What the command does with these arguments; gives its exit code. */
export async function run(argv: string[], options: CommandOptions = {}): Promise<number> {
  const {
    measured = measure,
    root = repoRoot,
    out = (line: string) => process.stdout.write(`${line}\n`),
  } = options;
  const flags = readFlags(argv);
  if (flags === null) {
    out('usage: tsx tools/kpi/crm-exports.ts [--print] [--gate] [--step <id>]');
    return 2;
  }
  const found = await measured();
  for (const line of reportLines(found)) out(line);
  if (flags.step !== undefined && !flags.print) {
    write(found, flags.step, root, new Date().toISOString().slice(0, 10));
  }
  return gateExit({ value: figuresOf(totalOf(found)), pass: passes(found) }, argv);
}

if (isMain(import.meta.url)) process.exitCode = await run(process.argv.slice(2));
