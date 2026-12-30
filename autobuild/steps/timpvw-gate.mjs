// Gate checks of track TIMPVW. Read by builders, edited by nobody during the run. Made after
// timpc-checks.mjs of track TIMPC.
// node autobuild/steps/timpvw-gate.mjs <command>:
//   green <group> [<id>]         the whole run of that group ended in `exit 0` on exactly the product code that stood before
//                                the first commit of step <id> (without <id>: on that of the last commit)
//   whole <group>                `pnpm verify` on the last commit, into /tmp/timpvw-<group>-verify.log (the track session, detached)
//   paths <regex>...             no changed file outside the step's paths
//   lines <n> <file>...          at most n lines added and n removed in each file since the step began, its review included
//   tests [--slow] [--wait <s>] <files or folders> <min> <text>...
//                                the test files (comma between) pass, none skipped, and passed tests are named with each
//                                text, at the start of a title or after a space; 'text>=n' for n of them
//   locked [--wait <s>] <cmd>... another command that tests (kpi:k1, test:e2e), alone on the machine like `tests`
//   static                       typecheck, lint and check side by side; fails when one fails, with its output
//   figures <name>... [--log <id>] the figures the tests wrote meet their targets; with --log each KPI has its row of that step
//   owed                         autobuild/FABLE_OWED.md has the row of the review of S07
//   reviewed                     product code of this track changed after S07 has its row there, up to what stands now
//   report <id> <text>...        the step report holds each text
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..', '..');
/** The groups of steps that share one whole run (autobuild/PLAN_REVIEW.md). */
const GROUPS = ['A', 'B', 'C', 'D', 'E', 'F', 'M', 'G'];
/** What the whole run proves: everything but the documents and the build's own records. */
const PRODUCT = ['.', ':(exclude)docs', ':(exclude)autobuild'];
/** The product code of this track alone, which nobody changes after S07 without an independent review. */
const OWN = [
  'packages/server/src/intake/connected',
  'packages/server/src/intake/template-profiles.ts',
  'packages/server/src/intake/propose.ts',
  'packages/server/src/procedures/intake/sources.ts',
  'packages/server/src/procedures/intake/collect.ts',
  'packages/server/src/jobs/intake-collect.ts',
  'packages/server/src/jobs/intake-propose.ts',
  'packages/api-contract/src/contract/intake/sources.ts',
  'templates/crm/intake/connected',
  'templates/crm/intake/connected.ts',
  'apps/client/src/views/settings/data-imports/source',
  'apps/client/src/views/settings/connections.tsx',
  'apps/client/src/views/settings/oauth-accounts.tsx',
];
/** One lock for the machine: all worktrees share one PostgreSQL and four processors. */
const LOCK = '/tmp/timpvw-tests.lock';
const FIGURES = join(root, '.tmp', 'intake-connected');
const [cmd, ...args] = process.argv.slice(2);
const bad = [];
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const lines = (text) => text.split('\0').filter(Boolean);
const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : (bad.push(`missing ${p}`), ''));
/** Takes `--name value` (or a bare `--name`) out of the arguments. */
const option = (name, bare = false) => {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  return bare ? args.splice(at, 1)[0] : args.splice(at, 2)[1];
};
/** Every file the working tree adds, changes, moves or deletes against HEAD. */
const changed = () => [
  ...lines(git('diff', '--name-only', '--no-renames', '-z', 'HEAD')),
  ...lines(git('ls-files', '--others', '--exclude-standard', '-z')),
];
const isProduct = (file) => !/^(docs|autobuild)\//.test(file);
/** Product files that differ between two commits. */
const between = (a, b, paths = PRODUCT) => lines(git('diff', '--name-only', '--no-renames', '-z', a, b, '--', ...paths));
/** The commits of a step since it was last given up, oldest first; `ab.mjs` begins their subject with the step's id. */
const commitsOf = (id) => {
  const all = git('log', '--reverse', '--format=%H%x09%s', 'HEAD').split('\n').map((l) => l.split('\t')).filter(([, s]) => s?.startsWith(`${id}: `));
  return all.slice(all.findLastIndex(([, s]) => s === `${id}: blocked`) + 1).map(([sha]) => sha);
};
const current = () => {
  const file = join(root, 'autobuild/state.json');
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).current : null;
};
/** The commit a step began on: what stood before its own first commit. */
const beforeStep = (id) => {
  const [first] = id ? commitsOf(id) : [];
  return git('rev-parse', first ? `${first}^` : 'HEAD').trim();
};
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const logOf = (group) => `/tmp/timpvw-${group}-verify.log`;
const groupOf = (name) => {
  if (GROUPS.includes(name)) return name;
  console.error(`timpvw-gate ${cmd} failed: name one of the groups ${GROUPS.join(', ')}`);
  process.exit(1);
};
/** The part of a red log that says what failed, for the next builder. */
const failing = (text) => {
  const all = text.split('\n');
  const named = all.filter((l) => /^\s*(FAIL|×|✗)\s|AssertionError|error TS\d+|check failed|FAILED|Test timed out/.test(l));
  return [...new Set(named)].slice(0, 40).concat('--- the end of the log', all.slice(-40)).join('\n');
};
/** Runs a command that tests, when no other one is at work on this machine. */
const alone = (wait, command, options) => {
  const r = spawnSync('flock', ['-w', String(wait), '-E', '75', LOCK, ...command], { cwd: root, ...options });
  if (r.error) bad.push(`flock: ${r.error.message}`);
  else if (r.status === 75) bad.push(`another test run has held ${LOCK} for ${wait} s: nothing was run, start this again later`);
  return r;
};

if (cmd === 'paths') {
  // Of autobuild/ only what an agent or the gate itself writes; the plan, briefs and this file never.
  const allowed = [/^autobuild\/(reports|failed)\//, /^autobuild\/(state|kpi)\.json$/, /^docs\/DECISIONS\.md$/, ...args.map((a) => new RegExp(a))];
  for (const file of changed()) {
    if (!allowed.some((r) => r.test(file))) bad.push(`changed outside the step's paths: ${file}`);
  }
} else if (cmd === 'lines') {
  const [max, ...files] = args;
  for (const f of files) if (!existsSync(join(root, f))) bad.push(`missing ${f}`);
  for (const row of git('diff', '--numstat', '--no-renames', beforeStep(current()?.id), '--', ...files).split('\n').filter(Boolean)) {
    const [added, removed, file] = row.split('\t');
    if (Number(added) > Number(max) || Number(removed) > Number(max)) {
      bad.push(`${file} gets a few lines only: ${added} added, ${removed} removed since the step began, at most ${max} each`);
    }
  }
} else if (cmd === 'tests') {
  const slow = option('--slow', true) !== undefined;
  const wait = option('--wait') ?? 480;
  const [files, min, ...want] = args;
  const list = files.split(',');
  for (const f of list) if (!existsSync(join(root, f))) bad.push(`missing ${f}`);
  const folder = (f) => statSync(join(root, f)).isDirectory();
  // Without --slow vitest leaves a slow file out without a word.
  if (!slow) for (const f of list) if (/\.slow\.test\.tsx?$/.test(f)) bad.push(`${f} runs with --slow only`);
  let passed = [];
  if (bad.length === 0) {
    const out = join(root, '.tmp', `timpvw-${process.pid}.json`);
    mkdirSync(join(root, '.tmp'), { recursive: true });
    const env = { ...process.env };
    delete env.ERP_SLOW_TESTS;
    if (slow) env.ERP_SLOW_TESTS = '1';
    const r = alone(wait, ['pnpm', 'exec', 'vitest', 'run', ...list, '--reporter=json', `--outputFile=${out}`], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      env,
    });
    if (bad.length === 0 && !existsSync(out)) bad.push(`vitest wrote no report: ${(r.stderr || r.stdout || '').slice(-1500)}`);
    if (existsSync(out)) {
      const { testResults } = JSON.parse(readFileSync(out, 'utf8'));
      rmSync(out, { force: true });
      const all = testResults.flatMap((f) => f.assertionResults);
      for (const t of all) if (t.status !== 'passed') bad.push(`${t.status}: ${t.fullName}`);
      for (const f of testResults) if (f.status !== 'passed') bad.push(`failed file: ${f.name}`);
      for (const f of list) {
        const ran = testResults.some((t) => (folder(f) ? t.name.includes(`/${f.replace(/\/$/, '')}/`) : t.name.endsWith(f)));
        if (!ran) bad.push(`vitest did not run ${f}`);
      }
      if (r.status !== 0 && bad.length === 0) bad.push(`vitest ended with ${r.status}`);
      passed = all.filter((t) => t.status === 'passed').map((t) => t.fullName);
    }
  }
  if (bad.length === 0 || passed.length > 0) {
    if (passed.length < Number(min)) bad.push(`${passed.length} tests passed, at least ${min} expected`);
    for (const w of want) {
      const [, text, n] = /^(.*?)(?:>=(\d+))?$/s.exec(w);
      const found = passed.filter((name) => new RegExp(`(^|\\s)${escaped(text)}`).test(name)).length;
      if (found < Number(n ?? 1)) bad.push(`${found} passed tests named "${text}", at least ${n ?? 1} expected`);
    }
  }
  if (bad.length === 0) console.log(`${passed.length} tests passed`);
} else if (cmd === 'locked') {
  const wait = option('--wait') ?? 480;
  const r = alone(wait, args, { stdio: 'inherit' });
  if (bad.length === 0 && r.status !== 0) bad.push(`${args.join(' ')} ended with ${r.status}`);
} else if (cmd === 'static') {
  // Once, before the three: `check` makes a scratch database on the same server.
  const db = spawnSync('node', ['tools/db/ensure.mjs'], { cwd: root, encoding: 'utf8' });
  if (db.status !== 0) bad.push(`ensure.mjs: ${db.stderr || db.stdout}`);
  const one = (name) =>
    new Promise((done) => {
      const began = Date.now();
      const child = spawn('pnpm', [name], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', (text) => (out += text));
      child.on('error', (error) => done({ name, status: String(error), out, ms: Date.now() - began }));
      child.on('close', (status) => done({ name, status, out, ms: Date.now() - began }));
    });
  if (bad.length === 0) {
    for (const { name, status, out, ms } of await Promise.all(['typecheck', 'lint', 'check'].map(one))) {
      if (status === 0) console.log(`pnpm ${name}: exit 0 in ${Math.round(ms / 1000)} s`);
      else bad.push(`pnpm ${name}: exit ${status}\n${out.split('\n').slice(-120).join('\n')}`);
    }
  }
} else if (cmd === 'figures') {
  // Written by the tests themselves into .tmp/intake-connected/<name>.json; `figures clear` empties the folder.
  const step = option('--log');
  const full = (x, what) => {
    if (!(x?.expected > 0) || x.kept !== x.expected || x.repeated !== 0) bad.push(`${what}: ${JSON.stringify(x)}, every row once expected`);
  };
  const fields = (x, what) => {
    if (!(x?.standard >= x?.withPlace && x.withPlace > 0 && x.mapped >= 0.95 * x.withPlace)) bad.push(`${what}: ${JSON.stringify(x)}, at least 95 % of the fields with a place expected`);
  };
  const each = (x, keys, what, test) => {
    for (const key of keys) test(x.sources?.[key], `${what} ${key}`);
  };
  const ALL = ['pipedrive', 'jobber', 'google_contacts', 'microsoft_contacts', 'google_sheets', 'airtable', 'monday', 'notion'];
  const targets = {
    'KIMP20-stops': (x) => {
      full(x, 'KIMP20-stops');
      const kinds = ['before the call', 'after the page', 'in the commit', 'after the commit', 'between two objects'];
      if (x.stops !== 100 || kinds.some((k) => !(x.byPlace?.[k] >= 15))) bad.push(`KIMP20-stops: ${JSON.stringify(x)}, 100 stops, 15 at least at each of ${kinds.join(', ')}`);
    },
    'KIMP20-sources': (x) =>
      each(x, ALL, 'KIMP20-sources', (one, what) => {
        full(one, what);
        if (!(one?.stops >= 10)) bad.push(`${what}: ${one?.stops} stops, ten expected`);
      }),
    'KIMP22-sources': (x) =>
      each(x, ALL, 'KIMP22-sources', (one, what) => {
        if (!(one?.searched > 0) || one.found !== 0) bad.push(`${what}: ${JSON.stringify(one)}, 0 found in something searched expected`);
      }),
    'KIMP1-profiles': (x) => each(x, ALL.slice(0, 4), 'KIMP1-profiles', fields),
    'KIMP1-path': (x) => {
      if (!(x.rows > 0) || x.ended !== x.rows || x.withoutReason !== 0) bad.push(`KIMP1-path: ${JSON.stringify(x)}, every row ended, a reason for each skip`);
      fields(x.fields, 'KIMP1-path fields');
    },
  };
  if (args[0] === 'clear') rmSync(FIGURES, { recursive: true, force: true });
  else if (args.length === 0) bad.push('name the figures');
  else {
    for (const name of args) {
      if (!Object.hasOwn(targets, name)) {
        if (!/^K\d$/.test(name)) bad.push(`no figures are called ${name}`);
        continue;
      }
      const text = read(join(FIGURES, `${name}.json`));
      if (!text) continue;
      console.log(`${name}: ${text.trim().replace(/\s+/g, ' ').slice(0, 1200)}`);
      targets[name](JSON.parse(text));
    }
    if (step) {
      const log = read(join(root, 'docs/KPI_LOG.md'));
      for (const kpi of new Set(args.map((a) => a.split('-')[0]))) {
        if (!new RegExp(`^\\|[^|]*\\| ${step} \\| ${kpi} \\|`, 'm').test(log)) bad.push(`docs/KPI_LOG.md has no row of ${step} for ${kpi}`);
      }
    }
  }
} else if (cmd === 'owed') {
  if (!/^\|\s*TIMPVW\s*\|\s*TIMPVWS07\b/m.test(read(join(root, 'autobuild/FABLE_OWED.md')))) {
    bad.push('autobuild/FABLE_OWED.md has no row `| TIMPVW | TIMPVWS07 | ...`');
  }
} else if (cmd === 'reviewed') {
  const s07 = commitsOf('TIMPVWS07').at(-1);
  if (!s07) bad.push('no commit of TIMPVWS07 in this history');
  else {
    const rows = [...read(join(root, 'autobuild/FABLE_OWED.md')).matchAll(/^\| TIMPVW \|(.*)$/gm)].map((m) => m[1]);
    // The end of each reviewed range that begins at S07's last commit.
    const ends = rows.flatMap((r) => [...r.matchAll(/\b([0-9a-f]{7,40})\.\.([0-9a-f]{7,40})\b/g)]).filter((m) => s07.startsWith(m[1])).map((m) => m[2]);
    const covered = (end) => spawnSync('git', ['merge-base', '--is-ancestor', end, 'HEAD'], { cwd: root }).status === 0 && between(end, 'HEAD', OWN).length === 0;
    const open = changed().filter((f) => OWN.some((o) => f === o || f.startsWith(`${o}/`)));
    const now = [...new Set([...between(s07, 'HEAD', OWN), ...open])];
    if (now.length > 0 && (open.length > 0 || !ends.some(covered))) {
      bad.push(`changed after TIMPVWS07 (${s07.slice(0, 9)}) and not in a row "| TIMPVW | <step> | ... ${s07.slice(0, 9)}..<commit> |" of autobuild/FABLE_OWED.md that reaches what stands now: ${now.join(', ')}`);
    }
  }
} else if (cmd === 'report') {
  const [id, ...want] = args;
  const text = read(join(root, 'autobuild/reports', `${id}.md`));
  for (const w of want) if (!text.includes(w)) bad.push(`the report of ${id} lacks "${w}"`);
} else if (cmd === 'whole') {
  const group = groupOf(args[0]);
  // It proves a commit, so nothing of the product may stand beside the commit, now or at the end.
  const beside = changed().filter(isProduct);
  if (beside.length > 0) bad.push(`not committed: ${beside.join(', ')}`);
  else {
    const began = Date.now();
    const head = git('rev-parse', 'HEAD').trim();
    const fd = openSync(logOf(group), 'w');
    const say = (text) => writeSync(fd, `${text}\n`);
    say(`start ${new Date(began).toISOString()}\ncommit ${head}`);
    let exit = alone(option('--wait') ?? 3600, ['pnpm', 'verify'], { stdio: ['ignore', fd, fd] }).status ?? 1;
    const moved = [...between(head, 'HEAD'), ...changed().filter(isProduct)];
    if (moved.length > 0) {
      say(`changed while the run was at work: ${moved.join(', ')}`);
      exit ||= 1;
    }
    say(`\nseconds ${Math.round((Date.now() - began) / 1000)}\nexit ${exit}`);
    closeSync(fd);
    if (exit !== 0) bad.push(`the whole run ended with ${exit}: ${logOf(group)}`);
  }
} else if (cmd === 'green') {
  const group = groupOf(args[0]);
  const file = logOf(group);
  const log = read(file);
  const last = log.trimEnd().split('\n').at(-1);
  const ran = /^commit ([0-9a-f]{40})$/m.exec(log)?.[1];
  if (bad.length > 0) bad.push(`the whole run of group ${group} was never started: timpvw-gate.mjs whole ${group}`);
  else if (log.trim() === '') bad.push(`${file} is empty: the run ended before it began`);
  else if (!/^exit \d+$/.test(last)) bad.push(`${file} has no last line "exit <n>": the run has not ended, or was killed`);
  else if (last !== 'exit 0') bad.push(`the whole run of group ${group} ended with "${last}":\n${failing(log)}`);
  else if (!ran) bad.push(`${file} names no commit: start the run with "timpvw-gate.mjs whole ${group}"`);
  else {
    const at = beforeStep(args[1]);
    const other = spawnSync('git', ['cat-file', '-e', `${ran}^{commit}`], { cwd: root }).status === 0 ? between(ran, at) : ['its commit is not in this repository'];
    if (other.length > 0) bad.push(`the whole run of group ${group} was of ${ran.slice(0, 9)}, not of the code of ${at.slice(0, 9)}: ${other.slice(0, 10).join(', ')}`);
    else console.log(`group ${group}: exit 0 on the code of ${at.slice(0, 9)}`);
  }
} else {
  bad.push(`unknown command "${cmd ?? ''}"`);
}

if (bad.length) {
  console.error(`timpvw-gate ${cmd} failed:\n${bad.slice(0, 40).map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`timpvw-gate ${cmd} ok`);
