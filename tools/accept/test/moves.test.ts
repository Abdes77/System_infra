// Tests of `pnpm accept:moves` (tools/accept/moves.mjs). Every run is in a temporary folder with suites
// of its own; the last group reads the real list and the entries last recorded.
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { repoRoot } from '../../kpi/lib.mjs';
import { KEPT_KPI, KPI_FILE, MOVE_SUITES, MOVES_FILE, main, parseTests } from '../moves.mjs';
import { loadList } from '../run.mjs';

interface Suite {
  id: string;
  command: string;
  timeout: number;
  tests?: boolean;
  keepsKpi?: boolean;
}
interface Entry {
  id: string;
  command: string;
  result: string;
  exitCode: number | null;
  seconds: number;
  at: string;
  counts?: { passed: number };
  timedOut?: boolean;
  tail: string;
}

const FULL = '{ "KDB6": { "value": 27.2,   "detail": "1,000,000 records" } }\n';
let root: string;
let lines: string[];

function put(file: string, text: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), text);
}
const text = (file: string) => readFileSync(join(root, file), 'utf8');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'accept-moves-'));
  lines = [];
  put('package.json', JSON.stringify({ scripts: { ok: 'true' } }));
  put(KPI_FILE, FULL);
  // `node say.mjs <text>` prints one line; `node measure.mjs <exit code>` writes a small reading.
  put('say.mjs', 'console.log(process.argv[2]);');
  put(
    'measure.mjs',
    `import { writeFileSync } from 'node:fs';
     writeFileSync('${KPI_FILE}', '{"KDB6":"small"}');
     console.log('measured');
     if (process.argv[2] === 'hang') setInterval(() => {}, 1000);
     else process.exit(Number(process.argv[2]));`,
  );
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const green = (id: string): Suite => ({
  id,
  command: 'node say.mjs "      Tests  3 passed (3)"',
  timeout: 20,
  tests: true,
});
const run = (suites: Suite[], args: string[] = [], stop?: AbortSignal) => {
  const say = (line: string) => void lines.push(line);
  return main(args, { root, suites, stop, log: say, error: say } as never);
};
const entries = (): Entry[] => JSON.parse(text(MOVES_FILE));
const results = () => entries().map(({ id, result }) => `${id}: ${result}`);

describe('a run', () => {
  it('exits 0 when every suite passed, and records each with its time and passed tests', async () => {
    const before = Date.now();
    expect(await run([green('a'), { id: 'b', command: 'node say.mjs b', timeout: 20 }])).toBe(0);
    expect(entries()).toMatchObject([
      { id: 'a', command: green('a').command, result: 'pass', exitCode: 0, counts: { passed: 3 } },
      { id: 'b', result: 'pass', exitCode: 0, tail: 'b' },
    ]);
    for (const { at, seconds } of entries()) {
      expect(Date.parse(at)).toBeGreaterThanOrEqual(before);
      expect(seconds).toBeGreaterThanOrEqual(0);
    }
    expect(existsSync(join(root, 'docs/acceptance/suites.json'))).toBe(false);
  });

  it('a red suite: exits 1, and the ones after it still run', async () => {
    const red = { id: 'red', command: 'node -e "process.exit(3)"', timeout: 20 };
    expect(await run([red, green('b')])).toBe(1);
    expect(results()).toEqual(['red: fail', 'b: pass']);
    expect(entries()[0]?.exitCode).toBe(3);
    expect(lines.at(-1)).toBe('accept:moves: not passed: red');
  });

  it('a suite that is cut off at its limit: exits 1, even when it says that all passed', async () => {
    const slow = {
      ...green('slow'),
      command: `node -e "console.log('  Tests  3 passed (3)'); setInterval(() => {}, 1000)"`,
      timeout: 1,
    };
    expect(await run([slow])).toBe(1);
    expect(entries()).toMatchObject([{ result: 'fail', exitCode: null, timedOut: true }]);
    expect(entries()[0]?.tail).toContain('timed out after 1 s');
  });

  it.each([
    ['its script', { id: 'gone', command: 'pnpm nothing', timeout: 20 }],
    [
      'one of its test files, which Vitest leaves out without a word',
      { ...green('gone'), command: 'node say.mjs "  Tests  3 passed (3)" packages/no.test.ts' },
    ],
  ])('a missing suite: exits 1, without %s', async (_, gone) => {
    expect(await run([gone, green('b')])).toBe(1);
    expect(results()).toEqual(['gone: not built', 'b: pass']);
    expect(entries()[0]?.tail).toMatch(/^missing: (pnpm nothing|packages\/no\.test\.ts)$/);
  });

  it.each([
    ['no summary of tests', 'nothing ran'],
    ['a skipped test', '  Tests  3 passed | 1 skipped (4)'],
  ])('tests that end with 0 and %s are no pass', async (_, said) => {
    expect(await run([{ ...green('a'), command: `node say.mjs "${said}"` }])).toBe(1);
    expect(results()).toEqual(['a: fail']);
    expect(entries()[0]?.tail).toContain('not a full run');
  });

  it('a red suite replaces the pass it had', async () => {
    expect(await run([green('a')])).toBe(0);
    expect(await run([{ ...green('a'), command: 'node -e "process.exit(1)"' }])).toBe(1);
    expect(results()).toEqual(['a: fail']);
  });
});

describe('--only', () => {
  it('runs the named suites in list order and keeps the entries of the others', async () => {
    const suites = [green('a'), green('b'), green('c')];
    expect(await run(suites)).toBe(0);
    const [a] = entries();
    lines = [];
    expect(await run(suites, ['--only', 'c,b'])).toBe(0);
    expect(lines.filter((l) => l.startsWith('accept:moves: '))).toHaveLength(2);
    expect(lines[0]).toContain('accept:moves: b:');
    expect(results()).toEqual(['a: pass', 'b: pass', 'c: pass']);
    expect(entries()[0]).toEqual(a);
  });

  it.each([
    [['--only', 'a,nobody'], 'accept:moves: unknown suite nobody'],
    [['--only'], 'usage: '],
    [['--only', ','], 'usage: '],
    [['--strict'], 'usage: '],
  ])('%j runs nothing and exits 1', async (args, said) => {
    expect(await run([green('a')], args)).toBe(1);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(said);
    expect(existsSync(join(root, MOVES_FILE))).toBe(false);
  });
});

describe('autobuild/kpi.json', () => {
  const measures = (how: string, timeout = 20): Suite => ({
    id: 'kpi',
    command: `node measure.mjs ${how}`,
    timeout,
    keepsKpi: true,
  });

  it.each([
    ['passed', measures('0'), 0],
    ['failed', measures('1'), 1],
    ['was cut off', measures('hang', 1), 1],
  ])('is put back byte for byte after a suite that %s', async (_, suite, code) => {
    expect(await run([suite])).toBe(code);
    expect(entries()[0]?.tail).toContain('measured');
    expect(text(KPI_FILE)).toBe(FULL);
    expect(existsSync(join(root, KEPT_KPI))).toBe(false);
  });

  it('is put back when the run is told to stop, and what was not run is no pass', async () => {
    const stopping = new AbortController();
    const running = run([measures('hang'), green('b')], [], stopping.signal);
    while (text(KPI_FILE) === FULL) await new Promise((go) => setTimeout(go, 20));
    stopping.abort();
    expect(await running).toBe(1);
    expect(text(KPI_FILE)).toBe(FULL);
    expect(results()).toEqual(['kpi: fail']);
    expect(entries()[0]?.tail).toContain('stopped before its end');
    expect(lines.at(-1)).toBe('accept:moves: not passed: kpi, b');
  });

  it('is not saved over the copy that a killed run left: it says so and runs nothing', async () => {
    put(KEPT_KPI, FULL);
    put(KPI_FILE, '{"KDB6":"small"}');
    expect(await run([green('a'), measures('0')])).toBe(1);
    expect(lines[0]).toContain(`mv ${KEPT_KPI} ${KPI_FILE}`);
    expect(existsSync(join(root, MOVES_FILE))).toBe(false);
    expect(text(KEPT_KPI)).toBe(FULL);
    // A suite that writes no reading may run; the same bytes on both sides are nothing to keep.
    expect(await run([green('a'), measures('0')], ['--only', 'a'])).toBe(0);
    put(KPI_FILE, FULL);
    expect(await run([green('a'), measures('0')])).toBe(0);
    expect(text(KPI_FILE)).toBe(FULL);
  });
});

describe('parseTests', () => {
  it('reads the last summary line, with colours, and nothing else', () => {
    const said = [
      ' Test Files  1 failed | 23 passed (24)',
      '\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[31m1 failed\u001b[39m\u001b[22m\u001b[2m | \u001b[22m\u001b[32m737 passed\u001b[39m | 2 skipped | 1 todo (741)',
      '   Start at  15:08:12',
    ].join('\n');
    expect(parseTests(said)).toEqual({
      passed: 737,
      failed: 1,
      flaky: 0,
      skipped: 2,
      didNotRun: 1,
    });
    expect(parseTests(' ✓ Tests of 12 passed things').passed).toBe(0);
  });
});

describe('the real list', () => {
  it('has the three suites, whose scripts and paths are there', () => {
    expect(MOVE_SUITES.map(({ id }) => id)).toEqual(['copy', 'hosting-move', 'move-kpi']);
    const { scripts } = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
    expect(scripts['accept:moves']).toBe('node tools/accept/moves.mjs');
    for (const { command } of MOVE_SUITES) {
      const [pnpm, script, ...words] = command.split(' ');
      expect(pnpm).toBe('pnpm');
      expect(scripts).toHaveProperty([script as string]);
      for (const path of words.filter((word) => word.includes('/')))
        expect(statSync(join(repoRoot, path)), path).toBeDefined();
    }
  });

  it('is not in the acceptance run (order 764)', () => {
    const inTheRun = loadList(repoRoot).suites.map(({ id }: { id: string }) => id);
    for (const { id } of MOVE_SUITES) expect(inTheRun).not.toContain(id);
  });

  it('gives each suite at least 1.5 times the time it last took', () => {
    const recorded: Entry[] = JSON.parse(readFileSync(join(repoRoot, MOVES_FILE), 'utf8'));
    for (const { id, timeout } of MOVE_SUITES) {
      const last = recorded.find((entry) => entry.id === id);
      expect(last, id).toBeDefined();
      if (last?.result !== 'pass') continue;
      expect(timeout, id).toBeGreaterThanOrEqual(1.5 * last.seconds);
    }
  });
});
