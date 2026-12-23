// Tests of the ci-workflow check (autobuild/SPEC.md of track TCI, QCI.1 and QCI.2): GitHub runs
// the workflow on pull requests and on pushes to main only. Every case takes the repository's
// own workflow, replaces its trigger section (from the line `on:` up to the line `jobs:`),
// writes the result under a temporary root and runs `node tools/checks/ci-workflow.mjs <root>`.
// The cases of job `migrate` (TS6BS08) change that job instead: the release waits for every database.
// The workflow text is read at run time, never pasted here: it holds words other checks look for.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const checkFile = join(repo, 'tools', 'checks', 'ci-workflow.mjs');
const fixtures = join(repo, 'tools', 'checks', 'fixtures', 'ci-workflow');
const workflowRel = join('.github', 'workflows', 'ci.yml');

const E1 = 'the push trigger has no "branches" filter';
const E2 = 'the push trigger must be limited to main';
const E3 = 'the pull_request trigger must have no branch filter';

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function run(root: string): { status: number | null; out: string; stderr: string } {
  const r = spawnSync('node', [checkFile, root], { encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}`, stderr: r.stderr };
}

// The repository's workflow with its trigger section replaced by `section` (lines, no `jobs:`).
function withTrigger(section: string[] | null): string {
  const lines = readFileSync(join(repo, workflowRel), 'utf8').split('\n');
  if (section === null) return lines.join('\n');
  const start = lines.findIndex((l) => /^on:/.test(l));
  const end = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return [...lines.slice(0, start), ...section, '', ...lines.slice(end)].join('\n');
}

function check(section: string[] | null) {
  return checkText(withTrigger(section));
}

function checkText(workflow: string) {
  const root = mkdtempSync(join(tmpdir(), 'ci-workflow-'));
  roots.push(root);
  const file = join(root, workflowRel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, workflow);
  return run(root);
}

const pushWith = (...under: string[]) => ['on:', '  push:', ...under, '  pull_request:'];

describe('ci-workflow: the triggers', () => {
  it('passes the workflow as it is in the repository', () => {
    const r = check(null);
    expect(r.out).toContain('ci-workflow ok');
    expect(r.status).toBe(0);
  });

  it.each([
    ['bare main', pushWith('    branches: [main]')],
    ['single quotes', pushWith("    branches: ['main']")],
    ['double quotes', pushWith('    branches: ["main"]')],
    ['spaces inside the brackets', pushWith('    branches: [ main ]')],
    ['spaces at the line end', pushWith('    branches: [main]  ')],
    [
      'empty lines in the trigger section',
      ['on:', '  push:', '', '    branches: [main]', '', '  pull_request:'],
    ],
  ])('accepts push limited to main: %s', (_name, section) => {
    const r = check(section);
    expect(r.out).toContain('ci-workflow ok');
    expect(r.status).toBe(0);
  });

  it('refuses push with nothing under it (E1, not E2)', () => {
    const r = check(pushWith());
    expect(r.status).toBe(1);
    expect(r.out).toContain(E1);
    expect(r.out).not.toContain(E2);
  });

  it.each([
    ['only branches-ignore', pushWith('    branches-ignore: [main]')],
    ['only tags', pushWith("    tags: ['v*']")],
    ['only a comment line', pushWith('    # branches: [main]')],
  ])('refuses push without a branches filter: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain(E1);
  });

  it.each([
    ["'**'", "['**']"],
    ["'*'", "['*']"],
    ['main and claude/**', "[main, 'claude/**']"],
    ['mainline', '[mainline]'],
    ['empty list', '[]'],
  ])('refuses a branches filter that is not main: %s', (_name, list) => {
    const r = check(pushWith(`    branches: ${list}`));
    expect(r.status).toBe(1);
    expect(r.out).toContain(E2);
    expect(r.out).not.toContain(E1);
  });

  it.each([
    ['one item', pushWith('    branches:', '      - main')],
    ['two items', pushWith('    branches:', '      - main', '      - develop')],
  ])('refuses a block list under branches: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain(E2);
  });

  it.each([
    ['tags', pushWith('    branches: [main]', "    tags: ['v*']")],
    ['branches-ignore', pushWith('    branches: [main]', '    branches-ignore: [x]')],
  ])('refuses a second line under push: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain(E2);
  });

  it.each([
    ['a list', ['on: [push, pull_request]']],
    ['a single word', ['on: push']],
  ])('refuses an inline trigger section: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain('ci-workflow check failed');
  });

  it.each([
    ['inline', [...pushWith('    branches: [main]'), 'on: push']],
    ['quoted', [...pushWith('    branches: [main]'), '"on":', '  push:', '  pull_request:']],
  ])('refuses a second top-level on key after the accepted section: %s', (_name, section) => {
    const r = check(section);
    expect(r.status).toBe(1);
    expect(r.out).toContain('more than one top-level "on" key');
  });

  it.each([
    ['branches', '    branches: [main]'],
    ['branches-ignore', '    branches-ignore: [x]'],
  ])('refuses a branch filter under pull_request: %s', (_name, line) => {
    const r = check(['on:', '  push:', '    branches: [main]', '  pull_request:', line]);
    expect(r.status).toBe(1);
    expect(r.out).toContain(E3);
  });

  it.each(['push-no-branch-filter', 'push-all-branches', 'pull-request-branch-filter'])(
    'fails on the fixture %s with exactly its one expected error',
    (name) => {
      const r = run(join(fixtures, name));
      expect(r.status).toBe(1);
      const errorLines = r.stderr.split('\n').filter((l) => l.startsWith('  '));
      expect(errorLines).toHaveLength(1);
      const expected = readFileSync(join(fixtures, name, 'expect.txt'), 'utf8').trim();
      expect(errorLines[0]).toContain(expected);
    },
  );
});

describe('ci-workflow: job migrate', () => {
  const ALL = 'pnpm db:migrate --all';
  const GATE = 'pnpm db:versions --gate';
  // biome-ignore lint/suspicious/noTemplateCurlyInString: an expression of the workflow, as text
  const SECRET = 'DATABASE_SECRET_KEYS: ${{ secrets.DATABASE_SECRET_KEYS }}';
  const NO_ALL = `job migrate does not run "${ALL}"`;
  const NO_GATE = `job migrate does not run "${GATE}"`;
  const GATE_FIRST = `job migrate runs "${GATE}" before "${ALL}"`;
  const NO_SECRET = `job migrate needs "${SECRET}" in its "env"`;

  /** The repository's workflow with the lines of job migrate changed by `edit`. */
  function withJob(edit: (job: string[]) => string[]): string {
    const lines = readFileSync(join(repo, workflowRel), 'utf8').split('\n');
    const start = lines.indexOf('  migrate:');
    const end = lines.indexOf('  deploy:');
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
    return [...lines.slice(0, start), ...edit(lines.slice(start, end)), ...lines.slice(end)].join(
      '\n',
    );
  }

  /** Replaces the one line that ends with `text` by `by` (null: leaves the line out). */
  const swap = (text: string, by: string | null) => (job: string[]) => {
    expect(job.filter((l) => l.endsWith(text))).toHaveLength(1);
    return job.flatMap((l) =>
      l.endsWith(text) ? (by === null ? [] : [l.slice(0, -text.length) + by]) : [l],
    );
  };

  function errorsOf(workflow: string): string[] {
    const r = checkText(workflow);
    expect(r.status).toBe(1);
    return r.stderr.split('\n').filter((l) => l.startsWith('  '));
  }

  it.each([
    ['the bare command', swap(ALL, 'pnpm db:migrate'), NO_ALL],
    ['an option after --all', swap(ALL, `${ALL} --target dev`), NO_ALL],
    ['no gate', swap(`run: ${GATE}`, null), NO_GATE],
    ['db:versions without --gate', swap(GATE, 'pnpm db:versions'), NO_GATE],
    ['a gate in a comment only', swap(`run: ${GATE}`, `# run: ${GATE}`), NO_GATE],
    [
      'the gate first',
      (job: string[]) => swap('SWAP', GATE)(swap(GATE, ALL)(swap(ALL, 'SWAP')(job))),
      GATE_FIRST,
    ],
    [
      'a second migration after the gate',
      (job: string[]) => [...job, `      - run: ${ALL}`],
      GATE_FIRST,
    ],
    ['no key secret', swap(SECRET, null), NO_SECRET],
    ['an empty key', swap(SECRET, "DATABASE_SECRET_KEYS: ''"), NO_SECRET],
    [
      'the key in the env of a step only',
      (job: string[]) => [...swap(SECRET, null)(job), '        env:', `          ${SECRET}`],
      NO_SECRET,
    ],
  ])('refuses %s with one message', (_name, edit, message) => {
    const errors = errorsOf(withJob(edit));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(message);
  });

  it('refuses a workflow without the job', () => {
    expect(errorsOf(withJob(() => [])).join('\n')).toContain('ci.yml has no job "migrate"');
  });

  it.each(['migrate-without-all', 'migrate-without-gate', 'migrate-gate-first'])(
    'fails on the fixture %s with exactly its one expected error',
    (name) => {
      const r = run(join(fixtures, name));
      expect(r.status).toBe(1);
      const errorLines = r.stderr.split('\n').filter((l) => l.startsWith('  '));
      expect(errorLines).toHaveLength(1);
      const expected = readFileSync(join(fixtures, name, 'expect.txt'), 'utf8').trim();
      expect(errorLines[0]).toContain(expected);
    },
  );
});
