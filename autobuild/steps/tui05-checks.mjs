// Checks of the plan of track TUI05, used by the gates in autobuild/plan.json and by the builders.
// No builder edits it. Everything is `node autobuild/steps/tui05-checks.mjs <command> …`:
//   verify <step id>          runs the full `pnpm verify` in one of two machine-wide places. Writes .tmp/<step>-tree.json (the
//                             content of every changed file at the start), .tmp/<step>-verify.log (last line "exit <c> in <n> s")
//                             and .tmp/<step>-vitest.json. Start it detached, see the briefs.
//   verified <step id>        that run is proof: nothing changed since it started, and it ended with exit 0 or is red on known
//                             reds only (KNOWN below), each of which passes when its file runs alone.
//   heavy [--alone] <cmd…>    runs a heavy command in one of the two places (--alone: takes both).
//   keys [--present]          every key of tui05-keys.json is in en.json with its text (--present: at all) and in ar-XB.json.
//   lines <step id> <start>…  the report has a line that starts with each text.
//   titles <file> <n|n-m>…    the test file exists and each requirement QU05.<n> stands in the title of a test or a describe.
//   won <seconds>             the report of S00 has "Won: <n> s" with at least that many.
//   budget <step id> <max>    its line "Browser time: <n> s" is at most max, and all reports together at most 100.
//   seconds <suite> <max>     docs/acceptance/suites.json: the suite passed and took at most that long.
//   shell                     autobuild/kpi.json, K6: target met, shell at most 4 kB and navigation at most 30 ms over the baseline.
//   pictures [<step id>]      the pictures of that step (none: of all steps) exist, are as wide as they must be, small, and all different.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...args] = process.argv.slice(2);
const abs = (rel) => join(root, rel);
const read = (rel) => readFileSync(abs(rel), 'utf8');
const stop = (m) => {
  console.error(`tui05-checks ${cmd ?? ''}: ${m}`);
  process.exit(1);
};

/** K6 on main 507155d4f, before this track. */
const BASE = { shellKb: 321.27, navP95Ms: 69.5 };
/** Browser seconds of the whole track (KU5a). */
const BUDGET = 100;
/** Fewer tests than this is no full run (main has more than 62,000). */
const MIN_TESTS = 60_000;

/**
 * Tests known to go red under load and not by a change of this track (order of the chain session): file and full title.
 * `rights`: never excused in the steps of RIGHTS. `message`: excused only when the failure says so.
 */
const KNOWN = [
  { file: 'packages/server/test/inbox/send/window.test.ts', title: /^the messaging window \(KINB5\) through the job: the cases above are every kind, age, author and message, and only a member on Messenger/ },
  { file: 'packages/server/test/inbox/ai/kpi.test.ts', title: /^KINB9 \(\d+ conversations\) KINB9: stored to queued AI reply, debounce included: p95 at most 8 s/ },
  { file: 'packages/server/test/csv/csv-reporting.test.ts', title: /^TS9AS03: the CSV export reads the reporting copy / },
  { file: 'packages/ads-wire-tiktok/test/conformance.test.ts', title: /^the wire createAdGroup reads \d+ damaged answers without a throw \(seed \d+\)$/ },
  { file: 'packages/ads-wire-tiktok/test/harden/files.test.ts', title: /^a zip (with thousands of names is refused at once|that says it holds four thousand million files does not run on|of zeros a thousand times as long stops at the limit)$/ },
  { file: 'packages/ads-wire-tiktok/test/harden/files.test.ts', title: /^a file of 8 MB (of leads is read in|with .+ takes) less than a second$/ },
  { file: 'packages/runtime/test/feed.test.ts', title: /^the poller: timing / },
  { file: 'packages/permissions/test/matrix/scopes.test.ts', title: /^scope matrix on .+ storage (reading|writing) .+ \(part 12, 5\.3\)$/, rights: true, message: /timed? ?out/i },
  { file: 'packages/db/test/contract/sql-isolation.test.ts', title: /^plain SQL on schema tenant with .+, only rows of that tenant are reached /, rights: true, message: /timed? ?out/i },
];
const RIGHTS = ['TUI05S03', 'TUI05S06', 'TUI05S12', 'TUI05S12b', 'TUI05S23', 'TUI05S24', 'TUI05S27', 'TUI05S28'];

/** `<name>-desktop.png` (1280 wide) and `<name>-phone.png` (390 wide), light, by the step that takes them. */
const PICTURES = {
  TUI05S11: ['list-computed', 'list-being-calculated', 'board-computed', 'field-form', 'field-form-store-dialog', 'formula-suggestions', 'formula-error', 'rules-editor', 'field-being-calculated', 'condition-formula-tab'],
  TUI05S19: ['block-setting-view', 'block-view-unavailable', 'views-empty', 'view-editor', 'view-json-error', 'view-preview'],
  TUI05S25: ['assist-drawer', 'assist-error', 'proposal', 'proposal-blocked', 'proposal-stale'],
  TUI05S26: ['template-proposal', 'template-views'],
  TUI05S31: ['form-computed', 'form-rule', 'form-show-when', 'detail-computed'],
};
/** `<name>-rtl.png`: 1280 wide, in the test language `ar-XB`. */
const RTL = {
  TUI05S11: ['formula-suggestions', 'field-form', 'rules-editor', 'condition-formula-tab'],
  TUI05S19: ['view-editor'],
  TUI05S25: ['proposal'],
  TUI05S31: ['form-computed'],
};
const MAX_BYTES = 250_000;

const stepId = (id) => (/^TUI05S\d\d[a-z]?$/.test(id ?? '') ? id : stop('a step id is needed'));
const reportOf = (id) => {
  const file = `autobuild/reports/${stepId(id)}.md`;
  if (!existsSync(abs(file))) stop(`${file} is missing`);
  return { file, lines: read(file).split('\n') };
};
const bare = (line) => line.replace(/^[-*#\s]+/, '').replaceAll('**', '');

// ---------- what a step has changed

const git = (...a) => {
  const r = spawnSync('git', ['-C', root, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status !== 0) stop(`git ${a.join(' ')}: ${r.stderr}`);
  return r.stdout.split('\0').filter(Boolean);
};
/** The commit the step stands on: what ab.mjs noted for it, else HEAD (a step built ahead in a worktree). */
const baseOf = (id) => {
  const state = 'autobuild/state.json';
  const now = existsSync(abs(state)) ? JSON.parse(read(state)).current : null;
  return now?.id === id && now.base ? now.base : 'HEAD';
};
/** Path to content hash of every file under packages/, apps/, tools/ and e2e/ that differs from the step's base. */
const treeOf = (id) => {
  const names = [
    ...git('diff', '--name-only', '--no-renames', '-z', baseOf(id), '--'),
    ...git('ls-files', '--others', '--exclude-standard', '-z'),
  ].filter((f) => /^(packages|apps|tools|e2e)\//.test(f));
  return Object.fromEntries(
    [...new Set(names)].sort().map((f) => [
      f,
      existsSync(abs(f)) ? createHash('sha256').update(readFileSync(abs(f))).digest('hex') : 'gone',
    ]),
  );
};
/** The packages whose product code the step changed. A generated catalogue and tests are no product code. */
const touched = (tree) =>
  new Set(
    Object.keys(tree)
      .filter((f) => !/\/test\//.test(f) && f !== 'packages/server/src/ai/block-catalogue.json')
      .map((f) => f.split('/').slice(0, 2).join('/')),
  );

// ---------- heavy commands: two places on the machine

const SLOTS = ['/tmp/tui05-heavy-1.lock', '/tmp/tui05-heavy-2.lock'];
/** `flock -o` closes the lock file before the command starts, so a server it leaves behind holds no place. */
const heavy = (command, { alone = false, stdio = 'inherit' } = {}) => {
  const script = alone
    ? `exec flock -o ${SLOTS[0]} flock -o ${SLOTS[1]} "$@"`
    : `flock -n -o -E 75 ${SLOTS[0]} "$@"; c=$?; [ $c -ne 75 ] && exit $c; exec flock -o ${SLOTS[1]} "$@"`;
  const r = spawnSync('bash', ['-c', script, 'heavy', ...command], { cwd: root, stdio });
  return r.status ?? 1;
};
/** Never inside tui05-iso.sh: it runs a cluster of its own, and this would reach for the data of the machine's. */
const postgres = () => {
  if (!process.env.ISO_NAME) spawnSync('pg_ctlcluster', ['16', 'main', 'start'], { stdio: 'ignore' });
};

// ---------- a red run

/** Stops unless every red of the run is a known one; gives the files. */
function knownReds(id, log, tree) {
  const phases = [...log.matchAll(/^verify: FAILED at "([^"]+)"/gm)].map((m) => m[1]);
  if (phases.length !== 1 || phases[0] !== 'pnpm test') stop(`failed phases: ${phases.join(', ') || 'none named'}; only "pnpm test" can be excused`);
  if (/verify: .+ stopped after/.test(log)) stop('a phase was stopped before its end, so the run proves nothing: run it again');
  if (/Unhandled (Error|Rejection)/i.test(log)) stop('the run has an unhandled error');
  const file = `.tmp/${id}-vitest.json`;
  if (!existsSync(abs(file))) stop(`${file} is missing`);
  const run = JSON.parse(read(file));
  if (!(run.numTotalTests >= MIN_TESTS)) stop(`only ${run.numTotalTests} tests ran, at least ${MIN_TESTS} are a full run`);
  const mine = touched(tree);
  const files = [];
  for (const t of run.testResults.filter((r) => r.status !== 'passed' || r.assertionResults.some((a) => a.status === 'failed'))) {
    const path = /(?:^|\/)((?:packages|apps|tools|templates)\/.+)$/.exec(relative(root, t.name).replace(/^(\.\.\/)+/, ''))?.[1] ?? t.name;
    const red = t.assertionResults.filter((a) => a.status === 'failed');
    if (red.length === 0) stop(`${path} failed without a failed test: it did not load`);
    for (const a of red) {
      const known = KNOWN.find((k) => k.file === path && k.title.test(a.fullName.trim()));
      if (!known) stop(`${path}: "${a.fullName}" failed and is no known red`);
      if (known.rights && RIGHTS.includes(id)) stop(`${path} is never excused in ${id}`);
      if (known.message && !known.message.test((a.failureMessages ?? []).join('\n'))) stop(`${path}: "${a.fullName}" failed, and not by a time limit`);
    }
    const pkg = path.split('/').slice(0, 2).join('/');
    if (mine.has(pkg)) stop(`${path} is red and this step changed ${pkg}: that is never excused`);
    files.push(path);
  }
  if (files.length === 0) stop('exit 1 without a failed test');
  return files;
}

const commands = {
  verify() {
    const id = stepId(args[0]);
    mkdirSync(abs('.tmp'), { recursive: true });
    const [log, json, tree] = ['verify.log', 'vitest.json', 'tree.json'].map((n) => abs(`.tmp/${id}-${n}`));
    for (const f of [log, json]) rmSync(f, { force: true });
    writeFileSync(tree, JSON.stringify(treeOf(id), null, 1));
    const out = openSync(log, 'w');
    const t0 = Date.now();
    postgres();
    const code = heavy(['pnpm', 'verify'], { stdio: ['ignore', out, out] });
    if (existsSync(abs('.tmp/verify/vitest.json'))) copyFileSync(abs('.tmp/verify/vitest.json'), json);
    const last = `exit ${code} in ${Math.round((Date.now() - t0) / 1000)} s`;
    appendFileSync(log, `\n${last}\n`);
    return last;
  },
  verified() {
    const id = stepId(args[0]);
    const [log, tree] = [`.tmp/${id}-verify.log`, `.tmp/${id}-tree.json`];
    for (const f of [log, tree]) if (!existsSync(abs(f))) stop(`${f} is missing: run "verify ${id}" as the gate note says`);
    const text = read(log).replace(/\u001b\[[0-9;]*m/g, '').trimEnd();
    const last = text.split('\n').pop();
    const [, code, seconds] = /^exit (\d+) in (\d+) s$/.exec(last) ?? stop(`${log} ends with "${last}": the run is not over`);
    const [then, now] = [JSON.parse(read(tree)), treeOf(id)];
    const other = [...new Set([...Object.keys(then), ...Object.keys(now)])].filter((f) => then[f] !== now[f]);
    if (other.length) stop(`changed after the run of pnpm verify started, run it again: ${other.slice(0, 10).join(', ')}`);
    const reports = [`autobuild/reports/${id}.md`, `autobuild/reports/${id}.review.md`].filter((f) => existsSync(abs(f)));
    const lines = reports.flatMap((f) => read(f).split('\n').map(bare));
    if (code === '0') {
      if (!lines.some((l) => l.startsWith(`Verify: exit 0 in ${seconds} s`))) stop(`no report has the line "Verify: exit 0 in ${seconds} s"`);
      return last;
    }
    if (code !== '1') stop(`the run ended with "${last}"`);
    const files = knownReds(id, text, now);
    const said = lines.find((l) => l.startsWith('Verify: exit 1, known reds only: ') && files.every((f) => l.includes(f)));
    if (!said) stop(`no report has the line "Verify: exit 1, known reds only: ${files.join(', ')}"`);
    postgres();
    for (const f of files) {
      const r = spawnSync('pnpm', ['test', f], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
      if (r.status !== 0) stop(`${f} is red alone too:\n${`${r.stdout}${r.stderr}`.split('\n').slice(-40).join('\n')}`);
    }
    return `${last}, known reds only, each file exits 0 alone: ${files.join(', ')}`;
  },
  heavy() {
    const alone = args[0] === '--alone';
    const command = alone ? args.slice(1) : args;
    if (!command.length) stop('name a command');
    process.exit(heavy(command, { alone }));
  },
  keys() {
    const wanted = JSON.parse(read('autobuild/steps/tui05-keys.json'));
    const at = (tree, key) => key.split('.').reduce((n, part) => n?.[part], tree);
    const en = JSON.parse(read('packages/i18n/locales/en.json'));
    const xb = JSON.parse(read('packages/i18n/locales/ar-XB.json'));
    const bad = [];
    for (const [key, text] of Object.entries(wanted)) {
      const found = at(en, key);
      if (typeof found !== 'string') bad.push(`en.json lacks ${key}`);
      else if (!args.includes('--present') && found !== text) bad.push(`en.json ${key}: "${found}", want "${text}"`);
      if (typeof at(xb, key) !== 'string') bad.push(`ar-XB.json lacks ${key}`);
    }
    if (bad.length) stop(bad.join('\n'));
    return `${Object.keys(wanted).length} keys`;
  },
  lines() {
    const [id, ...starts] = args;
    const { file, lines } = reportOf(id);
    if (!starts.length) stop('name at least one line');
    const missing = starts.filter((s) => !lines.some((l) => bare(l).startsWith(s)));
    if (missing.length) stop(`${file} lacks: ${missing.join(' | ')}`);
    return starts.join(' ');
  },
  titles() {
    const [file, ...wanted] = args;
    if (!file || !wanted.length) stop('name a test file and at least one number');
    if (!existsSync(abs(file))) stop(`${file} is missing`);
    // The first text of `it(…)`, `test(…)`, `describe(…)` and of what follows `it.each([…])`.
    const titles = [...read(file).matchAll(/(?:\b(?:it|test|describe)(?:\.(?!skip|todo|each)\w+)*|[\])}])\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/gs)].map((m) => m[2]);
    const ids = wanted.flatMap((w) => {
      const [, a, b] = /^(\d+)(?:-(\d+))?$/.exec(w) ?? stop(`"${w}" is no number and no range`);
      return Array.from({ length: Number(b ?? a) - Number(a) + 1 }, (_, i) => Number(a) + i);
    });
    // "QU05.52, .56 and .63" names three.
    const named = new Set(
      titles.flatMap((t) => [...t.matchAll(/QU05\.\d+(?:(?:,| and|, and| to)? \.\d+)*/g)].flatMap((m) => [...m[0].matchAll(/\.(\d+)/g)].map((n) => Number(n[1])))),
    );
    const missing = ids.filter((n) => !named.has(n));
    if (missing.length) stop(`${file}: no test title names ${missing.map((n) => `QU05.${n}`).join(', ')}`);
    return `${file}: ${ids.length} requirements in titles`;
  },
  won() {
    const { file, lines } = reportOf('TUI05S00');
    const won = lines.map((l) => /^Won: ([\d.]+) s/.exec(bare(l))?.[1]).find(Boolean);
    if (!won) stop(`${file} lacks the line "Won: <n> s"`);
    if (!(Number(won) >= Number(args[0]))) stop(`won ${won} s, at least ${args[0]} are wanted`);
    return `${won} s`;
  },
  budget() {
    const [id, max] = args;
    const own = (lines) => lines.map((l) => /^Browser time: ([\d.]+) s/.exec(bare(l))?.[1]).find(Boolean);
    const { file, lines } = reportOf(id);
    const mine = own(lines);
    if (!mine) stop(`${file} lacks the line "Browser time: <n> s"`);
    if (!(Number(mine) <= Number(max))) stop(`${mine} s, at most ${max}`);
    const all = readdirSync(abs('autobuild/reports'))
      .filter((f) => /^TUI05S(11|19|25|26|31)\.md$/.test(f))
      .map((f) => Number(own(read(`autobuild/reports/${f}`).split('\n')) ?? 0));
    const sum = all.reduce((a, b) => a + b, 0);
    if (sum > BUDGET) stop(`the track's browser tests take ${sum} s, at most ${BUDGET}`);
    return `${mine} s, together ${sum} of ${BUDGET} s`;
  },
  seconds() {
    const [id, max] = args;
    const suite = JSON.parse(read('docs/acceptance/suites.json')).find((s) => s.id === id);
    if (suite?.result !== 'pass') stop(`${id} has no passing reading`);
    if (!(suite.seconds <= Number(max))) stop(`${id} took ${suite.seconds} s, at most ${max}`);
    return `${id} ${suite.seconds} s`;
  },
  shell() {
    const k6 = JSON.parse(read('autobuild/kpi.json')).K6;
    if (k6?.pass !== true) stop('K6 has no reading that meets its target');
    const { shellKb, navP95Ms } = k6.value;
    if (!(shellKb <= BASE.shellKb + 4)) stop(`shell ${shellKb} kB, at most ${BASE.shellKb + 4}`);
    if (!(navP95Ms <= BASE.navP95Ms + 30)) stop(`navigation p95 ${navP95Ms} ms, at most ${BASE.navP95Ms + 30}`);
    return `shell ${shellKb} kB, navigation p95 ${navP95Ms} ms`;
  },
  pictures() {
    const steps = args[0] ? [stepId(args[0])] : Object.keys(PICTURES);
    const wanted = steps.flatMap((s) => [
      ...(PICTURES[s] ?? stop(`${s} takes no pictures`)).flatMap((n) => [[`${n}-desktop`, 1280], [`${n}-phone`, 390]]),
      ...(RTL[s] ?? []).map((n) => [`${n}-rtl`, 1280]),
    ]);
    const bad = [];
    const seen = new Map();
    for (const [n, width] of wanted) {
      const file = `autobuild/reports/pictures/${n}.png`;
      if (!existsSync(abs(file))) {
        bad.push(`${n}.png is missing`);
        continue;
      }
      const bytes = readFileSync(abs(file));
      if (statSync(abs(file)).size > MAX_BYTES) bad.push(`${n}.png is over ${MAX_BYTES} bytes`);
      if (bytes.toString('latin1', 1, 4) !== 'PNG') bad.push(`${n}.png is no PNG`);
      else if (bytes.readUInt32BE(16) !== width) bad.push(`${n}.png is ${bytes.readUInt32BE(16)} wide, not ${width}`);
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (seen.has(hash)) bad.push(`${n}.png is the same picture as ${seen.get(hash)}.png`);
      seen.set(hash, n);
    }
    if (bad.length) stop(bad.join('\n'));
    return `${wanted.length} pictures`;
  },
};

if (!Object.hasOwn(commands, cmd ?? '')) stop(`use one of ${Object.keys(commands).join(', ')}`);
console.log(`tui05-checks ${cmd}: ${commands[cmd]()}`);
