// One suite of the acceptance, run once by its own command to its end, with the whole output kept
// (TAS12). `node autobuild/checks/accept-suite.mjs <suite id> <commit> <folder>` prints one line and exits
// 0 for `pass in <s> s` and `missed on time …`, 1 for `fail …`. The command, the time limit and the floor
// are those of tools/accept/suites.json in that commit; the judgement is `resultOf` of
// tools/accept/run.mjs: every test counts that failed, was flaky, was skipped or did not run. The limit of a suite is
// not raised: a run that needs longer is never written down as passed.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [id, commit, folder] = process.argv.slice(2);
const root = process.cwd();
const { parseCounts, resultOf } = await import(pathToFileURL(join(root, 'tools/accept/run.mjs')));
/** Only so that a command that hangs ends. No suite needs a third of it. */
const HANGS = 4 * 3600;

const list = spawnSync('git', ['show', `${commit}:tools/accept/suites.json`], { encoding: 'utf8' });
const suite = JSON.parse(list.stdout).suites.find((s) => s.id === id);
const command = suite.command + (suite.kpi && !/--gate\b/.test(suite.command) ? ' --gate' : '');
const log = join(folder, `${id.replaceAll(':', '-')}.log`);

const KPI = 'autobuild/kpi.json';
const started = Date.now();
const out = openSync(log, 'w');
const child = spawn('bash', ['-c', command], { stdio: ['ignore', out, out] });
let hangs = false;
const timer = setTimeout(() => {
  hangs = true;
  child.kill('SIGTERM');
}, HANGS * 1000);
const exitCode = await new Promise((done) => child.on('close', (code) => done(code ?? 1)));
clearTimeout(timer);
closeSync(out);
const seconds = Math.round((Date.now() - started) / 1000);

// A reading counts only when this run wrote it.
const isFresh = suite.kpi && existsSync(KPI) && statSync(KPI).mtimeMs >= started;
const reading = isFresh ? JSON.parse(readFileSync(KPI, 'utf8'))[suite.kpi] : undefined;
const kept = join(folder, `${suite.kpi}.json`);
if (suite.kpi) rmSync(kept, { force: true });
if (reading) writeFileSync(kept, JSON.stringify(reading));
const { result, note } = resultOf({
  exitCode,
  kpi: suite.kpi,
  reading,
  minPassed: suite.minPassed,
  counts: suite.minPassed === undefined ? undefined : parseCounts(readFileSync(log, 'utf8')),
});
if (result !== 'pass') {
  const why = [hangs ? 'it hung' : `exit ${exitCode}`, result === 'missed' && 'the KPI misses its target', note];
  console.log(`fail in ${seconds} s: ${why.filter(Boolean).join('; ')}`);
  process.exit(1);
}
const more = reading ? `; ${suite.kpi} ${reading.value}, ${reading.detail}` : '';
console.log(
  seconds > suite.timeout
    ? `missed on time: complete run without a failure in ${seconds} s, over its limit of ${suite.timeout} s${more}`
    : `pass in ${seconds} s${more}`,
);
