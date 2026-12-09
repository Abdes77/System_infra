// The proof and guard commands of track TFX1 (autobuild/plan.json). Run from the repository root.
// Builders run them as they are and never edit this file (every step protects it).
//
//   proof <name> [--runs N] [--load [--exclude <file>]] [--assert units|playwright] -- <command...>
//       Runs <command> N times in a row (default 20) and stops at the first failure. With --load,
//       `pnpm test packages/server/test packages/db/test` (minus --exclude) runs in the background
//       the whole time, restarted whenever it ends, its exit code ignored: the condition the
//       flakes were seen in. A failure leaves a marker keyed to the state of the working tree, so
//       a second run of the same proof on the same tree fails at once: a pass on a rerun is not
//       "20 in a row". Summary lines go to .tmp/tfx1-<name>.log, each run's output to
//       .tmp/tfx1-<name>.out.
//   units-full [<name>]   A full `pnpm test --reporter=json`: the 500-operation case of
//       packages/permissions/test/org/units.test.ts passes in under 15,000 ms. Marker as above.
//   loosen <step>|--track Refuses added lines that wait a fixed time, wait longer, retry or skip.
//   kept <step>|--track   Refuses a test file of the step with fewer cases, titles or expect calls
//       than before, and the facts below that must stay (limits, operations, seed, sinks).
//   owned <step>          Refuses a changed file outside the paths the step owns.
//   flaky                 Refuses when autobuild/state.json lists a flaky check for a TFX1 step.
// <step> mode reads the step's own work (working tree against HEAD, untracked files included);
// --track reads the track's own non-merge commits since the plan commit plus the working tree.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';

const TMP = '.tmp';
fs.mkdirSync(TMP, { recursive: true });

// What any step may change: its report and the build's own files (written by the orchestrator), the
// KPI readings, and lines at the end of docs/DECISIONS.md.
const ALWAYS = ['autobuild/reports/**', 'autobuild/kpi.json', 'autobuild/state.json', 'autobuild/logs/**',
  'autobuild/failed/**', 'docs/KPI_LOG.md', 'docs/DECISIONS.md'];
const FROZEN = [
  'packages/*/test/contract/**',
  'docs/contracts/**',
  'tools/contract-baseline.json',
  'tools/contract-frozen.json',
  'tools/contract-pending.json',
  'packages/db/migrations/**',
];
const UNITS = 'packages/permissions/test/org/units.test.ts';
const UNITS_CASE = 'keeps the closure exact through 500 random creates and moves';
const PING = 'packages/db/test/ping.test.ts';
const PROBE = 'packages/db/test/isolation-probe.test.ts';
const LEAK = 'packages/server/test/connectors/leak.test.ts';
const CRON = 'packages/server/test/background/cron.test.ts';
const BOARD = 'e2e/blocks-board.spec.ts';
const BUILDER = 'e2e/builder-page.spec.ts';
const CRM = 'e2e/crm.spec.ts';

const STEPS = {
  TFX1S01: {
    allow: [BOARD, BUILDER, 'e2e/helpers.ts', 'packages/blocks/src/blocks/board/**',
      'packages/blocks/test/board/**', 'packages/builder/src/**', 'packages/builder/test/**',
      'packages/server/src/**', 'packages/server/test/**', 'packages/records/src/**', 'packages/records/test/**'],
    deny: [LEAK, CRON],
    kept: [BOARD, BUILDER],
  },
  // TFX1S01 was replaced by replan: TFX1S01a restores and proves its :68 and :30 repairs,
  // TFX1S01b takes :88 (and, since a later replan, CRM board :81).
  TFX1S01a: {
    allow: [BOARD, BUILDER, 'e2e/helpers.ts', 'packages/blocks/src/blocks/board/**',
      'packages/blocks/test/board/**', 'packages/builder/src/**', 'packages/builder/test/**',
      'packages/server/src/**', 'packages/server/test/**', 'packages/records/src/**', 'packages/records/test/**'],
    deny: [LEAK, CRON],
    kept: [BOARD, BUILDER],
  },
  // TFX1S01b: the two keyboard drags of the board block, board :88 and CRM board :81.
  TFX1S01b: {
    allow: [BOARD, CRM, 'e2e/helpers.ts', 'packages/blocks/src/blocks/board/**', 'packages/blocks/src/hooks.ts',
      'packages/blocks/test/board/**', 'packages/server/src/**', 'packages/server/test/**',
      'packages/records/src/**', 'packages/records/test/**'],
    deny: [LEAK, CRON],
    kept: [BOARD, CRM],
  },
  // TFX1S01c (after TFX1S01b; their paths do not overlap) applies the fix TFX1S01a's third review
  // parked (autobuild/failed/TFX1S01a.review3.patch): the builder's draft store moves the page base
  // with the state; builder-page :30 proven again.
  TFX1S01c: {
    allow: [BUILDER, 'packages/builder/src/**', 'packages/builder/test/**'],
    deny: [LEAK, CRON, BOARD, CRM, 'e2e/helpers.ts'],
    kept: [BUILDER, 'packages/builder/test/store/stale-load.test.tsx', 'packages/builder/test/store/edit-after-save.test.tsx'],
  },
  TFX1S02: {
    allow: [PING, 'packages/db/test/ping-*.test.ts', 'packages/db/src/platform-api.ts'],
    deny: [],
    kept: [PING],
  },
  TFX1S03: {
    allow: ['packages/permissions/test/org/**', 'packages/permissions/src/server/**', 'packages/db/src/**',
      'packages/db/test/**', 'tools/db/global-setup.mjs', 'tools/db/prune-test-tenants.mjs',
      'tools/db/prune-test-tenants.test.ts'],
    deny: [PING, PROBE, 'packages/db/src/isolation-probe.ts'],
    kept: [UNITS],
  },
  TFX1S04: {
    allow: ['packages/server/test/background/**', 'packages/server/src/**', 'packages/jobs/**'],
    deny: [],
    kept: [CRON],
  },
  TFX1S05: {
    allow: [PROBE, 'packages/db/src/isolation-probe.ts', 'packages/db/src/testing.ts', 'packages/db/test/**',
      'packages/server/test/connectors/**', 'packages/server/src/**', 'packages/egress/**'],
    deny: [PING],
    kept: [PROBE, LEAK],
  },
  TFX1S06: { allow: ['docs/BUILD_REPORT.md', 'tools/accept/test/accept.test.ts'], deny: [], kept: ['tools/accept/test/accept.test.ts'] },
  TFX1S07: { allow: [], deny: [], kept: [] },
  TFX1S08: { allow: ['docs/BUILD_REPORT.md', 'e2e/README.md', 'docs/ARCHITECTURE.md', 'autobuild/FABLE_OWED.md'], deny: [], kept: [] },
};

// Texts that must stay in a file as they are (QFX1.1, QFX1.2).
const FACTS = {
  [UNITS]: ['timeout: 30_000', 'const OPERATIONS = 500;', 'const SEED = 0x12b502;', `it('${UNITS_CASE}'`],
  [PING]: ['did not answer within 300 ms', 'toBeLessThan(2000)', 'toBeLessThan(1000)'],
};

const die = (msg) => {
  console.error(`tfx1-proof: ${msg}`);
  process.exit(1);
};
const git = (...args) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  return r.status === 0 ? r.stdout : '';
};
const exists = (f) => fs.existsSync(f);
const read = (f) => (exists(f) ? fs.readFileSync(f, 'utf8') : null);
const head = () => git('rev-parse', 'HEAD').trim();
const planCommit = () =>
  git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-TFX1').split('\n')[0] || head();
const untracked = () => git('ls-files', '-o', '--exclude-standard').split('\n').filter(Boolean);
const globRe = (g) =>
  new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*')}$`);
const matches = (file, globs) => globs.some((g) => globRe(g).test(file));
const stamp = () => new Date().toISOString();

function treeKey() {
  const h = createHash('sha1');
  h.update(head());
  h.update(git('diff', 'HEAD', '--binary', '--', '.', ':(exclude)autobuild'));
  for (const f of untracked().filter((x) => !x.startsWith(`${TMP}/`) && !x.startsWith('autobuild/')).sort()) {
    h.update(f);
    try {
      h.update(fs.readFileSync(f));
    } catch {}
  }
  return h.digest('hex').slice(0, 16);
}

function summary(name, line) {
  fs.appendFileSync(`${TMP}/tfx1-${name}.log`, `${stamp()} ${line}\n`);
  console.log(line);
}

function markerGuard(name) {
  const marker = `${TMP}/tfx1-${name}-${treeKey()}.failed`;
  if (exists(marker)) {
    summary(name, `${name}: this proof already failed on this exact working tree (${read(marker).trim()}); a pass on a rerun is not 20 runs in a row`);
    process.exit(1);
  }
  return (why) => {
    fs.writeFileSync(marker, `${stamp()} ${why}\n`);
    summary(name, `${name}: FAILED: ${why}`);
    process.exit(1);
  };
}

// ---------- the background load ----------

function startLoad(exclude) {
  const args = ['test', 'packages/server/test', 'packages/db/test', ...exclude.flatMap((e) => ['--exclude', `**/${e}`])];
  let child = null;
  let stopping = false;
  let rounds = 0;
  const log = fs.openSync(`${TMP}/tfx1-load.out`, 'a');
  const run = () => {
    if (stopping) return;
    rounds += 1;
    child = spawn('pnpm', args, { detached: true, stdio: ['ignore', log, log] });
    child.on('exit', () => {
      child = null;
      run();
    });
  };
  run();
  const stop = () => {
    stopping = true;
    if (child) {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {}
      const pid = child.pid;
      setTimeout(() => {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {}
      }, 5000).unref();
    }
    return rounds;
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { stop(); process.exit(1); });
  return stop;
}

function runOnce(cmd, out) {
  return new Promise((resolve) => {
    const fd = fs.openSync(out, 'w');
    const child = spawn(cmd[0], cmd.slice(1), { stdio: ['ignore', fd, fd] });
    child.on('exit', (code) => {
      fs.closeSync(fd);
      resolve(code ?? 1);
    });
    child.on('error', () => resolve(127));
  });
}

const tail = (file, n = 30) => (read(file) || '').trimEnd().split('\n').slice(-n).join('\n');

function assertUnits(json, limit = 15000) {
  let r;
  try {
    r = JSON.parse(read(json));
  } catch {
    return 'no JSON report was written';
  }
  const all = r.testResults.flatMap((f) => f.assertionResults);
  const c = all.find((x) => x.title === UNITS_CASE);
  const bad = all.filter((x) => x.status !== 'passed');
  if (all.length < 46 || bad.length || !c || !(c.duration < limit)) {
    return `${all.length} cases (at least 46), ${bad.length} not passed, the 500-operation case ${c ? `${Math.round(c.duration)} ms` : 'missing'} (under ${limit} ms required)`;
  }
  return null;
}

function assertPlaywright(out) {
  const text = read(out) || '';
  const bad = text.match(/^ *\d+ (failed|flaky|skipped|did not run)/m);
  if (bad) return `Playwright reported "${bad[0].trim()}"`;
  const passed = [...text.matchAll(/^ *(\d+) passed/gm)].at(-1);
  if (!passed) return 'no "passed" line in the output';
  return null;
}

async function cmdProof(argv) {
  const sep = argv.indexOf('--');
  if (sep < 0) die('proof needs "-- <command>"');
  const opts = argv.slice(0, sep);
  const cmd = argv.slice(sep + 1);
  const name = opts[0];
  if (!name || name.startsWith('--')) die('proof needs a name');
  const opt = (k) => {
    const i = opts.indexOf(k);
    return i >= 0 ? opts[i + 1] : undefined;
  };
  const runs = Number(opt('--runs') ?? 20);
  const load = opts.includes('--load');
  const exclude = opts.flatMap((o, i) => (o === '--exclude' ? [opts[i + 1]] : []));
  const assert = opt('--assert');
  const failed = markerGuard(name);
  const out = `${TMP}/tfx1-${name}.out`;
  const json = `${TMP}/tfx1-${name}.json`;
  const command = assert === 'units' ? [...cmd, '--reporter=json', `--outputFile=${json}`] : cmd;
  const stop = load ? startLoad(exclude) : () => 0;
  const t0 = Date.now();
  let why = null;
  for (let i = 1; i <= runs && !why; i += 1) {
    if (assert === 'units') fs.rmSync(json, { force: true });
    const code = await runOnce(command, out);
    let problem = code === 0 ? null : `exit code ${code}`;
    if (!problem && assert === 'units') problem = assertUnits(json);
    if (!problem && assert === 'playwright') problem = assertPlaywright(out);
    if (problem) why = `run ${i} of ${runs}: ${problem}`;
  }
  const rounds = stop();
  const where = load ? ` under load (${rounds} background runs of pnpm test packages/server/test packages/db/test)` : '';
  if (why) {
    console.error(tail(out));
    failed(`${cmd.join(' ')}${where}: ${why}`);
  }
  const extra = assert === 'playwright' ? `; ${(read(out).match(/^ *\d+ passed.*$/m) || [''])[0].trim()}` : '';
  summary(name, `${name}: ${runs} runs in a row passed${where}: ${cmd.join(' ')} (${Math.round((Date.now() - t0) / 1000)} s${extra})`);
}

async function cmdUnitsFull(argv) {
  const name = argv[0] || 'units-full';
  const failed = markerGuard(name);
  const json = `${TMP}/tfx1-${name}.json`;
  fs.rmSync(json, { force: true });
  await runOnce(['pnpm', 'test', '--reporter=json', `--outputFile=${json}`], `${TMP}/tfx1-${name}.out`);
  let r;
  try {
    r = JSON.parse(read(json));
  } catch {
    failed('the full pnpm test run wrote no JSON report');
  }
  const f = r.testResults.find((x) => x.name.endsWith(UNITS));
  const c = f && f.assertionResults.find((x) => x.title === UNITS_CASE);
  if (!c || c.status !== 'passed' || !(c.duration < 15000)) {
    failed(`in the full pnpm test run the 500-operation case of units.test.ts ${c ? `${c.status} in ${Math.round(c.duration)} ms` : 'is missing'} (passed in under 15000 ms required)`);
  }
  summary(name, `${name}: in a full pnpm test run the 500-operation case of units.test.ts passed in ${Math.round(c.duration)} ms (limit 30000 ms unchanged, target under 15000 ms)`);
}

// ---------- the step's own work ----------

function addedLines(mode) {
  const diffs = [git('diff', 'HEAD', '-U0', '--no-color')];
  if (mode === '--track') diffs.unshift(git('log', '-p', '-U0', '--no-color', '--no-merges', '--format=', `${planCommit()}..HEAD`));
  const lines = [];
  let file = null;
  for (const d of diffs) {
    for (const l of d.split('\n')) {
      if (l.startsWith('+++ ')) file = l.startsWith('+++ b/') ? l.slice(6) : null;
      else if (file && l.startsWith('+') && !l.startsWith('+++')) lines.push({ file, text: l.slice(1) });
    }
  }
  for (const f of untracked()) {
    if (f.startsWith(`${TMP}/`) || f.startsWith('autobuild/')) continue;
    for (const text of (read(f) || '').split('\n')) lines.push({ file: f, text });
  }
  return lines;
}

const E2E_RULE =
  /waitForTimeout|setTimeout|\bsleep\b|\.fixme\b|\.skip\b|\.only\b|\.fail\(|\.slow\(|\bretries\b|\bretry\b|toPass\(|setDefaultTimeout|setDefaultNavigationTimeout|describe\.configure|repeatEach|(^|[^\w])timeout\s*:|[{,]\s*timeout\s*[,}]/;
const TEST_RULE =
  /\.(skip|only|todo|fails|skipIf|runIf)\b|\bretry\b|\bretries\b|\brepeats\b|testTimeout|hookTimeout|setConfig|setDefaultTimeout|(^|[^\w])timeout\s*:|[{,]\s*timeout\s*[,}]|setTimeout\(|(^|[^\w])sleep\(|pg_sleep\((?!0\.05\))|^\s*\}\)?\s*,\s*\d[\d_]*\s*\)|(waitFor|waitUntil)\(.*,\s*(\d[\d_]*|\{[^}]*\})\s*\)\s*;?\s*$/;
const SRC_RULE =
  /(^|[^\w])sleep\(|pg_sleep|\bretry\b|\bretries\b|\bdelay(Ms)?\b|new Promise\(\s*\(?\s*\w*\s*\)?\s*=>\s*setTimeout/;
const CODE = /\.(ts|tsx|mjs|js|cjs)$/;

function cmdLoosen(mode) {
  const bad = [];
  for (const { file, text } of addedLines(mode)) {
    if (!CODE.test(file)) continue;
    let rule;
    if (file.startsWith('e2e/')) rule = E2E_RULE;
    else if (/(^|\/)test\//.test(file) || /\.test\.tsx?$/.test(file)) rule = TEST_RULE;
    else if (/^(packages|apps)\/[^/]+\/src\//.test(file) || file.startsWith('tools/')) rule = SRC_RULE;
    else continue;
    if (!rule.test(text)) continue;
    if (/\.end\(\{\s*timeout/.test(text)) continue;
    if (file === UNITS && /^\s*timeout: 30_000,\s*$/.test(text)) continue;
    bad.push(`${file}: ${text.trim()}`);
  }
  if (bad.length) {
    console.error(bad.join('\n'));
    die('the added lines above wait a fixed time, wait longer, set a limit, retry or skip (QFX1.1, QFX1.2); wait for the event instead');
  }
  console.log(`loosen: no added line waits a fixed time, waits longer, retries or skips (${mode})`);
}

function counts(text) {
  const titles = [...text.matchAll(/(?<![.\w$])(?:it|test)(?:\.each\([\s\S]*?\))?\(\s*(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]);
  const cases = (text.match(/(?<![.\w$])(?:it|test)(?:\.each\([\s\S]*?\))?\s*\(/g) || []).length;
  const expects = (text.match(/\bexpect(?:\.poll|\.soft)?\s*\(/g) || []).length;
  return { titles, cases, expects };
}

function cmdKept(mode) {
  const ref = mode === '--track' ? planCommit() : 'HEAD';
  const files = mode === '--track' ? [...new Set(Object.values(STEPS).flatMap((s) => s.kept))] : STEPS[mode]?.kept;
  if (!files) die(`unknown step ${mode}`);
  const bad = [];
  for (const f of files) {
    const now = read(f);
    if (now === null) {
      bad.push(`${f} is gone`);
      continue;
    }
    for (const fact of FACTS[f] || []) if (!now.includes(fact)) bad.push(`${f} no longer holds ${JSON.stringify(fact)}`);
    const was = git('show', `${ref}:${f}`);
    if (!was) continue;
    const a = counts(was);
    const b = counts(now);
    if (b.cases < a.cases) bad.push(`${f}: ${b.cases} cases, ${a.cases} before`);
    if (b.expects < a.expects) bad.push(`${f}: ${b.expects} expect calls, ${a.expects} before`);
    for (const t of a.titles) if (!b.titles.includes(t)) bad.push(`${f}: the case "${t}" is gone or renamed`);
    if (f === UNITS) {
      const from = now.indexOf(`it('${UNITS_CASE}'`);
      const to = now.indexOf('\n  it(', from + 1);
      const body = now.slice(from, to < 0 ? undefined : to);
      const loop = body.indexOf('i < OPERATIONS');
      const check = body.indexOf('expectExactClosure(db)', loop);
      if (from < 0 || loop < 0 || check < 0) bad.push(`${f}: expectExactClosure(db) is no longer inside the loop of the 500-operation case`);
    }
    if (f === LEAK) {
      const strings = (t) => {
        const i = t.indexOf("it('0 occurrences in every sink");
        const code = t.slice(i).split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
        return i < 0 ? [] : [...code.matchAll(/'((?:\\.|[^'\\])*)'/g)].map((m) => m[1]);
      };
      const nowSet = new Set(strings(now));
      for (const s of strings(was)) if (!nowSet.has(s)) bad.push(`${f}: the sink search no longer holds '${s}'`);
    }
  }
  if (bad.length) {
    console.error(bad.join('\n'));
    die('a test lost a case, an assertion or a fact it must keep (QFX1.1, QFX1.2)');
  }
  console.log(`kept: every case, title and expect call of ${files.join(', ') || 'no file'} is still there`);
}

function cmdOwned(step) {
  const s = STEPS[step];
  if (!s) die(`unknown step ${step}`);
  const changed = [...git('diff', 'HEAD', '--name-only').split('\n'), ...untracked()].filter(
    (f) => f && !f.startsWith(`${TMP}/`),
  );
  const bad = changed.filter(
    (f) => !matches(f, ALWAYS) && (!matches(f, s.allow) || matches(f, s.deny) || matches(f, FROZEN)),
  );
  if (bad.length) {
    console.error(bad.join('\n'));
    die(`${step} changed the files above, which are outside the paths it owns (see its brief, "Owns")`);
  }
  console.log(`owned: every changed file of ${step} is within its paths (${changed.length} files)`);
}

function cmdFlaky() {
  let s;
  try {
    s = JSON.parse(read('autobuild/state.json'));
  } catch {
    die('autobuild/state.json cannot be read');
  }
  // A rerun pass of the whole-repository "pnpm verify" is reported, not refused: it ran the
  // suites this track repairs before their steps were done, and TFX1S07 runs verify again.
  // Every other check (the proofs, guards and step checks) must have passed on its first run.
  const isVerify = (c) => /^pnpm verify\b/.test(c);
  for (const [id, x] of Object.entries(s.steps || {}))
    if (id.startsWith('TFX1') && (x.flaky_checks || []).some(isVerify))
      console.log(`flaky (reported, not refused): ${id}: pnpm verify passed on its rerun`);
  const bad = Object.entries(s.steps || {})
    .map(([id, x]) => [id, { flaky_checks: (x.flaky_checks || []).filter((c) => !isVerify(c)) }])
    .filter(([id, x]) => id.startsWith('TFX1') && x.flaky_checks.length);
  if (bad.length) {
    for (const [id, x] of bad) console.error(`${id}: ${x.flaky_checks.join(' | ')}`);
    die('a check of a TFX1 step passed only on its rerun: that is a flaky result, not a repair');
  }
  console.log('flaky: no TFX1 step has a check that passed only on its rerun');
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'proof') await cmdProof(rest);
else if (cmd === 'units-full') await cmdUnitsFull(rest);
else if (cmd === 'loosen') cmdLoosen(rest[0] || die('loosen <step>|--track'));
else if (cmd === 'kept') cmdKept(rest[0] || die('kept <step>|--track'));
else if (cmd === 'owned') cmdOwned(rest[0] || die('owned <step>'));
else if (cmd === 'flaky') cmdFlaky();
else die('commands: proof, units-full, loosen, kept, owned, flaky');
