// Checks of track TAS3 that need more than one line. Belongs in autobuild/steps/ (plan files: a
// builder runs it and never edits it). Run from the repository root:
//   node autobuild/steps/tas3-checks.mjs shell <bytes>
//     The first load of the client may be at most <bytes> larger than main's at the merge base. The
//     base is main's own tree, unpacked, installed from the local store and built here with the
//     same tools (as tools/rehearse/upgrade.mjs does), once per merge base. So a merge of main
//     moves the limit with main and never with this track.
//   node autobuild/steps/tas3-checks.mjs browser
//     Runs e2e/a11y/voice.spec.ts: one test, passed, at most 60 s in the browser.
//   node autobuild/steps/tas3-checks.mjs accept
//     The recorded suites of TAS3S09, each newer than the last commit that touched code. K1 over its
//     240 s and K2 over its 100 s stand as "not met on time" when a whole run without that limit
//     reads the target (order 327); the browser suite over its 2,400 s counts as "not run whole
//     locally" (order 132). Each must be said in the report.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';

const DIR = '.tmp/tas3';
const SPEC = 'e2e/a11y/voice.spec.ts';
const BROWSER_MAX_S = 60;
const REPORT = 'autobuild/reports/TAS3S09.md';

const fail = (text) => {
  console.error(text);
  process.exit(1);
};
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

/** Runs a command; its output goes to a log in DIR, the end of it is shown when it fails. */
function run(name, command, args, options = {}) {
  const r = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 28, ...options });
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  writeFileSync(`${DIR}/${name}.log`, out);
  if (r.status !== 0) fail(`${command} ${args.join(' ')} failed\n${out.slice(-3000)}`);
}

function shell(allowed) {
  if (!Number.isInteger(allowed) || allowed < 0) fail('usage: tas3-checks.mjs shell <bytes>');
  const base = git('merge-base', 'HEAD', 'origin/main');
  const known = `${DIR}/shell-base.json`;
  if (!existsSync(known) || json(known).commit !== base) {
    const tree = `${DIR}/shell-base`;
    rmSync(tree, { recursive: true, force: true });
    mkdirSync(tree, { recursive: true });
    run('shell-base-tree', 'bash', ['-c', `set -o pipefail; git archive ${base} | tar -x -C ${tree}`]);
    run('shell-base-install', 'pnpm', ['install', '--offline', '--frozen-lockfile'], { cwd: tree });
    run('shell-base-build', 'node', ['tools/bundle/report.mjs'], { cwd: tree });
    const { shellBytesGzip: bytes } = json(`${tree}/apps/client/dist/bundle-report.json`);
    writeFileSync(known, `${JSON.stringify({ commit: base, bytes })}\n`);
    rmSync(tree, { recursive: true, force: true });
  }
  run('shell-now', 'pnpm', ['bundle:report']);
  const { bytes } = json(known);
  const { shellBytesGzip: now } = json('apps/client/dist/bundle-report.json');
  const line = `first load: main ${base.slice(0, 9)} ${bytes}, now ${now}, ${now - bytes} more (allowed ${allowed})`;
  if (!(now - bytes <= allowed)) fail(line);
  console.log(line);
}

function browser() {
  const out = `${DIR}/browser.json`;
  rmSync(out, { force: true });
  run('browser', 'pnpm', ['test:e2e', SPEC, '--reporter=list,json'], {
    env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_FILE: `${process.cwd()}/${out}` },
  });
  const { stats, suites } = json(out);
  const results = [];
  const walk = (suite) => {
    for (const spec of suite.specs ?? []) for (const t of spec.tests) results.push(...t.results);
    for (const inner of suite.suites ?? []) walk(inner);
  };
  for (const suite of suites) walk(suite);
  const seconds = results.reduce((sum, r) => sum + r.duration, 0) / 1000;
  const line = `browser: ${stats.expected} passed, ${seconds.toFixed(1)} s (allowed 1 test, ${BROWSER_MAX_S} s)`;
  if (stats.expected !== 1 || stats.unexpected || stats.flaky || stats.skipped) fail(line);
  if (!(seconds <= BROWSER_MAX_S)) fail(line);
  console.log(line);
}

function accept() {
  const code = ['packages', 'apps', 'templates', 'e2e', 'tools', 'package.json', 'pnpm-lock.yaml'];
  const last = git('log', '-1', '--format=%cI', '--', ...code);
  const since = Date.parse(last);
  if (!(since > 0)) fail('no date of the last commit that touched code');
  const entries = json('docs/acceptance/suites.json');
  const report = text(REPORT);
  const bad = [];
  const newer = (id) => {
    const e = entries.find((x) => x.id === id);
    return e && Date.parse(e.at) > since ? e : undefined;
  };
  const need = (id) => {
    const e = newer(id);
    if (e?.result !== 'pass') bad.push(`${id}: ${e ? e.result : 'no run after that commit'}`);
  };
  for (const id of ['check:selftest', 'frozen:reviewed', 'e2e-gate:reviewed', 'kpi:k4']) need(id);

  // Stopped by its time alone: a whole run without that limit must have passed, and the report says "not met".
  const overTime = (id, name, log, target) => {
    if (!newer(id)?.timedOut) return need(id);
    const full = text(log);
    const whole = target.test(full) && /^VERIFY-END exit 0 /.test(full.trim().split('\n').at(-1));
    if (!whole || !(statSync(log).mtimeMs > since)) bad.push(`${id}: over its time and no whole run at its target in ${log}`);
    if (!new RegExp(`^${name}: .*not met`, 'm').test(report)) bad.push(`${id}: ${REPORT} does not say "not met" for its time`);
  };
  overTime('kpi:k1', 'K1', `${DIR}/k1-TAS3S09.log`, /^K1: 0 leaks\b/m);
  overTime('kpi:k2', 'K2', `${DIR}/k2full-TAS3S09.log`, /^K2: 100% \(/m);

  const e2e = newer('test:e2e');
  if (e2e?.timedOut) {
    if (!/^test:e2e: not run whole locally/m.test(report)) bad.push(`test:e2e: ${REPORT} lacks "test:e2e: not run whole locally"`);
  } else need('test:e2e');
  const own = `${DIR}/browser.json`;
  if (!existsSync(own) || !(statSync(own).mtimeMs > since)) bad.push(`${SPEC}: no run after that commit`);

  if (bad.length > 0) fail(`after the last code commit ${last}:\n${bad.join('\n')}`);
  console.log('accept: every suite is recorded after the last code commit');
}

mkdirSync(DIR, { recursive: true });
const [what, value] = process.argv.slice(2);
if (what === 'shell') shell(Number(value));
else if (what === 'browser') browser();
else if (what === 'accept') accept();
else fail('usage: tas3-checks.mjs shell <bytes> | browser | accept');
