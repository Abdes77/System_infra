// Small checks of the plan of track TUI23, used by the gates in autobuild/plan.json and by its builders.
// No builder edits it. `node autobuild/steps/TUI23S-gate.mjs <command> …`:
//   both '<cmd>' '<cmd>' …   runs `node tools/db/ensure.mjs` once, then the commands at the same time; prints the time of each
//                            and the end of the output of one that failed; exits 1 when one failed. Only for typecheck beside
//                            lint: two test runs at once are too much for a machine of 4 cores, and it refuses them.
//   tests <file> …           each named test file exists and holds a test. `pnpm test <file>` passes without a word when a
//                            named file is missing beside one that is there, so a gate asks this first.
//   suite <most seconds>     runs `pnpm test:portal` and measures it: passed whole, none skipped, repeated or left out, and
//                            within the seconds, its database made included.
//   recorded <most seconds>  the same of the last reading of `test:portal` in docs/acceptance/suites.json, and `minPassed` of its
//                            entry in tools/accept/suites.json is the number that passed.
//   lines <step> '<start>' … the report of the step has a line that begins with each text and says something after it.
//   client                   the first load of apps/client (dist/bundle-report.json, so run `pnpm bundle:report` first) is at
//                            most OWN_KB over what the relief step left, and at most 350 kB.
//   client relief            it is at least RELIEF_KB under main's own, which TUI23S-base.json holds.
//   apart                    the track adds and changes no spec file outside e2e/portal/, so `pnpm test:e2e` and
//                            `pnpm test:a11y` do not grow and nothing they prove was made easier.
//   screens                  no file of a screen of this track imports staff or builder code, and the portal app imports no
//                            member app: read from the imports in apps/portal/src.
//   kpis <step>              runs K1, K2 and K6 with --gate, one after another, and writes their rows for the step into
//                            docs/KPI_LOG.md (rows of an earlier run of the same step are replaced).
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...args] = process.argv.slice(2);
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const stop = (message) => {
  console.error(`TUI23S-gate ${cmd ?? ''}: ${message}`);
  process.exit(1);
};

/**
 * autobuild/steps/TUI23S-base.json: `{ mainKb, commit, measuredAt }`, the client's first load on main alone at the commit of main
 * this branch holds. The track session writes it, nobody else: it measures main with `pnpm bundle:report` before the relief step
 * and again after every later merge of main.
 */
const BASE = 'autobuild/steps/TUI23S-base.json';
/** What the relief step takes out at the least, and what all other steps together may add. */
const RELIEF_KB = 1;
const OWN_KB = 0.2;
const LIMIT_KB = 350;
const round = (kb) => Math.round(kb * 100) / 100;

const git = (...a) => {
  const r = spawnSync('git', a, { cwd: root, encoding: 'utf8' });
  if (r.status !== 0) stop(`git ${a.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};

async function both() {
  if (args.length < 2) stop('needs two or more commands');
  const tests = args.filter((a) => /\bvitest\b|\bpnpm (?:run )?(?:test|kpi)\b/.test(a));
  if (tests.length > 1) stop('runs one test command at most: give the files to one `pnpm test`');
  const db = spawnSync('node', ['tools/db/ensure.mjs'], { cwd: root, encoding: 'utf8' });
  if (db.status !== 0) stop(`tools/db/ensure.mjs failed\n${db.stdout}${db.stderr}`);
  const results = await Promise.all(
    args.map(
      (command) =>
        new Promise((done) => {
          const began = Date.now();
          let out = '';
          const child = spawn('bash', ['-c', command], { cwd: root });
          const take = (data) => {
            out = (out + data).slice(-60_000);
          };
          child.stdout.on('data', take);
          child.stderr.on('data', take);
          child.on('close', (code) =>
            done({ command, code, out, seconds: Math.round((Date.now() - began) / 1000) }),
          );
        }),
    ),
  );
  for (const { command, code, out, seconds } of results) {
    console.log(`${code === 0 ? 'ok' : 'FAILED'} in ${seconds} s: ${command}`);
    if (code !== 0) console.log(out.trimEnd().split('\n').slice(-120).join('\n'));
  }
  if (results.some((r) => r.code !== 0)) process.exit(1);
}

function lines() {
  const [step, ...starts] = args;
  const file = `autobuild/reports/${step}.md`;
  if (!step || starts.length === 0) stop('needs a step id and at least one text');
  if (!existsSync(join(root, file))) stop(`${file} is missing`);
  const have = read(file)
    .split('\n')
    .map((l) => l.replace(/^[\s>*-]+/, '').replaceAll('**', ''));
  const missing = starts.filter((s) => !have.some((l) => l.startsWith(s) && l.length > s.length));
  if (missing.length > 0) stop(`${file} has no line "${missing.join('", "')} …"`);
}

function tests() {
  if (args.length === 0) stop('needs at least one test file');
  const missing = args.filter((f) => !existsSync(join(root, f)));
  if (missing.length > 0) stop(`missing: ${missing.join(', ')}`);
  const empty = args.filter((f) => !/^\s*(?:it|test)(?:\.\w+)*\s*(?:\(|<)/m.test(read(f)));
  if (empty.length > 0) stop(`no test in: ${empty.join(', ')}`);
}

const most = () => {
  const n = Number(args[0]);
  if (!(n > 0)) stop('needs the most seconds');
  return n;
};

/** Refuses a run of the suite that is not whole or not within `max` seconds. */
function judge({ seconds, passed, failed, flaky, skipped, didNotRun }, max) {
  if (!(passed > 0)) stop('no test passed');
  if (failed + flaky + skipped + didNotRun > 0) {
    stop(`${failed} failed, ${flaky} repeated, ${skipped} skipped, ${didNotRun} did not run`);
  }
  if (seconds > max) stop(`${passed} tests took ${seconds} s, at most ${max} s`);
  console.log(`test:portal: ${passed} passed in ${seconds} s of ${max} s`);
}

async function suite() {
  const max = most();
  const { parseCounts } = await import('../../tools/accept/run.mjs');
  const began = Date.now();
  const r = spawnSync('pnpm', ['test:portal'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const seconds = Math.round((Date.now() - began) / 1000);
  const out = `${r.stdout}${r.stderr}`;
  console.log(out.trimEnd().split('\n').slice(-60).join('\n'));
  if (r.status !== 0) stop(`pnpm test:portal failed after ${seconds} s`);
  judge({ seconds, ...parseCounts(out) }, max);
}

function recorded() {
  const max = most();
  const entry = JSON.parse(read('docs/acceptance/suites.json')).find((e) => e.id === 'test:portal');
  if (!entry) stop('docs/acceptance/suites.json has no reading of test:portal');
  if (entry.result !== 'pass') stop(`the last reading of test:portal is "${entry.result}"`);
  judge({ seconds: entry.seconds, ...entry.counts }, max);
  const listed = JSON.parse(read('tools/accept/suites.json')).suites.find((e) => e.id === 'test:portal');
  if (listed?.minPassed !== entry.counts.passed) {
    stop(`tools/accept/suites.json has minPassed ${listed?.minPassed}, ${entry.counts.passed} passed`);
  }
}

function client() {
  const file = 'apps/client/dist/bundle-report.json';
  if (!existsSync(join(root, file))) stop(`${file} is missing: run pnpm bundle:report`);
  if (!existsSync(join(root, BASE))) stop(`${BASE} is missing: the track session measures main and writes it`);
  const { mainKb, commit } = JSON.parse(read(BASE));
  if (!(mainKb > 0)) stop(`${BASE} has no mainKb`);
  const relief = args[0] === 'relief';
  const held = git('merge-base', 'HEAD', 'origin/main');
  if (!held.startsWith(commit)) {
    const text = `${BASE} is of main ${commit}, this branch holds ${held.slice(0, 10)}`;
    if (relief) stop(text);
    console.log(`note: ${text}; the track session measures main anew`);
  }
  const { shellKb } = JSON.parse(read(file));
  const allowed = Math.min(LIMIT_KB, round(mainKb - RELIEF_KB + (relief ? 0 : OWN_KB)));
  if (!(shellKb <= allowed)) {
    stop(`the client's first load is ${shellKb} kB, at most ${allowed} kB (main ${mainKb} kB)`);
  }
  console.log(`client first load ${shellKb} kB of ${allowed} kB (main ${mainKb} kB)`);
}

function apart() {
  const from = git('merge-base', 'HEAD', 'origin/main');
  const touched = [
    ...git('diff', '--name-only', from, '--', 'e2e').split('\n'),
    ...git('ls-files', '--others', '--exclude-standard', '--', 'e2e').split('\n'),
  ].filter((f) => f.endsWith('.spec.ts') && !f.startsWith('e2e/portal/'));
  if (touched.length > 0) stop(`spec files added or changed outside e2e/portal/: ${touched.join(', ')}`);
}

function screens() {
  const folder = join(root, 'apps/portal/src');
  if (!existsSync(folder)) stop('apps/portal/src is missing');
  const bad = /['"](?:@erp\/(?:builder|blocks-staff|api-contract-admin|server-admin|server)\b|[^'"]*apps\/(?:client|admin)\/)/;
  const found = readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((f) => /\.tsx?$/.test(f))
    .filter((f) =>
      read(`apps/portal/src/${f}`)
        .split('\n')
        .some((l) => /\b(?:import|from)\b/.test(l) && bad.test(l)),
    );
  if (found.length > 0) stop(`forbidden imports in apps/portal/src: ${found.join(', ')}`);
}

function kpis() {
  const [step] = args;
  if (!/^TUI23S\d\d$/.test(step ?? '')) stop('needs a step id');
  const log = 'docs/KPI_LOG.md';
  const isOwn = (l) => /^\| [^|]+ \| (\S+) \| K[126] \|/.exec(l)?.[1] === step;
  const kept = read(log).split('\n').filter((l) => !isOwn(l));
  writeFileSync(join(root, log), kept.join('\n'));
  for (const id of ['k1', 'k2', 'k6']) {
    const began = Date.now();
    const r = spawnSync('pnpm', [`kpi:${id}`, '--gate'], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, K6_STEP: step },
    });
    const seconds = Math.round((Date.now() - began) / 1000);
    if (r.status !== 0) stop(`pnpm kpi:${id} --gate failed after ${seconds} s`);
    if (id === 'k6') continue; // writes its own row
    const { value, detail } = JSON.parse(read('autobuild/kpi.json'))[id.toUpperCase()];
    const row = `| ${new Date().toISOString().slice(0, 10)} | ${step} | ${id.toUpperCase()} | ${value}${id === 'k2' ? ' %' : ' leaks'} (${detail}) | target met; pnpm kpi:${id} --gate, ${seconds} s |`;
    writeFileSync(join(root, log), `${read(log).trimEnd()}\n${row}\n`);
  }
  const have = read(log).split('\n').filter(isOwn).length;
  if (have !== 3) stop(`${log} has ${have} of the 3 rows of ${step}`);
}

const commands = { both, tests, suite, recorded, lines, client, apart, screens, kpis };
if (!commands[cmd]) stop(`one of ${Object.keys(commands).join(', ')}`);
await commands[cmd]();
