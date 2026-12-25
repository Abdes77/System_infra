// Checks of track TSI0's gates. Run from anywhere: `node autobuild/steps/tsi0-checks.mjs <command>`.
//   tests <name...>        each packages/automations/test/<name>.test.ts exists; one vitest run of them passes
//   exists <path...>       files of packages/automations a later step protects (a missing one would void its protection)
//   runners-red            TSI0S02: the nine runners exist, are collected, and fail with `not built`
//   src-changes            TSI0S07: every changed file of packages/automations/src is named under "Changed in src:"
//   readings               TSI0S08: the recorded readings are honest and nothing else changed
//   docs                   TSI0S09: the section, the import line and every decision are there; no line deleted
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const T = 'packages/automations/test/';
const RUNNERS = ['define', 'content', 'limits', 'choose', 'harm', 'tenants', 'split', 'return', 'stages'];
const EXPORTS =
  'defineAutomation checkContent differences mayAct drawOpen choose harm harmOfTenants tenantsOnNew splitByChance splitLeast shouldReturn burstLeast nextStep stageMost STAGES tenantOrder'.split(' ');
const LAST_DECISION = 33;
// What the target text of KSI2 must name (autobuild/SPEC.md, "KPIs").
const KSI2_WORDS = ['5 %', '3.5 %', '15 %', '2, 5, 10, 20, 50, 80, 95 %', '95 %', '20 times', '+2 and -2 points', 'pairs', 'working hours', 'four times the mean', 'weekends', '0.1 to 50', '1, 2, 5, 20 and 200 tenants', '3, 5 and 10 times', 'third week', '60 failing units', '2 %', '15 minutes', '60 s'];

const errors = [];
const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
const git = (...args) => run('git', args).stdout;
const plain = (s) => s.replace(/\u001b\[[0-9;]*m/g, '');

const commands = {
  tests(names) {
    if (names.length === 0) errors.push('no test named');
    const files = names.map((n) => `${T}${n}.test.ts`);
    for (const f of files) if (!existsSync(join(root, f))) errors.push(`${f} is missing`);
    if (errors.length) return;
    const r = spawnSync('pnpm', ['exec', 'vitest', 'run', ...files], { cwd: root, stdio: 'inherit' });
    if (r.status !== 0) errors.push(`vitest ended with ${r.status}`);
  },
  exists(files) {
    for (const f of files) if (!existsSync(join(root, 'packages/automations', f))) errors.push(`packages/automations/${f} is missing`);
  },
  'runners-red'() {
    const list = run('pnpm', ['exec', 'vitest', 'list', `${T}cases`]);
    if (list.status !== 0) errors.push(`vitest list ended with ${list.status}: ${plain(list.stderr).slice(-500)}`);
    for (const n of ['shape', ...RUNNERS.map((r) => `${r}.run`)]) {
      if (!plain(list.stdout).includes(`${T}cases/${n}.test.ts`)) errors.push(`vitest list does not show cases/${n}.test.ts`);
    }
    for (const n of RUNNERS) {
      const f = `${T}cases/${n}.run.test.ts`;
      const r = run('pnpm', ['exec', 'vitest', 'run', f]);
      if (r.status === 0) errors.push(`${f} passes, although nothing is built`);
      else if (!plain(r.stdout + r.stderr).includes('not built')) errors.push(`${f} fails for another reason than "not built"`);
    }
  },
  'src-changes'() {
    const changed = git('status', '--porcelain', '-uall', '--', 'packages/automations/src').split('\n').filter(Boolean).map((l) => l.slice(3).split('/').at(-1));
    // The heading's own lines: up to the next heading or `Word:` line.
    const texts = ['TSI0S07.md', 'TSI0S07.review.md'].map((f) => read(`autobuild/reports/${f}`));
    const named = texts.map((t) => t.split(/^[#*\s-]*Changed in src:/m)[1]?.split(/^#|^[A-Z][\w ]+:/m)[0] ?? '').join('\n');
    if (!/Changed in src:/.test(texts[0])) errors.push('the report has no line "Changed in src:" (write `none` when nothing changed)');
    for (const f of changed) if (!named.includes(f)) errors.push(`${f} changed and is not named under "Changed in src:"`);
  },
  readings() {
    const head = (f) => git('show', `HEAD:${f}`);
    const now = JSON.parse(read('autobuild/kpi.json'));
    const before = JSON.parse(head('autobuild/kpi.json'));
    for (const id of new Set([...Object.keys(now), ...Object.keys(before)])) {
      if (id === 'KSI1' || id === 'KSI2') continue;
      if (JSON.stringify(now[id]) !== JSON.stringify(before[id])) errors.push(`kpi.json: ${id} differs from HEAD`);
    }
    const { KSI1, KSI2 } = now;
    if (KSI1?.pass !== true || !KSI1.detail?.includes('8 of 8')) errors.push('KSI1 is not passed with "8 of 8" planted faults');
    if (KSI2 === undefined || KSI2.value === null || KSI2.value === undefined || typeof KSI2.pass !== 'boolean') errors.push('KSI2 has no reading');
    const target = String(KSI2?.target).replaceAll('−', '-');
    for (const w of KSI2_WORDS) if (!target.includes(w)) errors.push(`the target of KSI2 does not name "${w}"`);
    const misses = JSON.parse(read('tools/kpi/automations-kernel/misses.json') || '[]');
    if (KSI2 && KSI2.pass !== (misses.length === 0)) errors.push(`KSI2 pass is ${KSI2.pass} with ${misses.length} recorded misses`);
    if (misses.length > 0 && !KSI2?.detail?.includes(`${misses.length} cells missed`)) errors.push(`the detail of KSI2 does not say "${misses.length} cells missed"`);
    const log = read('docs/KPI_LOG.md');
    if (!log.startsWith(head('docs/KPI_LOG.md').trimEnd())) errors.push('docs/KPI_LOG.md: earlier rows changed');
    const rows = log.split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').map((c) => c.trim()));
    for (const [id, kpi] of [['KSI1', KSI1], ['KSI2', KSI2]]) {
      const own = rows.filter((r) => r[3] === id);
      if (own.length !== 1 || own[0][2] !== 'TSI0S08') errors.push(`docs/KPI_LOG.md: ${id} needs exactly one row, of step TSI0S08`);
      else if (!own[0][5].startsWith(kpi?.pass ? 'target met' : 'target missed')) errors.push(`docs/KPI_LOG.md: the note of ${id} does not begin with the verdict`);
    }
    const files = git('status', '--porcelain', '-uall').split('\n').filter(Boolean).map((l) => l.slice(3));
    const allowed = (f) => f === 'autobuild/kpi.json' || f === 'docs/KPI_LOG.md' || f === 'autobuild/state.json' || f.startsWith('autobuild/reports/') || f.startsWith('autobuild/logs/');
    for (const f of files) if (!allowed(f)) errors.push(`${f} changed in this step`);
  },
  docs() {
    const arch = read('docs/ARCHITECTURE.md');
    const section = arch.split('## Automations with versions (track TSI0)')[1] ?? '';
    if (!section) errors.push('docs/ARCHITECTURE.md has no section "## Automations with versions (track TSI0)"');
    for (const n of EXPORTS) if (!section.includes(`\`${n}`)) errors.push(`the section does not name ${n}`);
    if (!/^automations +-> \(none\)/m.test(arch)) errors.push('the import list has no line "automations   -> (none)"');
    const block = read('docs/DECISIONS.md').split('## Track TSI0 (the guards as arithmetic)')[1] ?? '';
    for (let i = 1; i <= LAST_DECISION; i++) if (!new RegExp(`\\bP${i}\\b`).test(block)) errors.push(`docs/DECISIONS.md: P${i} is missing`);
    for (const l of git('diff', '--numstat', 'HEAD', '--', 'docs').split('\n').filter(Boolean)) if (l.split('\t')[1] !== '0') errors.push(`lines deleted: ${l}`);
  },
};
const [name, ...rest] = process.argv.slice(2);
if (!commands[name]) {
  console.error(`usage: tsi0-checks.mjs ${Object.keys(commands).join('|')}`);
  process.exit(2);
}
commands[name](rest);
if (errors.length) {
  console.error(`tsi0 ${name} failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`tsi0 ${name} ok`);
