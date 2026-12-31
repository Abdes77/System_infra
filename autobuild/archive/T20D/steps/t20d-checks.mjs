// Gate checks of track T20D (plan file: builders and reviewers read and run it, never edit it).
//   files <step id>              uncommitted changes stay inside the step's paths
//   report <step id> <label> ... the report has a line that starts with each label; with `Verify:` also in the review report,
//                                when the review left changes of product files, tests or tools
//   decisions <step id>          docs/DECISIONS.md, "## Final build, track T20D", has a line "- T20D: ... (<step id>)"
//   titles <file> <text> ...     the file holds each text
//   suite <suite id> <step id>   the suite through accept:run --strict. Stopped at its time limit, and only then: the
//                                same command once more, alone and to its end. It must pass whole; both readings go
//                                into docs/KPI_LOG.md and the step's report ("Missed on time: ...; complete run
//                                passed"). Any other failure fails. No limit changes, the suite's entry stays timed out
//                                A stopped run whose kept output shows a red case, or whose entry is not of this run, fails
//   floor <step id>              tools/accept/run.mjs --floor; a browser suite below it passes only when it was stopped at its
//                                limit and the step's report has its "Missed on time: <suite id>: ..." line
//   kp4 <step id>                KP4 by its three cases' exact names, from packages/server/test/portal/links.test.ts: reading, log row
//   k3 <step id>                 pnpm kpi:k3 for the record, then this tree against the start of the track
//   start <k5|k6|k7> <step id>   the reading (its own target, --gate) against the value the start committed
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { floor, parseCounts } from '../../tools/accept/run.mjs';
import { logRow } from '../../tools/kpi/k3.mjs';
import { readKpi, writeReading } from '../../tools/kpi/lib.mjs';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..', '..'));
const [cmd, ...args] = process.argv.slice(2);
const bad = [];
const read = (f) => (existsSync(f) ? readFileSync(f, 'utf8') : '');
const git = (...a) => spawnSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
const today = () => new Date().toISOString().slice(0, 10);

const PORTAL = 'packages/server/src/portal/';
const ISOLATION = ['packages/server/test/isolation/', 'packages/server/test/isolation-inputs/', 'tools/kpi/test/k1.test.ts'];
// A path that ends in "/" is a folder, any other one a file.
const ALLOWED = {
  T20DS01: ['packages/db/migrations/tenant/2001_portal_links.sql', 'packages/db/src/schema/tenant.ts', 'packages/db/src/tenant-tables.ts', 'packages/db/test/', 'packages/server/test/isolation/', 'packages/server-admin/test/', 'tools/kpi/test/k1.test.ts'],
  T20DS02a: ['packages/permissions/src/portal.ts', 'packages/permissions/src/index.ts', 'packages/permissions/test/', 'docs/design/part-20.md'],
  T20DS02b: ['packages/config/src/server/', 'packages/config/test/server/', 'docs/contracts/permissions.md', 'tools/contract-frozen.json', 'docs/design/part-20.md'],
  T20DS03a: ['packages/config/src/features.ts', 'packages/config/src/portal.ts', 'packages/config/src/index.ts', 'packages/config/test/', 'packages/api-contract/src/contract/', 'packages/api-contract/test/', 'packages/server/src/procedures/', 'packages/server/src/testing.ts', 'packages/server/test/', 'tools/kpi/test/k1.test.ts', 'docs/design/part-20.md', 'autobuild/UI_DEFERRED.md'],
  T20DS03b: ['packages/api-contract/src/contract/', 'packages/api-contract/test/', 'packages/server/src/procedures/portal-links.ts', 'packages/server/src/procedures/limits.ts', 'packages/server/src/procedures/members.ts', 'packages/server/src/auth/left-roles.ts', 'packages/server/src/sso/membership.ts', 'packages/server/test/', 'tools/kpi/test/k1.test.ts', 'docs/design/part-20.md'],
  T20DS04a: [`${PORTAL}rate.ts`, `${PORTAL}state.ts`, 'packages/server/src/limits/rate.ts', 'packages/config/src/fair-use.ts', 'packages/config/test/', 'packages/server/test/portal/', 'packages/server/test/limits/', 'docs/design/part-20.md'],
  T20DS04b: [PORTAL, 'packages/api-contract/src/portal/', 'packages/api-contract/test/', 'packages/server/src/testing.ts', 'packages/server/test/', 'tools/kpi/test/k1.test.ts', 'docs/contracts/permissions.md', 'tools/contract-frozen.json', 'docs/design/part-20.md'],
  T20DS04c: [PORTAL, 'packages/config/src/server/portal-link.ts', 'packages/config/test/server/', 'packages/server/test/', 'packages/api-contract/test/', 'docs/design/part-20.md'],
  T20DS04d: [PORTAL, 'packages/config/src/link-config.ts', 'packages/config/src/resolve.ts', 'packages/config/src/server/portal-link.ts', 'packages/config/test/', 'packages/blocks/test/', 'packages/api-contract/test/', 'packages/server/test/', 'docs/contracts/permissions.md', 'tools/contract-frozen.json', 'docs/design/part-20.md'],
  T20DS05: [PORTAL, 'packages/server/src/limits/rate.ts', 'packages/server/src/auth/left-roles.ts', 'packages/server/src/sso/membership.ts', 'packages/permissions/src/portal.ts', 'packages/permissions/test/', 'packages/config/src/server/', 'packages/config/src/link-config.ts', 'packages/config/test/', 'packages/blocks/test/link-config.test.ts', 'packages/api-contract/test/link-config.test.ts', 'packages/server/src/procedures/portal-links.ts', 'packages/server/test/', 'packages/db/test/', 'docs/design/part-20.md', 'docs/THREAT_MODEL.md', 'docs/BUILD_REPORT.md', 'docs/security/', ...ISOLATION],
  T20DS06: ['docs/acceptance/'],
  T20DS07: ['docs/ARCHITECTURE.md', 'docs/THREAT_MODEL.md', 'docs/HUMAN_TODO.md', 'docs/RUNBOOK.md', 'docs/BUILD_REPORT.md', 'autobuild/FINDINGS.md', 'packages/api-contract/test/contract.test.ts'],
};
const ALWAYS = ['docs/DECISIONS.md', 'docs/KPI_LOG.md', 'autobuild/reports/', 'autobuild/state.json', 'autobuild/kpi.json', 'autobuild/failed/'];
/** The step, or the one a rescue step (T20DS01a) replaces. */
function stepOf(id = '') {
  const s = ALLOWED[id] ? id : id.replace(/[a-z]$/, '');
  if (!ALLOWED[s]) {
    console.error(`t20d-checks: no step "${id}"`);
    process.exit(2);
  }
  return s;
}
const reportFile = (id) => `autobuild/reports/${id}.md`;

function files() {
  const ok = [...ALWAYS, ...ALLOWED[stepOf(args[0])]];
  const changed = git('status', '--porcelain', '-uall', '--no-renames', '-z').split('\0').filter(Boolean).map((l) => l.slice(3));
  for (const f of changed) if (!ok.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p))) bad.push(`${f} is outside this step's paths`);
  return `${changed.length} changed files`;
}

function report() {
  const [id, ...labels] = args;
  stepOf(id);
  const lines = read(reportFile(id)).split('\n').map((l) => l.replace(/^[-*] /, ''));
  for (const l of labels) if (!lines.some((x) => x.startsWith(l))) bad.push(`${reportFile(id)}: no line that starts with "${l}"`);
  if (labels.includes('Verify:')) {
    const verified = (file) => read(file).split('\n').some((l) => /^([-*] )?Verify: exit 0 in \d+(\.\d+)? s\b/.test(l));
    const need = (file) => verified(file) || bad.push(`${file}: no line "Verify: exit 0 in <s> s" of a full pnpm verify`);
    need(reportFile(id));
    // The build is committed when its review starts, so what is uncommitted in the review's gate is the reviewer's.
    const phase = JSON.parse(read('autobuild/state.json') || '{}').current?.phase;
    if (phase === 'review' && git('status', '--porcelain', '-uall', '--', 'packages', 'apps', 'tools').trim() !== '') need(reportFile(`${id}.review`));
  }
  return `${labels.length} labels`;
}

function decisions() {
  stepOf(args[0]);
  const text = read('docs/DECISIONS.md');
  const at = text.indexOf('\n## Final build, track T20D');
  if (at < 0 || !text.slice(at).split('\n').some((l) => l.startsWith('- T20D: ') && l.includes(`(${args[0]})`))) bad.push(`docs/DECISIONS.md, section "Final build, track T20D": no line "- T20D: ... (${args[0]})"`);
  return 'decisions';
}

function titles() {
  const [file, ...wanted] = args;
  const text = read(file);
  for (const w of wanted) if (!text.includes(w)) bad.push(`${file} lacks "${w}"`);
  return `${wanted.length} texts`;
}

/** Runs a command to its end, prints its last lines and returns { ok, seconds, out }. */
function run(command, argv) {
  const t0 = Date.now();
  const r = spawnSync(command, argv, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const seconds = Math.round((Date.now() - t0) / 1000);
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  console.log(`$ ${command} ${argv.join(' ')} -> ${r.status} in ${seconds} s\n${out.split('\n').slice(-25).join('\n')}`);
  return { ok: r.status === 0, seconds, out };
}

/** A failed case as Playwright, Vitest and the KPI commands print it. The self-test of K1 plants leaks, so its cases fail by design. */
const redIn = (name) => (name === 'kpi:k1:selftest' ? /k1-selftest failed/ : /[✘×]|\bFAIL\b|\b[1-9]\d* failed\b|K1 failed case/);

function suite() {
  const [name, id] = args;
  stepOf(id);
  const def = JSON.parse(read('tools/accept/suites.json')).suites.find((s) => s.id === name);
  if (!def) return bad.push(`tools/accept/suites.json has no suite "${name}"`);
  const t0 = Date.now();
  if (run('pnpm', ['accept:run', '--only', name, '--strict']).ok) return `suite ${name} passed`;
  const entry = JSON.parse(read('docs/acceptance/suites.json')).find((e) => e.id === name);
  if (entry?.timedOut !== true || !(Date.parse(entry.at) >= t0)) return bad.push(`the suite ${name} failed, and not on time`);
  if (redIn(name).test(entry.tail ?? '')) return bad.push(`the suite ${name} was stopped at its limit with a red case in its output`);
  const [command, ...rest] = def.command.split(' ');
  const whole = run(command, def.kpi ? [...rest, '--gate'] : rest);
  const counts = parseCounts(whole.out);
  const short = def.minPassed && (counts.passed < def.minPassed || counts.failed + counts.flaky + counts.skipped + counts.didNotRun > 0);
  if (!whole.ok || short) return bad.push(`the suite ${name} stopped at its limit, and its complete run alone does not pass`);
  const both = `${name}: stopped at its limit of ${def.timeout} s; complete run passed alone in ${whole.seconds} s`;
  logRow(process.cwd(), `| ${today()} | ${id} | ${def.kpi ?? name} | ${both} | missed on time, complete run passed; no limit raised |`);
  appendFileSync(reportFile(id), `\nMissed on time: ${both} (missed on time, complete run passed)\n`);
  return both;
}

const KP4 = [
  'KP4 an expired link is refused at the first request after',
  'KP4 revoked: refused at the next request in every app',
  'KP4 no tenant row changes on any link request',
];

function kp4() {
  const id = args[0];
  stepOf(id);
  const r = run('pnpm', ['test', 'packages/server/test/portal/links.test.ts', '--reporter=verbose']);
  const lines = r.out.split('\n').filter((l) => l.includes('✓'));
  const missing = KP4.filter((name) => !lines.some((l) => l.includes(name)));
  const pass = r.ok && missing.length === 0;
  if (!pass) bad.push(`KP4: file ${r.ok ? 'green' : 'red'}; no passed case ${missing.map((m) => `"${m}"`).join(', ') || '(none missing)'}`);
  const passed = KP4.length - missing.length;
  writeReading('KP4', { value: pass ? 0 : null, target: '0 requests answered after expiry or revocation, 0 writes', pass, detail: `${passed} KP4 cases of packages/server/test/portal/links.test.ts` });
  logRow(process.cwd(), `| ${today()} | ${id} | KP4 | ${pass ? '0 answers after the end of a link, 0 writes' : 'no reading'} | target ${pass ? 'met' : 'missed'}; ${passed} cases, packages/server/test/portal/links.test.ts |`);
  return `KP4 met, ${passed} cases`;
}

function floors() {
  const id = args[0];
  stepOf(id);
  const entries = JSON.parse(read('docs/acceptance/suites.json'));
  const text = read(reportFile(id));
  const excused = [];
  for (const line of floor()) {
    const e = entries.find((x) => line.startsWith(`${x.id}: `));
    if (e?.timedOut === true && text.includes(`\nMissed on time: ${e.id}: `)) excused.push(e.id);
    else bad.push(line);
  }
  return excused.length ? `missed on time, complete run passed: ${excused.join(', ')}` : 'every browser suite at its floor';
}

/** The parent of the plan commit: the start of the track, with the readings of K5 to K7 taken on it. */
function start() {
  // The readings taken right after the merge of main (autobuild/PLAN_REVIEW.md, "The start the KPIs are compared with").
  const base = git('log', '-1', '--format=%H', '--grep=^T20D: K5, K6 and K7 after the merge of main').trim();
  if (!base) bad.push('the commit with the readings of the start was not found (git fetch --unshallow origin)');
  return base || null;
}

/** The commit of main this branch is built on: it holds no code of this track. */
function mainBase() {
  const base = git('merge-base', 'HEAD', 'origin/main').trim();
  if (!base) bad.push('the merge base with origin/main was not found (git fetch origin main)');
  return base || null;
}

function k3() {
  stepOf(args[0]);
  const base = mainBase();
  if (!base) return '';
  // Without --gate the command fails only without a reading. The machine misses the absolute time of the grouped total
  // (docs/KPI_LOG.md, T20C), so the gate is the comparison with the start, in turn on this machine.
  if (!run('pnpm', ['kpi:k3']).ok) return bad.push('pnpm kpi:k3 gave no reading');
  if (!run('node', ['tools/kpi/k3-compare.mjs', '--base', base, '--rounds', '3']).ok) bad.push('K3 is worse than at the start, or could not be compared');
  const k = readKpi().K3;
  return `K3 ${k?.pass ? 'met' : 'MISSED its absolute target (recorded so)'}: ${k?.detail}; not worse than ${base.slice(0, 8)}`;
}

function against() {
  const [name, id] = args;
  stepOf(id);
  const base = start();
  if (!base) return '';
  const K = String(name).toUpperCase();
  const before = JSON.parse(git('show', `${base}:autobuild/kpi.json`))[K]?.value;
  if (!run('pnpm', [`kpi:${name}`, '--gate']).ok) return bad.push(`pnpm kpi:${name} --gate failed`);
  const now = readKpi()[K]?.value;
  // K5 is one time reading: the noise T20C allowed. K6: the size of the client shell; its time has its own target.
  const ok = { K5: () => now <= before * 1.5 + 1, K6: () => now.shellKb <= before.shellKb + 0.5, K7: () => now >= before }[K];
  if (!ok?.()) bad.push(`${K} is worse than at the start: ${JSON.stringify(before)} -> ${JSON.stringify(now)}`);
  return `${K} ${JSON.stringify(before)} -> ${JSON.stringify(now)}`;
}

const commands = { files, report, decisions, titles, suite, floor: floors, kp4, k3, start: against };
if (!commands[cmd]) {
  console.error(`usage: node autobuild/steps/t20d-checks.mjs ${Object.keys(commands).join('|')}`);
  process.exit(2);
}
const done = commands[cmd]();
if (bad.length) {
  console.error(`t20d-checks ${cmd}: ${bad.length} problem(s)\n${bad.slice(0, 40).map((b) => `  ${b}`).join('\n')}`);
  process.exit(1);
}
console.log(`t20d-checks ${cmd}: ok, ${done}`);
