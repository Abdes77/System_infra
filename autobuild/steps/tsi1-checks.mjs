// Checks of track TSI1's gates. Run from anywhere: `node autobuild/steps/tsi1-checks.mjs <command>`.
//   static                 typecheck, lint and check of tools/verify.mjs; `check` runs beside the other two
//   tests <path...>        each path exists (a missing one would only be skipped by vitest); one vitest run of them passes
//   split <path...>        the same with platform and tenants in different databases (ERP_TEST_ENV=split)
//   verified <step id>     the report says that a full `pnpm verify` ended with 0
//   browser                TSI1S10c: the two browser files pass and take at most 60 s together; the report says so
//   readings               TSI1S13: readings, suites and log are there, nothing else changed
//   docs                   TSI1S14: sections, names, decisions; no line deleted but those the brief names
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const errors = [];
const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const BROWSER = ['e2e/admin/automations.spec.ts', 'e2e/a11y/automations.spec.ts'];
const BROWSER_MOST_SECONDS = 60;
const LAST_DECISION = 18;

/** Runs a command; its output is shown when it ends, so that two beside each other stay readable. */
function run(cmd, args) {
  const start = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.stderr.on('data', (d) => (text += d));
    child.on('error', (e) => resolve({ status: 1, text: String(e) }));
    child.on('close', (status) => {
      const label = [cmd, ...args].join(' ');
      if (status !== 0) console.error(text.slice(-20_000));
      console.log(`${label}: exit ${status} in ${Math.round((Date.now() - start) / 1000)} s`);
      if (status !== 0) errors.push(`${label} ended with ${status}`);
      resolve({ status, text });
    });
  });
}

function vitest(paths, env = {}) {
  if (paths.length === 0) errors.push('no test named');
  for (const p of paths) if (!existsSync(join(root, p))) errors.push(`${p} is missing`);
  if (errors.length) return;
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths], { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) errors.push(`vitest ended with ${r.status}`);
}

const commands = {
  async static() {
    const only = (phase) => run('node', ['tools/verify.mjs', '--only', phase]);
    // Each start empties .tmp/verify, where these three phases keep nothing; the pause keeps two starts apart.
    const check = only('check');
    await wait(5000);
    await only('typecheck');
    await only('lint');
    await check;
  },
  tests: (paths) => vitest(paths),
  split: (paths) => vitest(paths, { ERP_TEST_ENV: 'split' }),
  verified([id]) {
    if (!/^Verify: exit 0 in [0-9.,]+ s/m.test(read(`autobuild/reports/${id}.md`))) {
      errors.push(`autobuild/reports/${id}.md has no line "Verify: exit 0 in <seconds> s" from a full pnpm verify`);
    }
  },
  browser() {
    for (const f of BROWSER) if (!existsSync(join(root, f))) errors.push(`${f} is missing`);
    if (errors.length) return;
    const out = join(tmpdir(), `tsi1-browser-${process.pid}.json`);
    const r = spawnSync('pnpm', ['test:e2e', ...BROWSER, '--reporter=json'], {
      cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: out },
    });
    const report = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;
    rmSync(out, { force: true });
    if (r.status !== 0 || !report) {
      console.error(`${r.stdout}\n${r.stderr}`.slice(-8000));
      errors.push(`the browser files ended with ${r.status}`);
    }
    if (!report) return;
    const seconds = {};
    const walk = (suite) => {
      for (const spec of suite.specs ?? []) {
        for (const t of spec.tests) for (const x of t.results) seconds[spec.file] = (seconds[spec.file] ?? 0) + x.duration / 1000;
      }
      for (const s of suite.suites ?? []) walk(s);
    };
    report.suites.forEach(walk);
    const total = Object.values(seconds).reduce((a, b) => a + b, 0);
    console.log(`browser: ${total.toFixed(1)} s of ${BROWSER_MOST_SECONDS} ${JSON.stringify(seconds)}`);
    if (Object.keys(seconds).length !== BROWSER.length) errors.push('one of the two files ran no test');
    if (report.stats.skipped > 0) errors.push(`${report.stats.skipped} tests are skipped`);
    if (total > BROWSER_MOST_SECONDS) errors.push(`${total.toFixed(1)} s of browser time, at most ${BROWSER_MOST_SECONDS} s`);
    // While the builder itself runs this, its report is not there yet; at the gate it is.
    const own = read('autobuild/reports/TSI1S10c.md');
    if (own && !/^Browser seconds: [0-9.]+ of 60/m.test(own)) errors.push('the report has no line "Browser seconds: <n> of 60 (...)"');
  },
  readings() {
    const now = JSON.parse(read('autobuild/kpi.json') || '{}');
    const log = read('docs/KPI_LOG.md');
    const before = git('show', 'HEAD:docs/KPI_LOG.md');
    if (!log.startsWith(before.trimEnd())) errors.push('docs/KPI_LOG.md: earlier rows changed');
    const rows = log.slice(before.trimEnd().length).split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').map((c) => c.trim()));
    for (const id of ['K1', 'K2', 'K4', 'KSI9', 'KSI5-pick', 'KSI11', 'KSI3-units']) {
      const kpi = now[id];
      if (!kpi || kpi.value === null || kpi.value === undefined || typeof kpi.pass !== 'boolean') errors.push(`autobuild/kpi.json: ${id} has no reading`);
      const own = rows.filter((r) => r[3] === id);
      if (own.length === 0) errors.push(`docs/KPI_LOG.md: no new row of ${id}`);
      else if (kpi && !own.at(-1)[5].startsWith(kpi.pass ? 'target met' : 'target missed')) errors.push(`docs/KPI_LOG.md: the note of ${id} does not begin with its verdict`);
      if (['K1', 'K2', 'K4'].includes(id) && kpi?.pass !== true) errors.push(`${id} is not passed`);
    }
    const suites = JSON.parse(read('docs/acceptance/suites.json') || '[]');
    const old = JSON.parse(git('show', 'HEAD:docs/acceptance/suites.json') || '[]');
    for (const id of ['check:selftest', 'kpi:k1', 'kpi:k2', 'kpi:k4', 'test:e2e', 'test:a11y']) {
      const mine = suites.find((s) => s.id === id);
      if (mine?.result !== 'pass') errors.push(`docs/acceptance/suites.json: ${id} is ${mine?.result ?? 'missing'}`);
      else if (mine.at === old.find((s) => s.id === id)?.at) errors.push(`docs/acceptance/suites.json: ${id} was not run in this step`);
    }
    const owns = ['docs/acceptance/', 'autobuild/kpi.json', 'docs/KPI_LOG.md', 'tools/accept/suites.json', 'autobuild/state.json', 'autobuild/reports/', 'autobuild/logs/'];
    for (const f of git('status', '--porcelain', '-uall').split('\n').filter(Boolean).map((l) => l.slice(3))) {
      if (!owns.some((o) => f.startsWith(o))) errors.push(`${f} changed in this step`);
    }
  },
  docs() {
    const part = (file, heading) => (read(file).split(`\n${heading}\n`)[1] ?? '').split(/\n## /)[0];
    const need = (file, heading, names) => {
      const text = part(file, heading);
      if (!text) errors.push(`${file} has no section "${heading}"`);
      for (const n of names) if (!text.includes(n)) errors.push(`${file}, "${heading}": ${n} is not named`);
      return text;
    };
    const recipe = need('docs/HOWTO.md', '## Make an automation improvable', ['defineAutomation', 'definitions.ts', 'automation.ts', 'automation-run.ts', 'exceptions.json', 'registerAutomation', 'withVersion', 'mayAct', 'noted', 'VersionFailure', 'noteQuiet', 'results', 'meanBefore', 'toolNames', 'upgrade', 'knowledge.extract', 'never', 'output', 'most']);
    if (recipe.trim().split('\n').length > 60) errors.push('the recipe has more than 60 lines');
    const arch = need('docs/ARCHITECTURE.md', '## Versions of automations on the server (track TSI1)', ['platform.automations', 'automation_versions', 'automation_events', 'automation_switches', 'automation_totals', 'tenant.automation_units', 'automation_state', 'automation_content', 'automation_totals_put', 'automations.trials', 'automations.replay', 'automations.read', 'automations.manage', '/automations']);
    if (arch.trim().split('\n').length > 130) errors.push('the architecture section has more than 130 lines');
    need('docs/RUNBOOK.md', '## Switch an automation to the version of the code', []);
    const block = need('docs/DECISIONS.md', '## Track TSI1 (every automation as numbered versions)', []);
    for (let i = 1; i <= LAST_DECISION; i++) if (!new RegExp(`\\bP${i}\\b`).test(block)) errors.push(`docs/DECISIONS.md: P${i} is missing`);
    const gone = git('diff', 'HEAD', '--', 'docs').split('\n').filter((l) => /^-(?!--)/.test(l));
    for (const l of gone) if (!/automations|server|TSI1/.test(l)) errors.push(`a line of another track is gone: ${l}`);
    if (gone.length > 8) errors.push(`${gone.length} lines deleted; the brief names the import list only`);
    for (const f of git('status', '--porcelain', '-uall').split('\n').filter(Boolean).map((l) => l.slice(3))) {
      if (!f.startsWith('docs/') && !f.startsWith('autobuild/')) errors.push(`${f} changed in this step`);
    }
  },
};

const [name, ...rest] = process.argv.slice(2);
if (!Object.hasOwn(commands, name ?? '')) {
  console.error(`usage: tsi1-checks.mjs ${Object.keys(commands).join('|')}`);
  process.exit(2);
}
await commands[name](rest);
if (errors.length) {
  console.error(`tsi1 ${name} failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`tsi1 ${name} ok`);
