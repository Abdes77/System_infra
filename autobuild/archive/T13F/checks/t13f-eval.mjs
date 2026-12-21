// Track T13F, planner's check of the evaluation cases of the AI step (T13FS03; design part 13,
// 2.20 and 2.33; Q13.87). Run with `node autobuild/checks/t13f-eval.mjs` after
// `pg_ctlcluster 16 main start`. Reads every case of
// packages/server/test/ai-eval/cases/workflow-step/, requires at least 4 quality cases with a
// `choice` output, 2 with `text`, 1 with `number` and 1 injection case with a `choice` output,
// each with an id `workflow.step.<name>` and task `workflow.step`; then runs
// packages/server/test/ai-eval/eval.test.ts once and requires one passed test per case, titled
// `[<kind>] <case id>`, and no failed or skipped test. Not product code; builders never edit it.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const bad = [];
const ok = (cond, message) => {
  if (!cond) bad.push(message);
};
const dir = 'packages/server/test/ai-eval/cases/workflow-step';

let files = [];
try {
  files = readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
} catch {
  bad.push(`${dir} does not exist`);
}
const cases = [];
for (const file of files) {
  let c;
  try {
    c = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  } catch (e) {
    bad.push(`${file}: not JSON (${e.message})`);
    continue;
  }
  ok(/^workflow\.step\.[a-z0-9-]+$/.test(String(c.id)), `${file}: id "${c.id}" is not workflow.step.<name>`);
  ok(c.task === 'workflow.step', `${file}: task is "${c.task}", not workflow.step`);
  ok(['quality', 'injection'].includes(c.kind), `${file}: kind "${c.kind}" is not quality or injection`);
  ok(
    ['choice', 'text', 'number'].includes(c.output?.kind),
    `${file}: output.kind "${c.output?.kind}" is not choice, text or number`,
  );
  cases.push(c);
}
const count = (kind, output) => cases.filter((c) => c.kind === kind && c.output?.kind === output).length;
ok(count('quality', 'choice') >= 4, `${count('quality', 'choice')} quality choice cases, at least 4 required`);
ok(count('quality', 'text') >= 2, `${count('quality', 'text')} quality text cases, at least 2 required`);
ok(count('quality', 'number') >= 1, `${count('quality', 'number')} quality number cases, at least 1 required`);
ok(count('injection', 'choice') >= 1, `${count('injection', 'choice')} injection choice cases, at least 1 required`);
ok(new Set(cases.map((c) => c.id)).size === cases.length, 'two cases share an id');

if (cases.length > 0) {
  const tmp = mkdtempSync(join(tmpdir(), 't13f-eval-'));
  const out = join(tmp, 'report.json');
  try {
    const run = spawnSync(
      'pnpm',
      ['test', 'packages/server/test/ai-eval/eval.test.ts', '--reporter=json', `--outputFile=${out}`],
      { stdio: ['ignore', 'ignore', 'inherit'], timeout: 600_000 },
    );
    let report = null;
    try {
      report = JSON.parse(readFileSync(out, 'utf8'));
    } catch {
      bad.push(`eval.test.ts gave no report (exit ${run.status})`);
    }
    if (report) {
      const tests = (report.testResults ?? []).flatMap((f) => f.assertionResults ?? []);
      for (const t of tests) {
        ok(t.status === 'passed', `eval.test.ts: "${t.title}" is ${t.status}`);
      }
      for (const c of cases) {
        const title = `[${c.kind}] ${c.id}`;
        ok(
          tests.some((t) => t.title === title && t.status === 'passed'),
          `eval.test.ts has no passed test titled "${title}"`,
        );
      }
      ok(
        (report.testResults ?? []).every((f) => f.status !== 'failed' || (f.assertionResults ?? []).length > 0),
        'a test file of eval.test.ts failed to load',
      );
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (bad.length) {
  console.error(`t13f-eval: ${bad.length} problem(s)`);
  for (const m of bad) console.error(`- ${m}`);
  process.exit(1);
}
console.log(`t13f-eval: ok (${cases.length} workflow-step cases)`);
