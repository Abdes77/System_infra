// The rules of .github/workflows/finder-catalogue.yml, read as text. What it says key by key
// is held by tools/checks/test/ci-workflow/ci-workflow.test.ts, over its reviewed copy. Its two shell scripts are also run here, with a stand-in for `pnpm`: nothing is
// installed and nothing is imported.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { placesImport } from '../places-import.mjs';

const root = resolve(import.meta.dirname, '../../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');
const text = read('.github/workflows/finder-catalogue.yml');
/** Without comment lines and empty lines. */
const code = text
  .split('\n')
  .filter((l) => l.trim() !== '' && !l.trim().startsWith('#'))
  .join('\n');

const SECRETS = [
  'FINDER_S3_BUCKET',
  'FINDER_S3_ACCESS_KEY_ID',
  'FINDER_S3_SECRET_ACCESS_KEY',
  'FINDER_IMPORT_DATABASE_URL',
];
const GATE = "steps.gate.outputs.run == 'true'";

/** The lines under the top-level key `name`, up to the next top-level line. */
function section(name: string): string {
  const found = new RegExp(`^${name}:\\n((?: .*(?:\\n|$))*)`, 'm').exec(code);
  return found?.[1]?.trimEnd() ?? '';
}

const steps = code
  .slice(code.indexOf('\n    steps:\n'))
  .split(/\n(?= {6}- )/)
  .slice(1);

/** The script of a step, or null for a step that runs none. */
function scriptOf(step: string): string | null {
  const lines = step.split('\n');
  const at = lines.findIndex((l) => /^ +(- )?run:/.test(l));
  if (at < 0) return null;
  const inline = lines[at]?.replace(/^ +(- )?run:\s*/, '') ?? '';
  if (inline !== '|') return inline;
  const body: string[] = [];
  for (const l of lines.slice(at + 1)) {
    if (!l.startsWith('          ')) break;
    body.push(l.slice(10));
  }
  return `${body.join('\n')}\n`;
}

const scripts = steps.map(scriptOf).filter((s): s is string => s !== null);
const stepNamed = (name: string) => steps.find((s) => s.includes(`- name: ${name}\n`)) ?? '';

const scratch = mkdtempSync(join(tmpdir(), 'finder-workflow-'));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
writeFileSync(
  join(scratch, 'pnpm'),
  '#!/bin/sh\nfor a in "$@"; do printf \'[%s]\\n\' "$a"; done\n',
);
chmodSync(join(scratch, 'pnpm'), 0o755);

/** Runs a script as GitHub does (`bash -e`), with exactly these variables and the stand-in. */
function bash(script: string, env: Record<string, string>) {
  return spawnSync('bash', ['-e', '-c', script], {
    cwd: scratch,
    env: { PATH: `${scratch}:/usr/bin:/bin`, RUNNER_TEMP: scratch, ...env },
    encoding: 'utf8',
  });
}

describe('workflow finder-catalogue', () => {
  it('starts by hand and once a month, and in no other way', () => {
    const on = section('on');
    expect(on.match(/^ {2}[\w'"-]+(?=:)/gm)).toEqual(['  workflow_dispatch', '  schedule']);
    expect(on).toMatch(/ {6}release:\n(?: {8}.*\n)*? {8}default: latest\n/);
    expect(on).toMatch(/ {6}countries:\n(?: {8}.*\n)*? {8}default: ''\n/);
    expect(on).toMatch(/ {6}clean:\n(?: {8}.*\n)*? {8}type: boolean\n {8}default: false\n/);
    expect(on.match(/cron:.*/g)).toEqual(['cron: 17 3 24 * *']);
  });

  it('reads the repository only, runs one at a time and ends after 300 minutes', () => {
    expect(section('permissions')).toBe('  contents: read');
    expect(code.match(/permissions:/g)).toHaveLength(1);
    expect(section('concurrency')).toBe('  group: finder-catalogue\n  cancel-in-progress: false');
    expect(code).toContain('\n    timeout-minutes: 300\n');
    expect(section('jobs').match(/^ {2}[\w-]+:$/gm)).toEqual(['  import:']);
  });

  it('runs on main alone, as every job of ci.yml that holds a secret', () => {
    // The condition is the job's, so on another branch no step runs, not even the check.
    const main = "if: github.ref == 'refs/heads/main'";
    const jobOf = (yaml: string) =>
      yaml
        .slice(yaml.indexOf('\njobs:\n'))
        .split(/\n(?= {2}[\w-]+:\n)/)
        .slice(1);
    const holding = (yaml: string) => jobOf(yaml).filter((job) => job.includes('secrets.'));
    expect(holding(code)).toHaveLength(1);
    expect(holding(code)[0]).toContain(`\n    ${main}\n`);
    expect(code.match(/^ {4}if:/gm)).toHaveLength(1);
    const inCi = holding(read('.github/workflows/ci.yml'));
    expect(inCi.length).toBeGreaterThan(0);
    for (const job of inCi) expect(job).toContain(`\n    ${main}`);
  });

  it('takes its secrets from the environment of main, and the documents say to put them there', () => {
    const job = section('jobs');
    expect(job.match(/^ *environment:.*$/gm)).toEqual(['    environment: finder-import']);
    // Before the steps: it is the job's.
    expect(job.indexOf('environment:')).toBeLessThan(job.indexOf('steps:'));
    const todo = read('docs/HUMAN_TODO.md');
    const item = todo.slice(todo.indexOf('\n39.TLFC-1 '), todo.indexOf('\n39.TLFC-1b '));
    for (const name of [...SECRETS, 'FINDER_S3_REGION'])
      expect(item).toContain(`gh secret set ${name} --env finder-import`);
    const made = item.indexOf("environments/finder-import' --input");
    expect(made).toBeGreaterThan(0);
    expect(made).toBeLessThan(item.indexOf('gh secret set'));
    expect(item).toContain("environments/finder-import/deployment-branch-policies' -f name=main");
    // No document of the project sets one for the whole repository.
    const documents = [
      'docs/HUMAN_TODO.md',
      'docs/RUNBOOK.md',
      'docs/HOWTO.md',
      'docs/ACCOUNTS.md',
    ];
    for (const path of documents)
      expect(read(path), path).not.toMatch(/gh secret set FINDER_\w+(?! --env finder-import)\b/);
  });

  it('checks the secrets first, and every later step waits for that check', () => {
    expect(steps[0]).toContain('id: gate');
    expect(steps.length).toBeGreaterThan(1);
    for (const step of steps.slice(1)) {
      const conditions = step.match(/^ +(?:- )?if: .*$/gm) ?? [];
      expect(conditions, step).toHaveLength(1);
      expect([`if: ${GATE}`, `if: always() && ${GATE}`]).toContain(conditions[0]?.trim());
    }
  });

  it('skips with a green end and names what is missing', () => {
    const guard = scriptOf(steps[0] ?? '') ?? '';
    const none = bash(guard, {});
    expect(none.status).toBe(0);
    for (const name of SECRETS) expect(none.stdout).toContain(`${name} is not set`);

    const output = join(scratch, 'output');
    const all = Object.fromEntries(SECRETS.map((name) => [name, `value-of-${name}`]));
    for (const name of SECRETS) {
      writeFileSync(output, '');
      const one = bash(guard, { ...all, [name]: '', GITHUB_OUTPUT: output });
      expect(one.status).toBe(0);
      expect(one.stdout).toBe(`${name} is not set\nThe import of the catalogue is skipped\n`);
      expect(readFileSync(output, 'utf8')).toBe('');
    }
    const ready = bash(guard, { ...all, GITHUB_OUTPUT: output });
    expect(ready.status).toBe(0);
    expect(ready.stdout).toBe('');
    expect(readFileSync(output, 'utf8')).toBe('run=true\n');
  });

  it('puts no expression into the text of a script', () => {
    expect(scripts.length).toBeGreaterThan(2);
    for (const script of scripts) {
      expect(script).not.toMatch(/\$\{\{\s*(inputs|github\.event)/);
      expect(script).not.toContain('${{');
      expect(script).not.toMatch(/\beval\b/);
    }
    // An expression of an input stands only as the value of a variable.
    for (const line of code.split('\n').filter((l) => /(inputs|github\.event)\./.test(l))) {
      expect(line).toMatch(/^ {10}[A-Z_]+: \$\{\{ inputs\.\w+( \|\| '\w+')? \}\}$/);
    }
  });

  it('prints no secret', () => {
    for (const script of scripts) {
      for (const line of script.split('\n').filter((l) => /\b(echo|printf|cat)\b/.test(l))) {
        expect(line).not.toMatch(/\$\{?!?(FINDER_|MIGRATOR_)|\$\{!/);
      }
      expect(script).not.toMatch(/set -[a-z]*x|xtrace|\bprintenv\b|^\s*(env|set|export -p)\s*$/m);
    }
  });

  it('passes the inputs to the command as arguments, whatever is written in them', () => {
    const script = scriptOf(stepNamed('Import or clean')) ?? '';
    const args = (env: Record<string, string>) => {
      const run = bash(script, { RELEASE: 'latest', COUNTRIES: '', CLEAN: '', ...env });
      expect(run.status).toBe(0);
      return run.stdout.trimEnd().split('\n');
    };
    const report = `[${scratch}/finder-report.md]`;
    const plain = [
      '[finder:import]',
      '[--release]',
      '[latest]',
      '[--if-new]',
      '[--report]',
      report,
    ];
    // A scheduled run has no inputs.
    expect(args({})).toEqual(plain);
    expect(args({ CLEAN: 'false', COUNTRIES: 'SE,FI' })).toEqual([
      ...plain,
      '[--countries]',
      '[SE,FI]',
    ]);
    expect(args({ CLEAN: 'true', COUNTRIES: 'SE' })).toEqual(['[finder:import]', '[--clean]']);
    const hostile = 'x"; touch hostile $(touch hostile) `touch hostile`';
    expect(args({ RELEASE: hostile, COUNTRIES: hostile })).toEqual([
      '[finder:import]',
      '[--release]',
      `[${hostile}]`,
      '[--if-new]',
      '[--report]',
      report,
      '[--countries]',
      `[${hostile}]`,
    ]);
    expect(existsSync(join(scratch, 'hostile'))).toBe(false);
  });

  it('passes only what the command accepts', async () => {
    const script = scriptOf(stepNamed('Import or clean')) ?? '';
    // No address: the command reads its arguments, then stops before it opens anything.
    const env = { APP_ENV: 'production' };
    for (const inputs of [{}, { COUNTRIES: 'SE,FI' }, { CLEAN: 'true' }]) {
      const run = bash(script, { RELEASE: 'latest', COUNTRIES: '', CLEAN: '', ...inputs });
      const argv = [...run.stdout.matchAll(/^\[(.*)\]$/gm)].map((m) => m[1] ?? '').slice(1);
      expect(argv.length).toBeGreaterThan(0);
      const said: string[] = [];
      const say = (line: string) => said.push(line);
      expect(await placesImport({ argv, env, log: say, error: say })).toBe(1);
      expect(said.join('\n')).toContain('FINDER_IMPORT_DATABASE_URL is missing');
    }
  });

  it('activates no release', () => {
    expect(code).not.toMatch(/activate|psql|finder_catalogue_|\bcurl\b|\bgh\b/i);
    expect(code.match(/pnpm [\w:-]+( --[\w-]+)?/g)).toEqual([
      'pnpm install --frozen-lockfile',
      'pnpm finder:import --clean',
      'pnpm finder:import',
    ]);
  });

  it('gives the command the address of the import alone: none of the owner, no key of the app', () => {
    const env = stepNamed('Import or clean');
    const from = (name: string) => `${name}: \${{ secrets.${name} }}`;
    for (const line of ['APP_ENV: production', ...SECRETS.map((name) => from(name))]) {
      expect(env).toContain(`\n          ${line}\n`);
    }
    expect(text).not.toMatch(/FILES_S3_|MIGRATOR_|TENANT_DATABASE|\bPLATFORM_DATABASE/);
    const used = [...code.matchAll(/secrets\.(\w+)/g)].map((m) => m[1]);
    expect(new Set(used)).toEqual(new Set([...SECRETS, 'FINDER_S3_REGION']));
    expect(code).not.toMatch(/secrets\[|toJSON\(secrets|secrets: inherit/);
    // Only the check and the command see them: the installation does not.
    const withSecrets = steps.filter((s) => s.includes('secrets.'));
    expect(withSecrets).toEqual([steps[0], env]);
    expect(code.slice(0, code.indexOf('\n    steps:\n'))).not.toMatch(/secrets\.|\benv:/);
  });

  it('uses the actions of ci.yml in the same versions, each pinned to a commit', () => {
    // Each with the line above it, which names the version.
    const uses = (yaml: string) =>
      yaml
        .split('\n')
        .flatMap((l, i, all) => (/\buses:/.test(l) ? [`${all[i - 1]?.trim()}\n${l.trim()}`] : []));
    const ci = uses(read('.github/workflows/ci.yml'));
    expect(uses(text)).toHaveLength(3);
    for (const pair of uses(text)) {
      expect(pair).toMatch(/^# (v\d+) \(\1\.\d+\.\d+\)\n- uses: [\w-]+\/[\w-]+@[0-9a-f]{40}$/);
      expect(ci).toContain(pair);
    }
    expect(text).not.toMatch(/@v\d/);
  });
});
