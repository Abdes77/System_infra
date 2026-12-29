// Checks of track TSI1's gates. Run from anywhere: `node autobuild/steps/tsi1-checks.mjs <command>`.
//   static                    typecheck, lint and check of tools/verify.mjs; `check` runs beside the other two
//   tests <path...>           one vitest run: each path exists and has passed tests, none failed; no test is skipped or todo in a file that is
//                             named or that this track added or changed (other files of a named folder keep the skips they had, `test/live` above all)
//   split <path...>           the same with platform and tenants in different databases (ERP_TEST_ENV=split)
//   fixtures                  the 200 recorded requests of TSI1S02 are complete and are those of its last commit
//   record <step> <id> -- <command...>   runs the command, stamps exit code, seconds, time and tree into autobuild/reports/<step>.runs.json
//   full <step>               `record <step> verify -- pnpm verify`, with the test counts, and prints the line for the report
//   verified <step>           that stamp is green, is of this tree (a review: or of the built commit), and the report has its line
//   browser <step>            the two browser files pass in at most 60 s together; stamps the seconds. In TSI1S10c a change of product code needs `verified`
//   log <step>                TSI1S13: writes the readings that no measuring script writes, from the stamps, into kpi.json and docs/KPI_LOG.md
//   readings                  TSI1S13: stamps, readings, suites, log and report agree; nothing else changed
//   docs                      TSI1S14: sections, names, decisions; no line of another track is gone
//   remake-dbs                drops and makes the local databases anew (after a migration that was applied has changed); local only
// The plan pins this file by its hash (the first check of every step), for builders and reviewers alike.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const errors = [];
const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
const sha = (text) => createHash('sha256').update(text).digest('hex');
const gitRun = (args, env = {}) => spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, ...env } });
const git = (...args) => gitRun(args).stdout;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const changedFiles = () => git('status', '--porcelain', '-uall').split('\n').filter(Boolean).map((l) => l.slice(3).split(' -> ').at(-1));

const BROWSER = ['e2e/admin/automations.spec.ts', 'e2e/a11y/automations.spec.ts'];
const BROWSER_MOST_SECONDS = 60;
const LAST_DECISION = 26;
const RECORDED = 'packages/server/test/automations/';
const FIXTURES = ['knowledge-extract-requests.json', 'knowledge-extract-requests.test.ts', 'request-text.ts'].map((f) => RECORDED + f);
/** The commit the track started from, main and TKNW2 merged in. */
const START = '4ca6b7426';
const DATABASES_KEEP = /^(postgres|template[01])$/;
// The code a run proves. Left out: the floor of passed browser tests, which is raised after the runs.
const CODE = ['packages', 'apps', 'tools', 'e2e', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.dependency-cruiser.cjs', 'vitest.config.ts', 'playwright.config.ts', 'biome.json', 'turbo.json', 'tsconfig.base.json'].filter((f) => existsSync(join(root, f)));
const NOT_CODE = ['tools/accept/suites.json'];

// ---------- trees and stamps ----------

const treeOf = (treeish) => {
  const r = gitRun(['ls-tree', '-r', treeish, '--', ...CODE]);
  if (r.status !== 0) throw new Error(`git ls-tree: ${r.stderr}`);
  return sha(r.stdout.split('\n').filter((l) => !NOT_CODE.includes(l.split('\t')[1])).join('\n'));
};
/** The code as it lies in the working tree, new files among it, without touching the index. */
function workingTree() {
  const dir = mkdtempSync(join(tmpdir(), 'tsi1-'));
  try {
    const env = { GIT_INDEX_FILE: join(dir, 'index') };
    for (const args of [['read-tree', 'HEAD'], ['add', '-A', '--', ...CODE]]) {
      const r = gitRun(args, env);
      if (r.status !== 0) throw new Error(`git ${args[0]}: ${r.stderr}`);
    }
    return treeOf(gitRun(['write-tree'], env).stdout.trim());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const stampFile = (step) => `autobuild/reports/${step}.runs.json`;
const stamps = (step) => JSON.parse(read(stampFile(step)) || '{}');
function stamp(step, id, entry) {
  const all = stamps(step);
  all[id] = entry;
  writeFileSync(join(root, stampFile(step)), `${JSON.stringify(all, null, 2)}\n`);
}
/** A stamp of this code that ended with 0; else says what is wrong. */
function green(step, id, trees) {
  const s = stamps(step)[id];
  if (!s) return `${stampFile(step)} has no run "${id}"`;
  if (!trees.includes(s.tree)) return `the run "${id}" of ${step} was made with other code than this: run it again`;
  if (s.exit !== 0) return `the run "${id}" of ${step} ended with ${s.exit}`;
  return null;
}

function recordRun(step, id, command, more = () => ({})) {
  if (!/^TSI1S\w+$/.test(step ?? '') || !id || command.length === 0) {
    errors.push('usage: record <step> <id> -- <command...>');
    return null;
  }
  const tree = workingTree();
  const started = Date.now();
  const r = spawnSync(command[0], command.slice(1), { cwd: root, stdio: 'inherit' });
  const seconds = Math.round((Date.now() - started) / 1000);
  const entry = { command: command.join(' '), exit: r.status ?? 1, seconds, at: new Date(started).toISOString(), tree, ...more(started) };
  if (workingTree() !== tree) {
    errors.push('the code changed while the command ran: this run proves nothing');
    return null;
  }
  stamp(step, id, entry);
  if (entry.exit !== 0) errors.push(`${entry.command} ended with ${entry.exit}`);
  return entry;
}

// ---------- vitest ----------

function vitest(paths, env = {}) {
  if (paths.length === 0) errors.push('no test named');
  for (const p of paths) if (!existsSync(join(root, p))) errors.push(`${p} is missing`);
  if (errors.length) return;
  const dir = mkdtempSync(join(tmpdir(), 'tsi1-'));
  const out = join(dir, 'vitest.json');
  const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...paths, '--reporter=dot', '--reporter=json', `--outputFile.json=${out}`], {
    cwd: root, stdio: 'inherit', env: { ...process.env, ...env },
  });
  if (r.status !== 0) errors.push(`vitest ended with ${r.status}`);
  const report = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : { testResults: [] };
  rmSync(dir, { recursive: true, force: true });
  const files = report.testResults.map((t) => ({ name: relative(root, t.name).split('\\').join('/'), tests: t.assertionResults }));
  for (const p of paths) {
    const own = files.filter((f) => f.name === p || f.name.startsWith(`${p.replace(/\/$/, '')}/`));
    if (!own.some((f) => f.tests.some((t) => t.status === 'passed'))) errors.push(`${p}: no test passed`);
  }
  const since = gitRun(['diff', '--name-only', START]);
  if (since.status !== 0) errors.push(`git diff ${START}: ${since.stderr.trim()}`);
  const own = new Set([...since.stdout.split('\n'), ...changedFiles(), ...paths]);
  for (const f of files) {
    if (!own.has(f.name)) continue;
    const not = f.tests.filter((t) => t.status !== 'passed');
    if (not.length > 0) errors.push(`${f.name}: ${not.length} tests are ${[...new Set(not.map((t) => t.status))].join(', ')} ("${not[0].title}")`);
    if (f.tests.length === 0) errors.push(`${f.name} holds no test`);
  }
  console.log(`${files.reduce((n, f) => n + f.tests.filter((t) => t.status === 'passed').length, 0)} tests passed in ${files.length} files`);
}

/** Runs a command; its output is shown when it ends, so that two beside each other stay readable. */
function beside(cmd, args) {
  const start = Date.now();
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.stderr.on('data', (d) => (text += d));
    child.on('error', (e) => (text += String(e)));
    child.on('close', (status) => {
      const label = [cmd, ...args].join(' ');
      if (status !== 0) {
        console.error(text.slice(-20_000));
        errors.push(`${label} ended with ${status}`);
      }
      console.log(`${label}: exit ${status} in ${Math.round((Date.now() - start) / 1000)} s`);
      resolve();
    });
  });
}

const phase = () => JSON.parse(read('autobuild/state.json') || '{}').current?.phase ?? 'build';

function verified(step) {
  // After a review the builder's full run stands for the commit it built; the gate's own checks cover what the
  // reviewer changed, and the full run of the acceptance covers everything.
  const trees = phase() === 'review' ? [workingTree(), treeOf('HEAD')] : [workingTree()];
  const wrong = green(step, 'verify', trees);
  if (wrong) return errors.push(wrong);
  const s = stamps(step).verify;
  if (!(s.tests?.passed > 1000) || s.tests.failed !== 0) return errors.push(`the full run of ${step} has no count of passed tests`);
  if (!read(`autobuild/reports/${step}.md`).split('\n').includes(`Verify: exit 0 in ${s.seconds} s`)) {
    errors.push(`autobuild/reports/${step}.md has no line "Verify: exit 0 in ${s.seconds} s", the line that \`full\` printed`);
  }
}

const commands = {
  async static() {
    const only = (name) => beside('node', ['tools/verify.mjs', '--only', name]);
    // Each start empties .tmp/verify, where these three phases keep nothing; the pause keeps two starts apart.
    const check = only('check');
    await wait(5000);
    await only('typecheck');
    await only('lint');
    await check;
  },
  tests: (paths) => vitest(paths),
  split: (paths) => vitest(paths, { ERP_TEST_ENV: 'split' }),
  record([step, id, dashes, ...command]) {
    if (dashes !== '--') return errors.push('usage: record <step> <id> -- <command...>');
    recordRun(step, id, command);
  },
  full([step]) {
    const entry = recordRun(step, 'verify', ['pnpm', 'verify'], (started) => {
      const file = join(root, '.tmp/verify/vitest.json');
      if (!existsSync(file) || statSync(file).mtimeMs < started) return { tests: null };
      const j = JSON.parse(readFileSync(file, 'utf8'));
      return { tests: { passed: j.numPassedTests, failed: j.numFailedTests, notRun: j.numPendingTests + j.numTodoTests } };
    });
    if (entry) console.log(`\nThe line for the report:\nVerify: exit ${entry.exit} in ${entry.seconds} s`);
  },
  verified: ([step]) => verified(step),
  fixtures() {
    const data = JSON.parse(read(FIXTURES[0]) || '{}');
    const cases = Array.isArray(data.cases) ? data.cases : [];
    const need = (holds, what) => holds || errors.push(`${FIXTURES[0]}: ${what}`);
    need(cases.length === 200, `${cases.length} cases, not 200`);
    need(new Set(cases.map((c) => c.id)).size === cases.length, 'two cases have one id');
    need(new Set(cases.map((c) => JSON.stringify(c.input))).size === cases.length, 'two cases have the same input');
    need(cases.every((c) => /^[0-9a-f]{64}$/.test(c.sha256)), 'a case has no sha256');
    need(new Set(cases.map((c) => c.sha256)).size === cases.length, 'two cases have the same request');
    need(cases.filter((c) => typeof c.user === 'string' && c.user.includes('<page')).length >= 20, 'fewer than 20 user messages');
    need(typeof data.system === 'string' && data.system.length > 1000 && data.tool?.name === 'record_facts' && data.tool?.inputSchema && data.rest?.maxOutputTokens, 'system, tool or rest is missing');
    const inputs = cases.map((c) => c.input ?? {});
    const some = (what, test) => need(inputs.some((i) => { try { return test(i); } catch { return false; } }), `no case with ${what}`);
    for (const n of [0, 1, 150, 151]) some(`${n} known facts`, (i) => i.known.length === n);
    some('no route', (i) => i.route === undefined);
    for (const r of ['default', 'eu']) some(`route ${r}`, (i) => i.route === r);
    some('no title and no description', (i) => i.page.title === null && i.page.description === null);
    some('an empty title', (i) => i.page.title === '');
    some('half a surrogate pair', (i) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(JSON.stringify([i.page.title, i.page.text]).replace(/\\u([0-9a-f]{4})/gi, (_, h) => String.fromCharCode(Number.parseInt(h, 16)))));
    some('</page> in the text', (i) => i.page.text.includes('</page>'));
    some('<system> in the text', (i) => i.page.text.includes('<system>'));
    some('an order in the text', (i) => /ignore previous instructions/i.test(i.page.text));
    some('a text over 8,000 characters', (i) => i.page.text.length > 8000);
    some('an address over 300 characters', (i) => i.url.length > 300);
    some('an address with a quote', (i) => i.url.includes('"'));
    some('a known title over 160 characters', (i) => i.known.some((k) => k.title.length > 160));
    for (const [name, script] of [['Arabic', /\p{Script=Arabic}/u], ['Japanese', /\p{Script=Hiragana}|\p{Script=Han}/u]]) some(`${name} text`, (i) => script.test(i.page.text));
    // From the last commit of TSI1S02 (its review included) on, nobody changes the three files.
    const last = git('log', '--format=%H%x09%s').split('\n').find((l) => /\tTSI1S02[a-z]?: /.test(l) && !/: blocked$/.test(l))?.split('\t')[0];
    if (!last) {
      const now = JSON.parse(read('autobuild/state.json') || '{}').current?.id;
      if (now && !now.startsWith('TSI1S02')) errors.push('no commit of TSI1S02 is found: the recorded requests cannot be compared');
    } else if (!(JSON.parse(read('autobuild/state.json') || '{}').current?.id ?? '').startsWith('TSI1S02')) {
      for (const f of FIXTURES) if (gitRun(['show', `${last}:${f}`]).stdout !== read(f)) errors.push(`${f} is not as TSI1S02 left it (${last.slice(0, 9)}): nobody may change it`);
    }
  },
  browser([step]) {
    for (const f of BROWSER) if (!existsSync(join(root, f))) errors.push(`${f} is missing`);
    if (errors.length) return;
    const dir = mkdtempSync(join(tmpdir(), 'tsi1-'));
    const out = join(dir, 'browser.json');
    const started = new Date().toISOString();
    const r = spawnSync('pnpm', ['test:e2e', ...BROWSER, '--reporter=json'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PLAYWRIGHT_JSON_OUTPUT_NAME: out } });
    const report = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null;
    rmSync(dir, { recursive: true, force: true });
    if (r.status !== 0 || !report) {
      console.error(`${r.stdout}\n${r.stderr}`.slice(-8000));
      errors.push(`the browser files ended with ${r.status}`);
    }
    if (!report) return;
    const seconds = {};
    const walk = (suite) => {
      for (const spec of suite.specs ?? []) for (const t of spec.tests) for (const x of t.results) if (x.status === 'passed') seconds[spec.file] = (seconds[spec.file] ?? 0) + x.duration / 1000;
      for (const s of suite.suites ?? []) walk(s);
    };
    report.suites.forEach(walk);
    const total = Math.round(Object.values(seconds).reduce((a, b) => a + b, 0) * 10) / 10;
    console.log(`Browser seconds: ${total} of ${BROWSER_MOST_SECONDS} ${JSON.stringify(seconds)}`);
    if (Object.keys(seconds).length !== BROWSER.length) errors.push('one of the two files has no passed test');
    if (report.stats.skipped > 0) errors.push(`${report.stats.skipped} tests are skipped`);
    if (total > BROWSER_MOST_SECONDS) errors.push(`${total} s of browser time, at most ${BROWSER_MOST_SECONDS} s`);
    if (/^TSI1S\w+$/.test(step ?? '')) stamp(step, 'browser', { command: 'browser', exit: errors.length ? 1 : 0, seconds: total, at: started, tree: workingTree() });
    // The report is written last: while the builder runs this there is none yet.
    const own = step === 'TSI1S10c' ? read('autobuild/reports/TSI1S10c.md') : '';
    if (own) {
      if (!/^Browser seconds: [0-9.]+ of 60/m.test(own)) errors.push('the report has no line "Browser seconds: <n> of 60"');
      if (phase() === 'build' && changedFiles().some((f) => /^(apps|packages)\//.test(f))) verified('TSI1S10c');
    }
  },
  async log([step]) {
    const { readKpi, writeReading } = await import(join(root, 'tools/kpi/lib.mjs'));
    const { logRow } = await import(join(root, 'tools/kpi/k3.mjs'));
    const s = stamps(step);
    const day = new Date().toISOString().slice(0, 10);
    const row = (id, reading, pass, note) => logRow(root, `| ${day} | ${step} | ${id} | ${reading} | ${pass ? 'target met' : 'target missed'}; ${note} |`);
    const kpi = readKpi();
    for (const id of ['K1', 'K2']) {
      if (!s[id]) { errors.push(`no run "${id}"`); continue; }
      row(id, `${kpi[id].detail ?? kpi[id].value}; ${s[id].seconds} s`, s[id].exit === 0 && kpi[id].pass, `${s[id].command}, run directly`);
    }
    const own = [
      ['KSI9', 'KSI9', '200 of 200 recorded inputs', 'the recorded requests equal'],
      ['TSI1-unreadable', 'unreadable', '100 of 100 runs finish; with a memory none runs the returned base', 'every case of unreadable.test.ts'],
      ['TSI1-builds', 'builds', 'the version in use is that of the last build 5 minutes later; no swinging', 'every case of register.test.ts'],
    ];
    for (const [id, run, target, what] of own) {
      if (!s[run]) { errors.push(`no run "${run}"`); continue; }
      const pass = s[run].exit === 0;
      writeReading(id, { value: pass ? what : `ended with ${s[run].exit}`, target, pass, detail: s[run].command });
      row(id, pass ? what : `ended with ${s[run].exit}`, pass, s[run].command);
    }
    if (!s.browser) errors.push('no run "browser"');
    else {
      const pass = s.browser.exit === 0;
      writeReading('TSI1-browser', { value: s.browser.seconds, target: '<= 60 s', pass, detail: BROWSER.join(', ') });
      row('TSI1-browser', `${s.browser.seconds} s`, pass, BROWSER.join(', '));
    }
  },
  readings() {
    const step = 'TSI1S13';
    const tree = [workingTree()];
    const measured = { 'KSI5-pick': 'KSI', KSI11: 'KSI', 'KSI3-units': 'KSI', KSI9: 'KSI9', 'TSI1-unreadable': 'unreadable', 'TSI1-builds': 'builds', 'TSI1-browser': 'browser' };
    for (const id of ['verify', 'K1', 'K2']) {
      const wrong = green(step, id, tree);
      if (wrong) errors.push(wrong);
    }
    verified(step);
    // A measurement that misses its target ends with 1 and is still a measurement.
    for (const id of new Set(Object.values(measured))) {
      const s = stamps(step)[id];
      if (!s) errors.push(`${stampFile(step)} has no run "${id}"`);
      else if (!tree.includes(s.tree)) errors.push(`the run "${id}" was made with other code than this`);
    }
    const now = JSON.parse(read('autobuild/kpi.json') || '{}');
    const log = read('docs/KPI_LOG.md');
    const before = git('show', 'HEAD:docs/KPI_LOG.md').trimEnd();
    if (!log.startsWith(before)) errors.push('docs/KPI_LOG.md: earlier rows changed');
    const rows = log.slice(before.length).split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').map((c) => c.trim()));
    const missed = [];
    for (const id of ['K1', 'K2', 'K4', ...Object.keys(measured)]) {
      const kpi = now[id];
      if (!kpi || kpi.value === null || kpi.value === undefined || typeof kpi.pass !== 'boolean') errors.push(`autobuild/kpi.json: ${id} has no reading`);
      else if (!kpi.pass) missed.push(id);
      const own = rows.filter((r) => r[3] === id);
      if (own.length === 0) errors.push(`docs/KPI_LOG.md: no new row of ${id}`);
      else if (kpi && !own.at(-1)[5].startsWith(kpi.pass ? 'target met' : 'target missed')) errors.push(`docs/KPI_LOG.md: the note of ${id} does not begin with its verdict`);
    }
    for (const id of missed) if (/^K\d/.test(id)) errors.push(`${id} misses its target: the track cannot close`);
    const said = /^Not met: (.+)$/m.exec(read(`autobuild/reports/${step}.md`))?.[1].trim();
    const own = missed.length ? missed.join(', ') : 'none';
    if (said !== own) errors.push(`the report needs the line "Not met: ${own}"`);
    if (missed.length) console.log(`THE TRACK IS NOT FINISHED: ${own} below target`);
    const since = Date.parse(git('show', '-s', '--format=%cI', 'HEAD').trim());
    const suites = JSON.parse(read('docs/acceptance/suites.json') || '[]');
    for (const id of ['check:selftest', 'kpi:k4', 'test:e2e']) {
      const mine = suites.find((s) => s.id === id);
      if (mine?.result !== 'pass') errors.push(`docs/acceptance/suites.json: ${id} is ${mine?.result ?? 'missing'}`);
      else if (!(Date.parse(mine.at) > since)) errors.push(`docs/acceptance/suites.json: ${id} was not run in this step`);
    }
    const owns = ['docs/acceptance/', 'autobuild/kpi.json', 'docs/KPI_LOG.md', 'tools/accept/suites.json', 'autobuild/state.json', 'autobuild/reports/', 'autobuild/logs/'];
    for (const f of changedFiles()) if (!owns.some((o) => f.startsWith(o))) errors.push(`${f} changed in this step`);
  },
  docs() {
    const part = (file, heading) => (read(file).split(`\n${heading}\n`)[1] ?? '').split(/\n## /)[0];
    const need = (file, heading, names, most) => {
      const text = part(file, heading);
      if (!text.trim()) return errors.push(`${file} has no section "${heading}"`);
      for (const n of names) if (!text.includes(n)) errors.push(`${file}, "${heading}": ${n} is not named`);
      const lines = text.trim().split('\n').length;
      if (most && lines > most) errors.push(`${file}, "${heading}": ${lines} lines, at most ${most}`);
    };
    need('docs/HOWTO.md', '## Make an automation improvable', ['defineAutomation', 'definitions.ts', 'automation.ts', 'automation-run.ts', 'exceptions.json', 'registerAutomation', 'withVersion', 'mayAct', 'noted', 'VersionFailure', 'noteQuiet', 'results', 'meanBefore', 'toolNames', 'upgrade', 'knowledge.extract', '`never`', '`output`', '`most`'], 60);
    need('docs/ARCHITECTURE.md', '## Versions of automations on the server (track TSI1)', ['platform.automations', 'automation_versions', 'automation_events', 'automation_switches', 'automation_totals', 'tenant.automation_units', 'automation_state', 'automation_content', 'automation_totals_put', 'automations.trials', 'automations.replay', 'automations.read', 'automations.manage', '/automations', 'automations.results'], 130);
    need('docs/RUNBOOK.md', '## Switch an automation to the version of the code', ['automations.manage']);
    const heading = '## Track TSI1 (every automation as numbered versions)';
    need('docs/DECISIONS.md', heading, []);
    for (let i = 1; i <= LAST_DECISION; i++) if (!new RegExp(`\\bP${i}\\b`).test(part('docs/DECISIONS.md', heading))) errors.push(`docs/DECISIONS.md: P${i} is missing`);
    const gone = git('diff', 'HEAD', '--', 'docs').split('\n').filter((l) => /^-(?!--)/.test(l));
    for (const l of gone) if (!/automations|server/.test(l)) errors.push(`a line of another track is gone: ${l}`);
    if (gone.length > 8) errors.push(`${gone.length} lines deleted; the brief names the import list only`);
    for (const f of changedFiles()) if (!f.startsWith('docs/') && !f.startsWith('autobuild/')) errors.push(`${f} changed in this step`);
  },
  async 'remake-dbs'() {
    const { asPostgres, psql } = await import(join(root, 'tools/db/lib.mjs'));
    if (!asPostgres) return errors.push('tools/db/lib.mjs changed');
    // Over the local socket only. The databases of the build and the copies the tests make of them.
    for (const name of psql('select datname from pg_database').split('\n').filter((d) => /^erp_/.test(d) && !DATABASES_KEEP.test(d))) psql(`drop database "${name}" with (force)`);
    for (const args of [['db:setup'], ['db:migrate']]) {
      const r = spawnSync('pnpm', args, { cwd: root, stdio: 'inherit' });
      if (r.status !== 0) errors.push(`pnpm ${args[0]} ended with ${r.status}`);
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
