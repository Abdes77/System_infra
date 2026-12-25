// tools/verify-run.mjs, the runner of `pnpm verify`, with fake phases (tiny `node -e` commands):
// the ok lines, a failure that stops its slow sibling with its whole process tree, two failures
// both named, a failing ensure that starts nothing else, `--only` and the report folder reset.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { alive, lanesFor, main, PHASE_NAMES, parseArgs, plan } from '../verify-run.mjs';

const root = join(import.meta.dirname, '..', '..');
const node = process.execPath;
const LONG = { timeout: 30_000 };
const existsAt = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

type Phase = { label: string; command: string; args: string[]; stream?: boolean };
type Phases = Record<string, Phase>;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'verify-runner-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

/** A phase that leaves a marker file `<name>.ran` and then runs `body` (JavaScript). */
const fake = (name: string, body = 'process.exit(0)', stream = false): Phase => ({
  label: `fake ${name}`,
  command: node,
  args: [
    '-e',
    `require('node:fs').writeFileSync(process.argv[1], ''); console.log('out of ${name}'); ${body}`,
    join(dir, `${name}.ran`),
  ],
  stream,
});
const ran = (name: string) => existsSync(join(dir, `${name}.ran`));

const passing = (): Phases => ({
  ensure: fake('ensure', 'process.exit(0)', true),
  typecheck: fake('typecheck'),
  lint: fake('lint'),
  check: fake('check'),
  test: fake('test', 'process.exit(0)', true),
});

/** Waits (polling) until the file exists, then runs `then`. */
const after = (file: string, then: string) =>
  `const t = setInterval(() => { if (require('node:fs').existsSync(${JSON.stringify(file)})) { clearInterval(t); ${then} } }, 10);`;

/** Runs `main` with captured output. */
async function verify(
  phases: Phases,
  argv: string[] = [],
  lanes = [['typecheck'], ['lint'], ['check'], ['test']],
) {
  let out = '';
  const sink = {
    write(s: unknown) {
      out += String(s);
      return true;
    },
  };
  const status = await main(argv, {
    phases,
    lanes,
    reportDir: join(dir, 'report'),
    cwd: dir,
    out: sink,
    err: sink,
    settleMs: 1000,
    graceMs: 2000,
  });
  return { status, out };
}

describe('the verify runner', () => {
  it('all pass: exit 0, an ok line for every phase and the total', LONG, async () => {
    const { status, out } = await verify(passing());
    expect(status).toBe(0);
    for (const name of PHASE_NAMES) {
      expect(out).toMatch(new RegExp(`verify: fake ${name} ok in \\d+\\.\\d s`));
      expect(ran(name)).toBe(true);
    }
    expect(out).toMatch(/verify: ok in \d+\.\d s\n$/);
    expect(out).not.toContain('FAILED');
    // A buffered phase prints its output in one block under its label.
    expect(out).toMatch(/--- fake lint ---\nout of lint\nverify: fake lint ok in/);
  });

  it(
    'one fails: non-zero, its FAILED line, the slow sibling stopped with its children and not named',
    LONG,
    async () => {
      const pids = join(dir, 'pids.json');
      const phases = passing();
      // The slow sibling starts two children, one in its own process group, and waits forever.
      phases.test = fake(
        'test',
        `const { spawn } = require('node:child_process');
         const a = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
         const b = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true });
         require('node:fs').writeFileSync(${JSON.stringify(pids)}, JSON.stringify([process.pid, a.pid, b.pid]));
         setInterval(() => {}, 1000);`,
        true,
      );
      phases.lint = fake('lint', after(pids, "console.error('lint broke'); process.exit(3);"));
      const { status, out } = await verify(phases);
      expect(status).toBe(3);
      expect(out).toContain('verify: FAILED at "fake lint"');
      expect(out).toMatch(/--- fake lint ---\nout of lint\nlint broke\n/);
      expect(out).not.toContain('verify: FAILED at "fake test"');
      expect(out).toMatch(/verify: fake test stopped after/);
      expect(out).toMatch(/verify: failed in \d+\.\d s at "fake lint"\n$/);
      const started: number[] = JSON.parse(readFileSync(pids, 'utf8'));
      expect(started).toHaveLength(3);
      for (const pid of started) expect({ pid, alive: alive(pid) }).toEqual({ pid, alive: false });
      // Children are stopped before their parent, so the parent reaps them: none is left over,
      // not even as an ended process waiting to be reaped.
      for (const pid of started.slice(1)) {
        expect({ pid, exists: existsAt(pid) }).toEqual({ pid, exists: false });
      }
    },
  );

  it('two fail at the same time: both are named', LONG, async () => {
    const phases = passing();
    const a = join(dir, 'a.ready');
    const b = join(dir, 'b.ready');
    phases.typecheck = fake(
      'typecheck',
      `require('node:fs').writeFileSync(${JSON.stringify(a)}, ''); ${after(b, 'process.exit(1);')}`,
    );
    phases.check = fake(
      'check',
      `require('node:fs').writeFileSync(${JSON.stringify(b)}, ''); ${after(a, 'process.exit(2);')}`,
    );
    const { status, out } = await verify(phases);
    expect(status).not.toBe(0);
    expect(out).toContain('verify: FAILED at "fake typecheck"');
    expect(out).toContain('verify: FAILED at "fake check"');
    expect(out).toMatch(
      /verify: failed in .* at "fake (typecheck|check)", "fake (typecheck|check)"\n$/,
    );
    expect(out).not.toMatch(/verify: ok in/);
  });

  it('ensure fails: nothing else starts', LONG, async () => {
    const phases = passing();
    phases.ensure = fake('ensure', 'process.exit(4)', true);
    const { status, out } = await verify(phases);
    expect(status).toBe(4);
    expect(out).toContain('verify: FAILED at "fake ensure"');
    for (const name of ['typecheck', 'lint', 'check', 'test']) {
      expect(ran(name), name).toBe(false);
      expect(out).not.toContain(`fake ${name}`);
    }
  });

  it(
    'a phase in a lane waits for the one before; a failure there starts no later phase',
    LONG,
    async () => {
      const phases = passing();
      const lanes = [['typecheck', 'lint', 'check'], ['test']];
      const ok = await verify(phases, [], lanes);
      expect(ok.status).toBe(0);
      const at = (text: string) => ok.out.indexOf(text);
      expect(at('verify: fake lint started')).toBeGreaterThan(at('verify: fake typecheck ok in'));
      expect(at('verify: fake check started')).toBeGreaterThan(at('verify: fake lint ok in'));
      expect(at('verify: fake typecheck ok in')).toBeGreaterThan(0);

      for (const name of PHASE_NAMES) rmSync(join(dir, `${name}.ran`), { force: true });
      phases.typecheck = fake('typecheck', 'process.exit(1)');
      const failed = await verify(phases, [], lanes);
      expect(failed.status).toBe(1);
      expect(failed.out).toContain('verify: FAILED at "fake typecheck"');
      expect(ran('lint')).toBe(false);
      expect(ran('check')).toBe(false);
    },
  );

  it('lanes by CPUs: the tests beside one lane from three CPUs, every phase in turn below', () => {
    const inTurn = [['typecheck', 'lint', 'check', 'test']];
    const beside = [['typecheck', 'lint', 'check'], ['test']];
    expect(lanesFor(1)).toEqual(inTurn);
    expect(lanesFor(2)).toEqual(inTurn);
    expect(lanesFor(3)).toEqual(beside);
    expect(lanesFor(4)).toEqual(beside);
    expect(lanesFor(16)).toEqual(beside);
    for (const cpus of [2, 4]) {
      const planned = plan(passing(), lanesFor(cpus), null);
      expect(planned.lanes.flat().map((p: Phase) => p.label)).toEqual(
        ['typecheck', 'lint', 'check', 'test'].map((n) => `fake ${n}`),
      );
    }
    const text = readFileSync(join(root, 'tools/verify.mjs'), 'utf8');
    expect(text).toContain('const LANES = lanesFor(availableParallelism());');
  });

  it('--only runs ensure and that phase alone, through the same lines', LONG, async () => {
    for (const only of ['lint', '--only=test']) {
      for (const name of PHASE_NAMES) rmSync(join(dir, `${name}.ran`), { force: true });
      const argv = only.startsWith('--') ? [only] : ['--only', only];
      const phase = only.replace('--only=', '');
      const { status, out } = await verify(passing(), argv);
      expect(status).toBe(0);
      expect(ran('ensure')).toBe(true);
      for (const name of PHASE_NAMES.filter((n) => n !== 'ensure')) {
        expect(ran(name), name).toBe(name === phase);
      }
      expect(out).toMatch(new RegExp(`verify: fake ${phase} ok in`));
      expect(out).toMatch(/verify: ok in \d+\.\d s\n$/);
    }
    const ensureOnly = await verify(passing(), ['--only', 'ensure']);
    expect(ensureOnly.status).toBe(0);
    expect(ensureOnly.out).not.toMatch(/fake (typecheck|lint|check|test)/);
  });

  it('--only refuses an unknown phase before anything runs', LONG, async () => {
    for (const argv of [
      ['--only', 'nope'],
      ['--only'],
      ['--fast'],
      ['--only', 'lint', '--only', 'test'],
    ]) {
      const { status, out } = await verify(passing(), argv);
      expect(status, argv.join(' ')).toBe(2);
      expect(out).toMatch(/^verify: /);
      expect(ran('ensure')).toBe(false);
    }
    expect(parseArgs(['--only', 'nope']).error).toBe(
      'unknown phase "nope"; one of ensure, typecheck, lint, check, test',
    );
    expect(() => plan(passing(), [['typecheck'], ['lint']], null)).toThrow(/once each/);
    const r = spawnSync(node, [join(root, 'tools/verify.mjs'), '--only', 'nope'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('verify: unknown phase "nope"');
  });

  it(
    '--shard runs one part of the tests: Vitest gets it, and no other phase runs',
    LONG,
    async () => {
      for (const argv of [
        ['--only', 'test', '--shard', '2/3'],
        ['--shard=2/3', '--only=test'],
      ]) {
        const phases = passing();
        phases.test = fake(
          'test',
          "console.log('args ' + process.argv.slice(2).join(' ')); process.exit(0)",
          true,
        );
        for (const name of PHASE_NAMES) rmSync(join(dir, `${name}.ran`), { force: true });
        const { status, out } = await verify(phases, argv);
        expect(status, argv.join(' ')).toBe(0);
        expect(out).toContain('args --shard=2/3\n');
        expect(out).toContain('verify: fake test --shard=2/3 ok in');
        expect(PHASE_NAMES.filter(ran)).toEqual(['ensure', 'test']);
      }
    },
  );

  it('--shard is refused without --only test, and when it names no part', LONG, async () => {
    for (const argv of [
      // Never a whole gate that ran a part of the tests.
      ['--shard', '1/3'],
      ['--only', 'lint', '--shard', '1/3'],
      ['--only', 'test', '--shard'],
      ['--only', 'test', '--shard', '1/3', '--shard', '2/3'],
      ...['0/3', '4/3', '1', '1/0', 'x/3', '1/3/2', ' 1/3', '/3'].map((s) => [
        ...['--only', 'test', '--shard', s],
      ]),
    ]) {
      const { status, out } = await verify(passing(), argv);
      expect(status, argv.join(' ')).toBe(2);
      expect(out).toMatch(/^verify: /);
      expect(ran('ensure')).toBe(false);
    }
    expect(parseArgs([])).toEqual({ only: null });
    expect(parseArgs(['--only', 'test', '--shard', '3/3'])).toEqual({ only: 'test', shard: '3/3' });
  });

  it('empties the report folder when it starts', LONG, async () => {
    mkdirSync(join(dir, 'report'), { recursive: true });
    writeFileSync(join(dir, 'report', 'stale.json'), '{}');
    const { status } = await verify(passing(), ['--only', 'lint']);
    expect(status).toBe(0);
    expect(existsSync(join(dir, 'report'))).toBe(true);
    expect(existsSync(join(dir, 'report', 'stale.json'))).toBe(false);
  });

  it('the real verify gives the test phase the JSON report in .tmp/verify', () => {
    const text = readFileSync(join(root, 'tools/verify.mjs'), 'utf8');
    expect(text).toContain("'--reporter=default'");
    expect(text).toContain("'--reporter=json'");
    expect(text).toContain("'--outputFile.json=.tmp/verify/vitest.json'");
    for (const label of [
      'node tools/db/ensure.mjs',
      'pnpm typecheck',
      'pnpm lint',
      'pnpm check',
      'pnpm test',
    ]) {
      expect(text).toContain(`label: '${label}'`);
    }
  });
});
