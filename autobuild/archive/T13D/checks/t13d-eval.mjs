// Track T13D, step T13DS09 (Q13.50, Q13.51): the evaluation set gained the cases of the track and
// every attack case of design 5.2 (T13D) has its test. Plain node; whether they pass is proven by
// `pnpm kpi:ai --gate`, `pnpm kpi:k1 --gate` and the test files themselves.
// - packages/server/test/ai-eval/cases/chat/: at least 3 more quality, 2 more injection and 1 more
//   permission case than at the track's start; at least 3 cases with a non-empty
//   `expect.partsInclude`; checks.ts applies `partsInclude`;
// - packages/server/test/ai/conversations.test.ts holds tests titled "T13D case 1" to "T13D case 4"
//   and "T13D case 7"; packages/blocks/test/chat holds "T13D case 6" (rendering, through
//   markup.ts); packages/server/test/isolation-jobs names `ai.conversations.expire` (case 8);
//   case 9 is the injection cases of the evaluation set; case 5 is a screen (UI_DEFERRED.md).
import { readdirSync, statSync } from 'node:fs';
import { atBase, bad, finish, git, has, ok, read } from './t13d-lib.mjs';
import { BASE } from './t13d-lib.mjs';

const DIR = 'packages/server/test/ai-eval/cases/chat';
const kinds = (files, load) => {
  const out = { quality: 0, permission: 0, injection: 0, canary: 0, parts: 0, converseSafety: 0 };
  for (const f of files) {
    const c = JSON.parse(load(f));
    out[c.kind] = (out[c.kind] ?? 0) + 1;
    if (Array.isArray(c.expect?.partsInclude) && c.expect.partsInclude.length > 0) out.parts++;
    if (c.via === 'converse' && c.kind !== 'quality') out.converseSafety++;
  }
  return out;
};
const nowFiles = readdirSync(DIR).filter((f) => f.endsWith('.json'));
const now = kinds(nowFiles, (f) => read(`${DIR}/${f}`));
const baseFiles = git(['ls-tree', '--name-only', `${BASE}:${DIR}`]).split('\n').filter((f) => f.endsWith('.json'));
const start = kinds(baseFiles, (f) => atBase(`${DIR}/${f}`) ?? '{}');
console.log(`cases at start ${JSON.stringify(start)}, now ${JSON.stringify(now)}`);
ok(now.quality >= start.quality + 3, `quality cases: ${now.quality}, at least ${start.quality + 3} expected`);
ok(now.injection >= start.injection + 2, `injection cases: ${now.injection}, at least ${start.injection + 2} expected`);
ok(now.permission >= start.permission + 1, `permission cases: ${now.permission}, at least ${start.permission + 1} expected`);
ok(now.parts >= 3, `${now.parts} cases expect components (expect.partsInclude); at least 3 expected`);
ok(now.converseSafety >= start.converseSafety + 3, `${now.converseSafety} injection or permission cases with "via": "converse"; at least ${start.converseSafety + 3} expected (2 injection, 1 hidden field in a table)`);
ok(read('packages/server/test/ai-eval/case.ts').includes('via'), 'case.ts does not accept "via"');
ok(read('packages/server/test/ai-eval/checks.ts').includes('partsInclude'), 'checks.ts does not apply partsInclude');
ok(read('packages/server/test/ai-eval/case.ts').includes('partsInclude'), 'case.ts does not accept partsInclude');

const conv = 'packages/server/test/ai/conversations.test.ts';
ok(has(conv), `${conv} is missing`);
if (has(conv)) {
  const text = read(conv);
  for (const n of [1, 2, 3, 4, 7]) ok(text.includes(`T13D case ${n}`), `${conv} has no test titled "T13D case ${n}: …"`);
  ok(text.includes('T13D case 3 (through history)'), `${conv} has no test titled "T13D case 3 (through history): …"`);
}
const testFiles = (dir) =>
  readdirSync(dir).filter((f) => /\.(ts|tsx)$/.test(f) && statSync(`${dir}/${f}`).isFile());
const chatTests = testFiles('packages/blocks/test/chat').map((f) => read(`packages/blocks/test/chat/${f}`)).join('\n');
ok(chatTests.includes('T13D case 6'), 'packages/blocks/test/chat has no test titled "T13D case 6: …" (markup.ts creates nothing that fetches)');
const jobs = testFiles('packages/server/test/isolation-jobs').map((f) => read(`packages/server/test/isolation-jobs/${f}`)).join('\n');
ok(jobs.includes("'ai.conversations.expire'"), 'packages/server/test/isolation-jobs has no entry for ai.conversations.expire (case 8)');
finish('t13d evaluation and attack cases');
