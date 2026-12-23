// Checks of the plan of track TUI09, used by the gates in autobuild/plan.json. No builder edits it.
//   node autobuild/steps/tui09-checks.mjs verified <step id>
//       .tmp/<step>-verify.log ends "exit 0 in <n> s" and the report says "Verify: exit 0 in <n> s". Otherwise
//       only the reds autobuild/specs/TUI09/ORDERS.md names may have failed: the tests ran to their end, every
//       failed file is in KNOWN, the report says "Verify: exit <c> in <n> s, known reds only" and has a
//       line "Alone: <file> exit 0" for each.
//   node autobuild/steps/tui09-checks.mjs seconds <suite id> <max seconds>
//       docs/acceptance/suites.json: the suite passed, its reading is at most that long.
//   node autobuild/steps/tui09-checks.mjs shots
//       every picture of SHOTS exists in autobuild/reports/TUI09-screens/ at desktop and phone width, small.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...args] = process.argv.slice(2);
const read = (rel) => readFileSync(join(root, rel), 'utf8');
const stop = (m) => {
  console.error(`tui09-checks ${cmd ?? ''}: ${m}`);
  process.exit(1);
};

/** Files with a red that is not this track's (ORDERS, "Loaded runs are slow today"). */
const KNOWN = [
  /^packages\/server\/test\/inbox\/send\/window\.test\.ts$/,
  /^packages\/server\/test\/inbox\/ai\/kpi\.test\.ts$/,
  /^packages\/ads-wire-tiktok\/test\/[^ ]+\.test\.ts$/,
  /^packages\/runtime\/test\/feed\.test\.ts$/,
  /^packages\/permissions\/test\/matrix\/scopes\.test\.ts$/,
];

/** The pictures of QU09.23: `<name>-desktop.*` and `<name>-phone.*`. */
const SHOTS = [
  'timeline', 'timeline-empty', 'timeline-error', 'timeline-mention', 'timeline-delete',
  'deal-latest-activity', 'log-a-call', 'interaction', 'quotes', 'quotes-empty', 'quote', 'quote-viewer',
  'quote-line', 'quote-new', 'print-progress', 'calendar', 'calendar-agenda', 'form-required', 'detail',
];

function verified() {
  const [id] = args;
  if (!/^TUI09S\d\d[a-z]?$/.test(id ?? '')) stop('usage: verified <step id>');
  const logFile = `.tmp/${id}-verify.log`;
  if (!existsSync(join(root, logFile))) stop(`${logFile} is missing: run the full pnpm verify as the gate note says`);
  const log = read(logFile).replace(/\u001b\[[0-9;]*m/g, '').trimEnd();
  const last = /^exit (\d+) in (\d+) s$/.exec(log.split('\n').pop());
  if (!last) stop(`the last line of ${logFile} is not "exit <code> in <n> s"`);
  const reportFile = `autobuild/reports/${id}.md`;
  const report = existsSync(join(root, reportFile)) ? read(reportFile).split('\n') : [];
  const [, code, seconds] = last;
  if (code === '0') {
    if (!report.includes(`Verify: exit 0 in ${seconds} s`)) stop(`${reportFile} lacks "Verify: exit 0 in ${seconds} s"`);
    return `full pnpm verify exited 0 in ${seconds} s`;
  }
  if (!/^\s*Test Files\s+\d+ failed/m.test(log)) stop('verify failed and the tests did not run to their end');
  const failed = new Set([...log.matchAll(/^\s*FAIL\s+(?:\|[^|]*\|\s+)?([^\s>]+)/gm)].map((m) => m[1]));
  if (failed.size === 0) stop('verify failed and no FAIL line names a file');
  for (const f of failed) {
    if (!KNOWN.some((k) => k.test(f))) stop(`${f} failed and is not a known red`);
    if (!report.includes(`Alone: ${f} exit 0`)) stop(`${reportFile} lacks "Alone: ${f} exit 0"`);
  }
  const line = `Verify: exit ${code} in ${seconds} s, known reds only`;
  if (!report.includes(line)) stop(`${reportFile} lacks "${line}"`);
  return `known reds only: ${[...failed].join(', ')}`;
}

function seconds() {
  const [id, max] = args;
  const suite = JSON.parse(read('docs/acceptance/suites.json')).find((s) => s.id === id);
  if (suite?.result !== 'pass') stop(`${id} has no passing reading`);
  if (!(suite.seconds <= Number(max))) stop(`${id} took ${suite.seconds} s, at most ${max}`);
  return `${id} ${suite.seconds} s`;
}

function shots() {
  const dir = 'autobuild/reports/TUI09-screens';
  if (!existsSync(join(root, dir))) stop(`${dir} is missing`);
  const files = readdirSync(join(root, dir)).filter((f) => /\.(png|jpe?g|webp)$/.test(f));
  const missing = SHOTS.flatMap((n) => [`${n}-desktop`, `${n}-phone`]).filter(
    (n) => !files.some((f) => f.replace(/\.[a-z]+$/, '') === n),
  );
  if (missing.length) stop(`missing: ${missing.join(', ')}`);
  let sum = 0;
  for (const f of files) {
    const { size } = statSync(join(root, dir, f));
    if (size < 3000) stop(`${f} is nearly empty`);
    if (size > 200_000) stop(`${f} is over 200 kB`);
    sum += size;
  }
  if (sum > 5_000_000) stop('the pictures are over 5 MB together');
  return `${files.length} pictures, ${Math.round(sum / 1000)} kB`;
}

const run = { verified, seconds, shots }[cmd];
if (!run) stop('usage: verified | seconds | shots');
console.log(`tui09-checks ${cmd}: ${run()}`);
