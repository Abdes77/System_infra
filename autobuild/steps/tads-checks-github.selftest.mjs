// Self-test of `tads-checks.mjs github`, `verified` and `only` with invented answers of GitHub. No test of the product, no
// database, no install, nothing sent: a clone of this checkout in the folder for temporary files, and a `gh` of our own in front.
//   node autobuild/steps/tads-checks-github.selftest.mjs
import { spawnSync } from 'node:child_process';
import { appendFileSync, chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const STEP = 'TADSS10d';
const TOOL = 'autobuild/steps/tads-checks.mjs';
const CODE = 'packages/server/src/advertising/core/github-selftest.ts';
const top = mkdtempSync(join(tmpdir(), 'tads-github-'));
const dir = join(top, 'repo');
const answers = join(top, 'answers.json');
const run = (cmd, args, env = {}) => spawnSync(cmd, args, { cwd: existsSync(dir) ? dir : process.cwd(), encoding: 'utf8', maxBuffer: 1 << 26, env: { ...process.env, ...env } });
const git = (...a) => {
  const r = run('git', a);
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const tool = (...a) => {
  const r = run('node', [TOOL, ...a], { PATH: `${top}/bin:${process.env.PATH}`, ANSWERS: answers });
  return { ok: r.status === 0, text: `${r.stdout}${r.stderr}` };
};
let failed = 0;
const expect = (name, ok, text) => {
  if (!ok) failed += 1;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n${text}`}`);
};

try {
  // The `gh`: pages of seven, so that more than one page is read; it knows one address alone.
  mkdirSync(join(top, 'bin'));
  writeFileSync(join(top, 'bin/gh'), `#!/usr/bin/env node
const [, , api, path] = process.argv;
const m = /^repos\\/Abdes77\\/System_infra\\/commits\\/([0-9a-f]{40})\\/check-runs\\?per_page=100&page=([0-9]+)$/.exec(path ?? '');
if (api !== 'api' || !m) { console.error('unknown request ' + path); process.exit(1); }
const all = JSON.parse(require('node:fs').readFileSync(process.env.ANSWERS, 'utf8'));
console.log(JSON.stringify({ total_count: all.length, check_runs: all.slice((m[2] - 1) * 7, m[2] * 7) }));
`);
  chmodSync(join(top, 'bin/gh'), 0o755);
  const root = git('rev-parse', '--show-toplevel');
  git('clone', '--shared', '--quiet', '--no-tags', root, dir);
  git('config', 'user.name', 'self-test');
  git('config', 'user.email', 'self-test@example.invalid');
  cpSync(join(root, TOOL), join(dir, TOOL));
  git('commit', '--quiet', '--allow-empty', '-am', 'autobuild: the tool as it is now');
  const issued = git('rev-parse', 'HEAD');

  // A step under way, its work committed before the gate under another first line.
  const state = JSON.parse(readFileSync(join(dir, 'autobuild/state.json'), 'utf8'));
  state.current = { id: STEP, phase: 'build', attempt: 1, base: issued, issued: true };
  writeFileSync(join(dir, 'autobuild/state.json'), `${JSON.stringify(state, null, 1)}\n`);
  const report = join(dir, `autobuild/reports/${STEP}.md`);
  const record = join(dir, `autobuild/reports/${STEP}.verify.json`);
  const begin = () => { rmSync(record, { force: true }); writeFileSync(report, 'STATUS: DONE\n\nFull run: left to the session\n'); };
  begin();
  writeFileSync(join(dir, CODE), 'export const one = 1;\n');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'work of the step');
  const sha = git('rev-parse', 'HEAD');

  let id = 0;
  const job = (name, conclusion = 'success', more = {}) => {
    id += 1;
    return { id, name, status: 'completed', conclusion, head_sha: sha, started_at: '2026-12-30T01:00:00Z', completed_at: '2026-12-30T01:20:00Z', app: { slug: 'github-actions' }, ...more };
  };
  const names = ['static', ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `tests (${n})`), 'verify', 'browser (1)', 'browser (2)', 'browser (3)', 'second-factor', 'e2e'];
  const green = () => [...names.map((n) => job(n)), job('migrate', 'skipped'), job('deploy', 'skipped')];
  const instead = (name, ...by) => [...green().filter((c) => c.name !== name), ...by];
  const refused = (name, runs, says) => {
    begin();
    writeFileSync(answers, JSON.stringify(runs));
    const r = tool('github', STEP, sha);
    expect(`refused: ${name}`, !r.ok && r.text.includes(says) && !existsSync(record) && !tool('verified', STEP).ok, r.text);
  };
  const accepted = (name, runs) => {
    begin();
    writeFileSync(answers, JSON.stringify(runs));
    const r = tool('github', STEP, sha);
    const v = tool('verified', STEP);
    expect(`accepted: ${name}`, r.ok && v.ok && readFileSync(report, 'utf8') === `STATUS: DONE\n\nVerify: exit 0 in 1200 s (GitHub, ${sha}, 15 jobs)\n`, r.text + v.text);
  };

  accepted('every job green, migrate and deploy skipped', green());
  accepted('an older red with a newer green, the newer one first in the list', [job('tests (4)', 'success', { id: 900 }), ...instead('tests (4)', job('tests (4)', 'failure'))]);
  refused('an older green with a newer red', instead('tests (4)', job('tests (4)'), job('tests (4)', 'failure')), 'job "tests (4)" ended with failure');
  refused('one shard missing', instead('tests (5)'), 'job "tests (5)" is missing');
  refused('one red', instead('browser (2)', job('browser (2)', 'failure')), 'job "browser (2)" ended with failure');
  refused('one still running', instead('e2e', job('e2e', null, { status: 'in_progress', completed_at: null })), 'job "e2e" has not ended: in_progress');
  refused('one queued again after a green', instead('static', job('static'), job('static', null, { status: 'queued', completed_at: null })), 'job "static" has not ended: queued');
  refused('a skipped shard', instead('tests (8)', job('tests (8)', 'skipped')), 'job "tests (8)" ended with skipped');
  refused('one cancelled', instead('second-factor', job('second-factor', 'cancelled')), 'job "second-factor" ended with cancelled');
  refused('a red job of another workflow', [...green(), job('generated', 'failure')], 'job "generated" ended with failure');
  refused('a job of that name by another app', instead('verify', job('verify', 'success', { app: { slug: 'other' } })), 'job "verify" is missing');
  refused('no run at all', [], 'job "static" is missing');
  refused('an answer about another commit', green().map((c) => ({ ...c, head_sha: issued })), `not of ${sha}`);

  // Another commit's code, and changes after the run.
  begin();
  writeFileSync(answers, JSON.stringify(green()));
  const other = tool('github', STEP, issued);
  expect('refused: a commit without the work', !other.ok && other.text.includes(CODE) && !existsSync(record), other.text);
  appendFileSync(join(dir, CODE), 'export const two = 2;\n');
  const later = tool('github', STEP, sha);
  expect('refused: the code here was changed after the commit', !later.ok && later.text.includes(CODE) && !existsSync(record), later.text);
  git('checkout', '--', CODE);
  writeFileSync(join(dir, 'packages/server/src/advertising/core/new-selftest.ts'), 'export {};\n');
  const more = tool('github', STEP, sha);
  expect('refused: a new file that is in no commit', !more.ok && more.text.includes('new-selftest.ts'), more.text);
  rmSync(join(dir, 'packages/server/src/advertising/core/new-selftest.ts'));

  accepted('again, for what follows', green());
  appendFileSync(join(dir, 'docs/DECISIONS.md'), '\nself-test\n');
  expect('verified: a document may change after the run', tool('verified', STEP).ok, '');
  git('commit', '--quiet', '-am', `${STEP}: the commit of the gate`);
  expect('verified: the commit of the gate on top changes nothing', tool('verified', STEP).ok, tool('verified', STEP).text);
  appendFileSync(join(dir, CODE), 'export const two = 2;\n');
  const after = tool('verified', STEP);
  expect('verified refuses: code changed after the run', !after.ok && after.text.includes(CODE), after.text);
  git('checkout', '--', CODE);
  const kept = readFileSync(record, 'utf8');
  for (const [name, change] of [
    ['another commit written in', (x) => { x.sha = issued; }],
    ['a job left out', (x) => { delete x.jobs['tests (3)']; }],
    ['the source left out', (x) => { delete x.source; }],
  ]) {
    const x = JSON.parse(kept);
    change(x);
    writeFileSync(record, JSON.stringify(x));
    expect(`verified refuses: ${name}`, !tool('verified', STEP).ok, '');
  }
  writeFileSync(record, kept);

  // `only` and `scope` see what was committed before the gate, whatever the first line of that commit says.
  state.current.id = 'TADSS07e';
  writeFileSync(join(dir, 'autobuild/state.json'), `${JSON.stringify(state, null, 1)}\n`);
  const only = tool('only', 'TADSS07e');
  expect('only: names a file of a commit made before the gate', !only.ok && only.text.includes(`TADSS07e may not change ${CODE}`), only.text);
  mkdirSync(join(dir, 'packages/crm'), { recursive: true });
  writeFileSync(join(dir, 'packages/crm/x.ts'), 'export {};\n');
  git('add', '-A');
  git('commit', '--quiet', '-m', 'work outside');
  const scope = tool('scope');
  expect('scope: names a file of a commit made before the gate', !scope.ok && scope.text.includes('packages/crm/x.ts'), scope.text);
} finally {
  rmSync(top, { recursive: true, force: true });
}
console.log(failed === 0 ? 'self-test: all as expected' : `self-test: ${failed} not as expected`);
process.exit(failed === 0 ? 0 : 1);
