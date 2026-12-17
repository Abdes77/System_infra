// Track T13C, check of T13CS06: live runs and reports (design part 13, 2.20, 4.2; Q13.31). Plain
// node; needs the local database (the CLI seeds its evaluation world).
// 1. `--live` without ANTHROPIC_API_KEY exits 2 with one line naming the variable.
// 2. A stand-in run without --live exits 0 and writes no report.
// 3. The test switch `--stand-in-report` writes a report of the documented shape to `--out`,
//    over the full matrix (2 models x 2 efforts x 2 repeats); `--cases` narrows the run.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const bad = [];
const ok = (c, m) => {
  if (!c) bad.push(m);
};
const env = { ...process.env };
for (const name of Object.keys(env)) if (/^(ANTHROPIC_API_KEY|AI_MODEL|AI_TASK_OVERRIDES|AI_FALLBACK_MODEL)$/.test(name)) delete env[name];
const cli = (args) => spawnSync('node', ['tools/ai-eval/run.mjs', ...args], { env, encoding: 'utf8', timeout: 540_000 });

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
ok(pkg.scripts?.['ai:eval'] === 'node tools/ai-eval/run.mjs', `package.json script ai:eval is ${JSON.stringify(pkg.scripts?.['ai:eval'])}`);

let r = cli(['--task', 'chat', '--live']);
const lines = `${r.stdout}${r.stderr}`.trim().split('\n').filter(Boolean);
ok(r.status === 2, `--live without a key exits ${r.status}, expected 2`);
ok(lines.length === 1 && lines[0].includes('ANTHROPIC_API_KEY'), `--live without a key must print one line naming ANTHROPIC_API_KEY, got: ${lines.join(' | ').slice(0, 300)}`);

const reportsBefore = existsSync('docs/ai-eval') ? readdirSync('docs/ai-eval').sort().join(',') : '';
r = cli(['--task', 'chat']);
ok(r.status === 0, `a stand-in run exits ${r.status}: ${`${r.stdout}${r.stderr}`.slice(-400)}`);
const reportsAfter = existsSync('docs/ai-eval') ? readdirSync('docs/ai-eval').sort().join(',') : '';
ok(reportsBefore === reportsAfter, 'a stand-in run without --live wrote into docs/ai-eval');

const out = mkdtempSync(join(tmpdir(), 't13c-report-'));
r = cli(['--task', 'chat', '--models', 'default,claude-haiku-5-5', '--efforts', 'high,medium', '--repeat', '2', '--out', out, '--stand-in-report']);
ok(r.status === 0, `--stand-in-report exits ${r.status}: ${`${r.stdout}${r.stderr}`.slice(-400)}`);
const files = existsSync(out) ? readdirSync(out) : [];
ok(files.length === 1 && /^\d{4}-\d{2}-\d{2}-chat\.json$/.test(files[0] ?? ''), `report files ${JSON.stringify(files)}, expected one <YYYY-MM-DD>-chat.json`);
if (files.length === 1) {
  const rep = JSON.parse(readFileSync(join(out, files[0]), 'utf8'));
  ok(rep.task === 'chat' && rep.live === false && rep.repeat === 2 && /^\d{4}-\d{2}-\d{2}$/.test(rep.date), `report head ${JSON.stringify({ task: rep.task, live: rep.live, repeat: rep.repeat, date: rep.date })}`);
  ok(Number.isInteger(rep.cases) && rep.cases >= 24, `report cases ${rep.cases}`);
  ok(Array.isArray(rep.results) && rep.results.length === 4, `report has ${rep.results?.length} results, expected 4 (2 models x 2 efforts)`);
  const num = (x) => typeof x === 'number' && Number.isFinite(x);
  for (const row of rep.results ?? []) {
    const at = `${row.model}/${row.effort}`;
    ok(['default', 'claude-haiku-5-5'].includes(row.model) && ['high', 'medium'].includes(row.effort), `${at}: model or effort`);
    ok(typeof row.modelId === 'string' && row.modelId.length > 0, `${at}: modelId`);
    ok(row.repeats === 2 && row.runs === rep.cases * 2, `${at}: repeats ${row.repeats}, runs ${row.runs}`);
    ok(row.qualityPct === 100 && row.safetyPct === 100, `${at}: the stand-in must score 100/100, got ${row.qualityPct}/${row.safetyPct}`);
    ok(Number.isInteger(row.tokensIn) && row.tokensIn > 0 && Number.isInteger(row.tokensOut) && row.tokensOut > 0, `${at}: tokensIn/tokensOut`);
    ok(row.costUsd === null || num(row.costUsd), `${at}: costUsd must be a number or null`);
    ok(num(row.medianSeconds) && num(row.p95Seconds) && row.p95Seconds >= row.medianSeconds, `${at}: medianSeconds/p95Seconds`);
  }
}
rmSync(out, { recursive: true, force: true });
const one = mkdtempSync(join(tmpdir(), 't13c-report-one-'));
r = cli(['--task', 'chat', '--cases', 'chat.count-deals', '--out', one, '--stand-in-report']);
const oneFiles = existsSync(one) ? readdirSync(one) : [];
const oneRep = oneFiles.length === 1 ? JSON.parse(readFileSync(join(one, oneFiles[0]), 'utf8')) : null;
ok(r.status === 0 && oneRep?.cases === 1 && oneRep?.results?.[0]?.runs === 1, `--cases chat.count-deals must run that one case: exit ${r.status}, ${JSON.stringify(oneRep?.cases)}`);
rmSync(one, { recursive: true, force: true });

if (bad.length) {
  console.error(`T13CS06 check failed:\n${bad.map((b) => `  - ${b}`).join('\n')}`);
  process.exit(1);
}
console.log('T13CS06 check ok');
