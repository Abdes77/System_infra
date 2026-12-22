// Checks of track T09E for the gate (autobuild/plan.json). Builders may run them; no step edits them.
//
//   report <step> [label ...]      a DECISIONS line of the step, and each label at the start of a
//                                  line of its report
//   review-verify <step>           a reviewer who changed code ran a full verify again, after the last
//                                  change: a line that is not the builder's and ends the log (D1, E8)
//   lines <regex ...> -- <cmd>     runs the command, keeps its exit code, and requires every pattern
//                                  in its output; `extraCalls` may not exceed `crashes`
//   suite <id> -- <unlimited cmd>  the suite through `pnpm accept:run --strict` under its own limit;
//                                  a run stopped by the limit is made once more; stopped again, it
//                                  stays recorded as a time-out and the command runs without the
//                                  limit, both written to .tmp/t09e-readings.txt. Never a pass of
//                                  the suite: the output and the file say TIMED OUT.
//   limits                         suites.json against the plan commit: only the three named suites
//                                  lowered, nothing raised, dropped or changed, `webhooks` added,
//                                  each new limit at least 60 s and 1.5 times its measured seconds
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';

const [mode, ...args] = process.argv.slice(2);
const fail = (why) => {
  console.error(`t09e-checks ${mode}: ${why}`);
  process.exit(1);
};
const text = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const git = (...a) => {
  const r = spawnSync('git', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
  if (r.status !== 0) fail(`git ${a.join(' ')}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};
const RESULTS = 'docs/acceptance/suites.json';
const resultOf = (id) => json(RESULTS).find((r) => r.id === id);

/** Runs a shell command, showing its output; resolves its exit code and output. */
function run(command) {
  const r = spawnSync('bash', ['-c', `set -o pipefail; { ${command}\n} 2>&1 | tee >(cat >&2)`], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 256 << 20,
  });
  return { code: r.status ?? 1, out: (r.stdout ?? '').replace(/\u001b\[[0-9;]*m/g, '') };
}

if (mode === 'report') {
  const [id, ...labels] = args;
  if (!new RegExp(`^- ${id}:`, 'm').test(text('docs/DECISIONS.md'))) fail(`docs/DECISIONS.md has no line "- ${id}:"`);
  const report = text(`autobuild/reports/${id}.md`);
  const missing = labels.filter((l) => !report.split('\n').some((line) => line.replace(/^[-*\s`]+/, '').startsWith(l)));
  if (missing.length > 0) fail(`the report lacks: ${missing.join(' ')}`);
} else if (mode === 'review-verify') {
  const file = `autobuild/reports/${args[0]}.review.md`;
  const changed = git('-c', 'core.quotePath=false', 'status', '--porcelain', '-uall', '--no-renames', '--', 'packages', 'tools', 'apps')
    .split('\n').filter(Boolean).map((l) => l.replace(/^\s*\S+\s+/, '').replace(/^"|"$/g, ''));
  if (existsSync(file) && changed.length > 0) {
    const all = (t) => (t.match(/^Verify: exit 0 in [0-9.]+ s/gm) ?? []);
    const built = all(text(`autobuild/reports/${args[0]}.md`));
    const own = all(text(file)).filter((l) => !built.includes(l));
    if (own.length === 0)
      fail(`the review changed code, and ${file} has no line "Verify: exit 0 in <s> s" of its own (the builder's line does not count)`);
    const log = '.tmp/verify-own.log';
    const last = text(log).trimEnd().split('\n').at(-1);
    if (!own.includes(last)) fail(`the last line of ${log} is not the review's line but "${last}"`);
    // The run began <s> seconds before the log's last line: a file changed since was not verified.
    const began = statSync(log).mtimeMs - Number(last.match(/in ([0-9.]+) s/)[1]) * 1000 - 1000;
    const later = changed.filter((f) => existsSync(f) && statSync(f).mtimeMs > began);
    if (later.length > 0) fail(`changed after that verify began: ${later.join(' ')}`);
  }
} else if (mode === 'lines') {
  const cut = args.indexOf('--');
  const { code, out } = run(args.slice(cut + 1).join(' '));
  if (code !== 0) process.exit(code);
  for (const p of args.slice(0, cut)) if (!new RegExp(p, 'm').test(out)) fail(`the output has no line matching ${p}`);
  const kc4 = out.match(/KC4 rows=\d+ extraCalls=(\d+) crashes=(\d+)/);
  if (kc4 && Number(kc4[1]) > Number(kc4[2])) fail(`more extra calls (${kc4[1]}) than crashes (${kc4[2]})`);
} else if (mode === 'suite') {
  const cut = args.indexOf('--');
  const id = args[0];
  const unlimited = args.slice(cut + 1).join(' ');
  const note = (line) => {
    console.log(line);
    mkdirSync('.tmp', { recursive: true });
    appendFileSync('.tmp/t09e-readings.txt', `${new Date().toISOString()} ${line}\n`);
  };
  let done = false;
  for (let i = 1; i <= 2 && !done; i++) {
    const { code } = run(`pnpm accept:run --only ${id} --strict`);
    const r = resultOf(id);
    if (code === 0) {
      note(`${id}: ${r.result} in ${r.seconds} s, under its limit (run ${i})`);
      done = true;
    } else if (!r?.timedOut) fail(`${id} failed, and not by its limit`);
  }
  if (!done) {
    const started = Date.now();
    const { code } = run(unlimited);
    const s = Math.round((Date.now() - started) / 1000);
    note(`${id}: TIMED OUT twice at its suite limit; "${unlimited}" without the limit: exit ${code} in ${s} s. The suite is not recorded as passed.`);
    if (code !== 0) process.exit(code);
  }
} else if (mode === 'limits') {
  const LOWERED = [
    'S098:test-packages/blocks/test/print',
    'S097:test:contract-packages/db/test/contract/client-role.test.ts',
    'S096:test-packages/blocks/test/chat',
  ];
  const base = git('log', '--reverse', '--format=%H', '--grep=^autobuild: plan for erp-final-T09E').split('\n')[0] || 'HEAD';
  const was = JSON.parse(git('show', `${base}:tools/accept/suites.json`)).suites;
  const now = json('tools/accept/suites.json').suites;
  const bad = [];
  const changed = [];
  for (const old of was) {
    const s = now.find((x) => x.id === old.id);
    if (!s) bad.push(`${old.id} dropped`);
    else {
      const { timeout: a, ...restA } = old;
      const { timeout: b, ...restB } = s;
      if (JSON.stringify(restA) !== JSON.stringify(restB)) bad.push(`${old.id} changed beyond its limit`);
      if (b > a) bad.push(`${old.id} limit raised`);
      if (b < a) {
        if (LOWERED.includes(old.id)) changed.push(s);
        else bad.push(`${old.id} may not be lowered`);
      }
    }
  }
  const added = now.filter((s) => !was.some((o) => o.id === s.id));
  if (added.length !== 1 || added[0].id !== 'webhooks') bad.push('exactly one suite, webhooks, is added');
  if (bad.length > 0) fail(bad.join('; '));
  for (const s of [...changed, ...added]) {
    if (run(`pnpm accept:run --only '${s.id}' --strict`).code !== 0) fail(`${s.id} does not pass under its new limit of ${s.timeout} s`);
    const { seconds } = resultOf(s.id);
    console.log(`${s.id}: ${seconds} s, limit ${s.timeout} s`);
    if (s.timeout < 60 || s.timeout < 1.5 * seconds) fail(`${s.id}: the limit must be at least 60 s and 1.5 times ${seconds} s`);
  }
} else fail('unknown command');
