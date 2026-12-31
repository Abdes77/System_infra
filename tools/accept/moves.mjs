// `pnpm accept:moves [--only <id>[,<id>...]]` runs the suites about the move of a tenant to another
// database, one after the other (they share the test databases), and writes docs/acceptance/moves.json:
// an array of { id, command, result: "pass" | "fail" | "not built", exitCode, seconds, at, counts?,
// timedOut?, tail }, as docs/acceptance/suites.json has it.
//
// They are not in the acceptance run (docs/DECISIONS.md, TS6DS13c): nothing here reads or writes
// tools/accept/suites.json or docs/acceptance/suites.json.
//   - Exits 0 only when every suite of the run passed. A suite that fails, is cut off at its limit or is
//     missing (its script, or one of the paths it names) never has the result `pass`, and the suites
//     after it still run.
//   - A suite of tests passes only with a count of passed tests in its output and none failed or
//     skipped: Vitest leaves out a path that matches no file without a word.
//   - `--only` runs the named suites, in list order; the entries of the others stay.
//   - `move-kpi` measures a small move, and `pnpm kpi:move` writes that to autobuild/kpi.json. The file
//     is copied to .tmp/ before it and put back after it, however it ended, so the full reading stays.
//   - SIGINT, SIGTERM and SIGHUP end the running suite, which gets time to put its databases back.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isMain, repoRoot } from '../kpi/lib.mjs';
import { resultOf, runCommand, scriptMissing, unknownSuites } from './run.mjs';

export const MOVES_FILE = 'docs/acceptance/moves.json';
export const KPI_FILE = 'autobuild/kpi.json';
export const KEPT_KPI = '.tmp/accept-moves-kpi.json';
/** `pnpm kpi:move` drops and migrates three databases after a SIGTERM. */
const GRACE_MS = 60_000;
const USAGE = 'usage: pnpm accept:moves [--only <id>[,<id>...]]';

/**
 * `timeout` in seconds: at least 1.5 times the wall time last measured (tools/accept/test/moves.test.ts
 * compares it with docs/acceptance/moves.json). `tests`: a run of Vitest, whose passed tests are counted.
 * `keepsKpi`: writes readings that must not stay.
 */
export const MOVE_SUITES = [
  {
    id: 'copy',
    command: 'pnpm test packages/db/test/copy tools/db/test/move.test.ts',
    timeout: 480,
    tests: true,
  },
  {
    id: 'hosting-move',
    command: [
      'pnpm test packages/server/test/hosting packages/server/test/isolation/hosting-move.test.ts',
      'packages/server-admin/test/moves.test.ts packages/server-admin/test/databases',
      'packages/server-admin/test/lifecycle/beside-move.test.ts packages/jobs/test/moving.test.ts',
    ].join(' '),
    timeout: 300,
    tests: true,
  },
  {
    id: 'move-kpi',
    command: 'pnpm kpi:move --gate --records 100000',
    timeout: 600,
    keepsKpi: true,
  },
];

/** Vitest's summary line ("Tests  1 failed | 738 passed | 2 skipped (741)"), in the shape of `parseCounts`. */
export function parseTests(output) {
  const counts = { passed: 0, failed: 0, flaky: 0, skipped: 0, didNotRun: 0 };
  // biome-ignore lint/suspicious/noControlCharactersInRegex: strips ANSI escape sequences
  const text = String(output).replace(/\u001b\[[0-9;]*m/g, '');
  const line = [...text.matchAll(/^\s*Tests {2,}(.+) \(\d+\)\s*$/gm)].at(-1)?.[1] ?? '';
  for (const [, n, what] of line.matchAll(/(\d+) (passed|failed|skipped|todo)/g))
    counts[what === 'todo' ? 'didNotRun' : what] += Number(n);
  return counts;
}

/** What of a suite is not there: its script, or paths its tests are named by. */
function missingParts({ command, tests }, root) {
  if (scriptMissing(command, root)) return [command];
  if (!tests) return [];
  return command.split(/\s+/).filter((word) => word.includes('/') && !existsSync(join(root, word)));
}

/** Runs `work` and puts autobuild/kpi.json back as it was, byte for byte, also when `work` throws. */
async function keepingKpi(root, work) {
  const [file, kept] = [join(root, KPI_FILE), join(root, KEPT_KPI)];
  const there = existsSync(file);
  if (there) {
    mkdirSync(dirname(kept), { recursive: true });
    copyFileSync(file, kept);
  }
  try {
    return await work();
  } finally {
    if (there) {
      copyFileSync(kept, file);
      rmSync(kept);
    } else rmSync(file, { force: true });
  }
}

/** The readings a killed run (SIGKILL) left in .tmp/, when autobuild/kpi.json is not the same. */
function leftOver(root) {
  const [file, kept] = [join(root, KPI_FILE), join(root, KEPT_KPI)];
  if (!existsSync(kept)) return false;
  return !existsSync(file) || !readFileSync(kept).equals(readFileSync(file));
}

const readEntries = (file) => {
  if (!existsSync(file)) return [];
  const entries = JSON.parse(readFileSync(file, 'utf8'));
  if (!Array.isArray(entries)) throw new Error(`${MOVES_FILE} is not an array`);
  return entries;
};

async function runSuite(suite, { root, stop }) {
  const { id, command, timeout, tests, keepsKpi } = suite;
  const missing = missingParts(suite, root);
  if (missing.length > 0) {
    const at = new Date().toISOString();
    const tail = `missing: ${missing.join(', ')}`;
    return { id, command, result: 'not built', exitCode: null, seconds: 0, at, tail };
  }
  const work = () => runCommand(command, { cwd: root, timeout, graceMs: GRACE_MS, signal: stop });
  const ran = await (keepsKpi ? keepingKpi(root, work) : work());
  // A command that ends with 0 after it was told to stop has not done all of its work.
  const exitCode = stop?.aborted ? null : ran.exitCode;
  const counts = tests ? parseTests(ran.output) : undefined;
  const judged = resultOf({ exitCode, counts, ...(tests ? { minPassed: 1 } : {}) });
  const note = stop?.aborted ? 'stopped before its end' : judged.note;
  return {
    id,
    command,
    result: judged.result,
    exitCode,
    seconds: ran.seconds,
    at: new Date().toISOString(),
    ...(counts ? { counts } : {}),
    ...(ran.timedOut ? { timedOut: true } : {}),
    tail: note ? `${ran.tail}\n${note}` : ran.tail,
  };
}

/** The command line; returns the exit code. `stop`: an AbortSignal that ends the run. */
export async function main(
  args,
  { root = repoRoot, suites = MOVE_SUITES, stop, log = console.log, error = console.error } = {},
) {
  let wanted = suites;
  if (args.length > 0) {
    const only =
      args.length === 2 && args[0] === '--only' ? args[1].split(',').filter(Boolean) : [];
    if (only.length === 0) {
      error(USAGE);
      return 1;
    }
    const unknown = unknownSuites({ suites }, only);
    if (unknown.length > 0) {
      error(`accept:moves: unknown suite ${unknown.join(', ')}`);
      return 1;
    }
    wanted = suites.filter(({ id }) => only.includes(id));
  }
  if (wanted.some((s) => s.keepsKpi) && leftOver(root)) {
    error(
      `accept:moves: a run that was killed left the readings from before it in ${KEPT_KPI}.\n` +
        `Put them back (mv ${KEPT_KPI} ${KPI_FILE}), or delete that file when ${KPI_FILE} is right.`,
    );
    return 1;
  }

  const file = join(root, MOVES_FILE);
  const entries = new Map(readEntries(file).map((entry) => [entry.id, entry]));
  mkdirSync(dirname(file), { recursive: true });
  const bad = [];
  for (const suite of wanted) {
    if (stop?.aborted) {
      bad.push(suite.id);
      continue;
    }
    log(`accept:moves: ${suite.id}: ${suite.command}`);
    const entry = await runSuite(suite, { root, stop });
    entries.set(suite.id, entry);
    const kept = suites.flatMap(({ id }) => entries.get(id) ?? []);
    writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`);
    const passed = entry.counts ? `, ${entry.counts.passed} tests passed` : '';
    const factor = entry.seconds > 0 ? (suite.timeout / entry.seconds).toFixed(1) : '-';
    log(
      `${entry.result.padEnd(9)} ${entry.seconds} s of ${suite.timeout} s (factor ${factor})  ${suite.id}${passed}`,
    );
    if (entry.result !== 'pass') {
      bad.push(suite.id);
      error(entry.tail);
    }
  }
  if (bad.length === 0) return 0;
  error(`accept:moves: not passed: ${bad.join(', ')}`);
  return 1;
}

if (isMain(import.meta.url)) {
  const stopping = new AbortController();
  let code;
  for (const [signal, exit] of Object.entries({ SIGHUP: 129, SIGINT: 130, SIGTERM: 143 })) {
    process.on(signal, () => {
      code ??= exit;
      stopping.abort();
    });
  }
  const result = await main(process.argv.slice(2), { stop: stopping.signal });
  process.exit(code ?? result);
}
