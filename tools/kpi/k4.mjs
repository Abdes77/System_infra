// K4: failed requests and lost or doubled jobs during an upgrade. Runs the upgrade rehearsal (`pnpm rehearse:upgrade`,
// With `--gate` the command exits 1 when the target is missed; without it, it exits 0 once measured.
// tools/rehearse/upgrade.mjs), reads the line `K4_RESULT {...}` it prints, writes
// autobuild/kpi.json and a row of docs/KPI_LOG.md, and exits 0 whether or not the target is met.
// It exits 1 and records nothing when the rehearsal did not run to the end, printed no result or
// made fewer requests than the target asks for. Since T03S11 the rehearsal also runs the online
// steps under load on pre-T03 data; the reading names the rows `0300_record_versions` and
// `0301_record_links` wrote and misses the target when either wrote none.
import { spawn } from 'node:child_process';
import { logRow } from './k3.mjs';
import { isMain, record, repoRoot } from './lib.mjs';

export const MIN_REQUESTS = 5000;
const MARKER = 'K4_RESULT ';
/** The online steps the rehearsal runs under load on pre-T03 data (T03S11); each must write rows. */
export const ONLINE_STEPS = ['0300_record_versions', '0301_record_links'];

/**
 * The result line of the rehearsal's output, or null when there is none or it is incomplete (a
 * line without `jobs: { events, lost, twice }` is incomplete since T02AS19).
 */
export function parseResult(output) {
  const line = output.split('\n').find((l) => l.startsWith(MARKER));
  if (!line) return null;
  try {
    const r = JSON.parse(line.slice(MARKER.length));
    const jobs = r.jobs;
    const ok =
      Number.isInteger(r.failed) &&
      Number.isInteger(r.total) &&
      typeof r.oldSession === 'boolean' &&
      typeof jobs === 'object' &&
      jobs !== null &&
      Number.isInteger(jobs.events) &&
      Number.isInteger(jobs.lost) &&
      Number.isInteger(jobs.twice);
    return ok ? r : null;
  } catch {
    return null;
  }
}

/** The rows each step of `ONLINE_STEPS` wrote under load; 0 when the result does not say. */
export function onlineRowsOf(r) {
  const rows = r.online?.rows ?? {};
  return Object.fromEntries(
    ONLINE_STEPS.map((step) => [step, Number.isInteger(rows[step]) ? rows[step] : 0]),
  );
}

/**
 * The reading: the value is the number of failed requests; `pass` also needs the old session, no
 * job lost or run twice, and rows written by each online step of `ONLINE_STEPS`.
 */
export function k4Reading(r) {
  if (r.total < MIN_REQUESTS) {
    throw new Error(`the rehearsal made ${r.total} requests, fewer than ${MIN_REQUESTS}`);
  }
  const online = onlineRowsOf(r);
  const pass =
    r.failed === 0 &&
    r.oldSession === true &&
    r.jobs?.lost === 0 &&
    r.jobs?.twice === 0 &&
    Object.values(online).every((n) => n > 0);
  const builds = r.byBuild ? `; A ${r.byBuild.A ?? 0}, B ${r.byBuild.B ?? 0}` : '';
  const latency = r.latencyMs
    ? `; latency p50 ${r.latencyMs.p50} ms, p95 ${r.latencyMs.p95} ms`
    : '';
  const detail =
    `${r.failed} failed of ${r.total} requests (${r.rate ?? '?'}/s over ${r.seconds ?? '?'} s${builds}${latency}); ` +
    `old browser session ${r.oldSession ? 'kept working' : 'FAILED'} after the switch ` +
    '(edited a record, opened the deals board); migration under load, A drained ' +
    `${r.openOnAAtSwitch ?? '?'} open request(s) in ${r.drainMs ?? '?'} ms; ` +
    `jobs: ${r.jobs?.events ?? '?'} events counted, ${r.jobs?.lost ?? '?'} lost, ` +
    `${r.jobs?.twice ?? '?'} run twice; online steps under load: ` +
    Object.entries(online)
      .map(([step, n]) => `${step} ${n} rows`)
      .join(', ');
  return { value: r.failed, pass, detail };
}

export function measureK4(output) {
  const result = parseResult(output);
  if (!result) throw new Error('the rehearsal printed no K4_RESULT line');
  const reading = k4Reading(result);
  const { exitCode } = record('K4', reading);
  const date = new Date().toISOString().slice(0, 10);
  const note = process.env.K4_NOTE ? `; ${process.env.K4_NOTE}` : '';
  const online = Object.entries(onlineRowsOf(result))
    .map(([step, n]) => `${step} ${n} rows`)
    .join(', ');
  logRow(
    repoRoot,
    `| ${date} | ${process.env.K4_STEP || 'S083'} | K4 | ${result.failed} failed of ${result.total}; old session ${result.oldSession ? 'worked' : 'failed'}; jobs ${result.jobs.events} events, ${result.jobs.lost} lost, ${result.jobs.twice} twice; ${online} | ${reading.pass ? 'target met' : 'target missed'}; pnpm rehearse:upgrade${note} |`,
  );
  return { ...reading, exitCode };
}

/** Runs the rehearsal, passing its output through, and resolves to `{ status, output }`. */
function rehearse() {
  return new Promise((resolve) => {
    const child = spawn('pnpm', ['rehearse:upgrade'], {
      cwd: repoRoot,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
      process.stdout.write(chunk);
    });
    child.on('exit', (code) => resolve({ status: code ?? 1, output }));
  });
}

if (isMain(import.meta.url)) {
  const { status, output } = await rehearse();
  try {
    if (status !== 0) throw new Error(`\`pnpm rehearse:upgrade\` failed (${status})`);
    const r = measureK4(output);
    console.log(`K4: ${r.detail}; target ${r.pass ? 'met' : 'missed'}`);
    process.exitCode = r.exitCode;
  } catch (error) {
    console.error(`k4: ${error instanceof Error ? error.message : error}; no reading recorded`);
    process.exit(1);
  }
}
