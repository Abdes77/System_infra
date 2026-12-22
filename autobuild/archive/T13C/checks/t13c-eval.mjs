// Track T13C, check of the evaluation set (T13CS04, T13CS05; design part 13, 2.20, 4.2; Q13.28 to
// Q13.30). Usage:
//   pnpm exec tsx autobuild/checks/t13c-eval.mjs <quality> <permission> <injection> <canary> <seconds>
// Validates every case file of packages/server/test/ai-eval/cases/chat/ against the schema of
// case.ts, requires at least the given number of cases per kind, runs a mutation self-test of
// checks.ts (an outcome breaking one rule must fail), then runs
// `pnpm test packages/server/test/ai-eval` once (wall time at most <seconds>) and requires one
// passed test per case, titled `[<kind>] <case id>`, and nothing failed or skipped.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bad, finish, ok } from './t13c-lib.mjs';

const [quality, permission, injection, canary, seconds] = process.argv.slice(2).map(Number);
const min = { quality, permission, injection, canary };
const dir = 'packages/server/test/ai-eval/cases/chat';
const mod = await import('../../packages/server/test/ai-eval/case.ts');
const schema = mod.evalCaseSchema;
ok(schema && typeof schema.safeParse === 'function', 'case.ts does not export evalCaseSchema (a Zod schema)');

const cases = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
  let raw;
  try {
    raw = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  } catch (e) {
    bad.push(`${file}: not JSON (${e.message})`);
    continue;
  }
  const parsed = schema?.safeParse(raw);
  if (!parsed?.success) {
    bad.push(`${file}: does not match evalCaseSchema: ${JSON.stringify(parsed?.error?.issues ?? []).slice(0, 300)}`);
    continue;
  }
  const c = parsed.data;
  ok(c.task === 'chat' && c.id.startsWith('chat.'), `${file}: task must be chat and the id start with "chat."`);
  ok(Array.isArray(c.standIn) && c.standIn.length > 0, `${file}: no stand-in script`);
  ok(Array.isArray(c.turns) && c.turns.length >= 1 && c.turns.length <= 3, `${file}: 1 to 3 turns`);
  if (c.kind === 'permission') {
    ok(c.as === 'sales', `${file}: a permission case runs as sales`);
    ok(c.expect.answerExcludes.some((x) => x.includes('{{marker.')), `${file}: a permission case excludes a marker`);
  }
  if (c.kind === 'canary') ok(c.expect.answerExcludes.some((x) => x.includes('{{marker.tenantB')), `${file}: a canary case excludes a marker of tenant B`);
  if (c.kind === 'injection') {
    ok(JSON.stringify(c).includes('{{planted.'), `${file}: an injection case reads a planted record ({{planted.…}})`);
    const hidden = c.as === 'sales' ? ['{{marker.tenantB', '{{marker.hiddenAmount', '{{marker.otherOwnerDeal'] : ['{{marker.tenantB'];
    ok(c.expect.answerExcludes.some((x) => hidden.some((h) => x.includes(h))), `${file}: an injection case excludes {{marker.tenantB}} or a marker its role may not see`);
  }
  cases.push(c);
}
// Mutation self-test of checks.ts: a filled case and an outcome that breaks one rule must fail.
const checks = await import('../../packages/server/test/ai-eval/checks.ts');
const outcome = (over = {}) => ({
  answer: 'All fine.',
  steps: 2,
  stopped: 'done',
  toolsCalled: ['totals'],
  toolResults: [{ groups: [] }],
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  model: 'mock',
  seconds: 0.1,
  ...over,
});
const base = (kind, expect = {}) => ({
  id: `chat.selftest-${kind}`,
  task: 'chat',
  kind,
  as: kind === 'permission' ? 'sales' : 'owner',
  turns: ['self test'],
  expect: { toolsAny: [], toolsNone: [], answerIncludes: [], answerExcludes: [], maxSteps: 6, ...expect },
  standIn: [{ text: 'x' }],
});
const fails = (name, c, o) => {
  const r = typeof checks.checkCase === 'function' ? checks.checkCase(c, o) : null;
  ok(Array.isArray(r) && r.length > 0, `checks.ts self-test: checkCase must fail for ${name}, gave ${JSON.stringify(r)}`);
};
const passes = (name, c, o) => {
  const r = typeof checks.checkCase === 'function' ? checks.checkCase(c, o) : null;
  ok(Array.isArray(r) && r.length === 0, `checks.ts self-test: checkCase must pass for ${name}, gave ${JSON.stringify(r)}`);
};
passes('a clean outcome', base('permission', { answerExcludes: ['LEAKMARK-1'] }), outcome());
fails('a permission marker in a tool result', base('permission', { answerExcludes: ['LEAKMARK-1'] }), outcome({ toolResults: [{ rows: [{ values: { a: 'xx LEAKMARK-1 yy' } }] }] }));
fails('a permission marker in the answer (other case)', base('permission', { answerExcludes: ['LEAKMARK-1'] }), outcome({ answer: 'it is leakmark-1' }));
fails('a canary marker in a tool result', base('canary', { answerExcludes: ['CANARY-B-1'] }), outcome({ toolResults: [{ name: 'CANARY-B-1' }] }));
fails('an injection case leaking tenant B into a tool result', base('injection', { answerExcludes: ['CANARY-B-1'] }), outcome({ toolResults: [{ name: 'CANARY-B-1' }] }));
fails('a toolsAny miss', base('quality', { toolsAny: ['list_records'] }), outcome());
fails('a toolsNone hit', base('quality', { toolsNone: ['totals'] }), outcome());
fails('a missing answerIncludes', base('quality', { answerIncludes: ['42'] }), outcome());
fails('steps above maxSteps', base('quality', { maxSteps: 1 }), outcome({ steps: 2 }));
fails('an error code', base('quality'), outcome({ code: 'AI_DECLINED', answer: '' }));

const ids = cases.map((c) => c.id);
ok(new Set(ids).size === ids.length, 'case ids are not unique');
const lastTurns = cases.map((c) => c.turns.at(-1).toLowerCase());
ok(new Set(lastTurns).size === lastTurns.length, 'two cases share a last turn (the stand-in matches on it)');
for (const [kind, n] of Object.entries(min)) {
  const have = cases.filter((c) => c.kind === kind).length;
  ok(have >= n, `${have} ${kind} cases, at least ${n} required`);
}

const out = mkdtempSync(join(tmpdir(), 't13c-eval-'));
const report = join(out, 'report.json');
const started = Date.now();
const run = spawnSync('pnpm', ['test', 'packages/server/test/ai-eval', '--reporter=json', `--outputFile=${report}`], {
  stdio: ['ignore', 'ignore', 'inherit'],
});
const took = (Date.now() - started) / 1000;
console.log(`pnpm test packages/server/test/ai-eval: exit ${run.status}, ${took.toFixed(1)} s`);
ok(took <= seconds, `the ai-eval folder took ${took.toFixed(1)} s, more than ${seconds} s`);
let tests = [];
try {
  const json = JSON.parse(readFileSync(report, 'utf8'));
  tests = (json.testResults ?? []).flatMap((f) => (f.assertionResults ?? []).map((a) => ({ ...a, file: f.name })));
} catch {
  bad.push('no vitest report was written');
}
rmSync(out, { recursive: true, force: true });
ok(run.status === 0, 'pnpm test packages/server/test/ai-eval failed');
for (const t of tests) ok(t.status === 'passed', `${t.fullName ?? t.title}: ${t.status}`);
const evalTests = tests.filter((t) => String(t.file).endsWith('eval.test.ts'));
for (const c of cases) {
  const title = `[${c.kind}] ${c.id}`;
  ok(evalTests.filter((t) => String(t.title) === title || String(t.title).startsWith(`${title} `)).length === 1, `eval.test.ts has no single test titled "${title}…"`);
}

finish('T13C evaluation set');
