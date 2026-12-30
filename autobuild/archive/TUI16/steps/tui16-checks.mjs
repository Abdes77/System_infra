#!/usr/bin/env node
// Checks of the gates of track TUI16 (autobuild/plan.json). Plain Node; the parser is @swc/core, which the repository
// has (TypeScript 7 has no JavaScript parser API). No builder edits it.
//   report <step>              the builder's report has the line "Verify: exit 0 in <n> s" of one full
//                              `pnpm verify`; a review that changed product files has that line too. Or, by order 1031,
//                              it says "Verify: on GitHub, before the step closes": then the gate of the review asks
//                              GitHub for the run its report names, green in every job on exactly this tree
//   lines <step> <text>...     the builder's report holds each text
//   titles <file> <title>...   the test file holds a test or a test.step whose title contains each text
//   awaited <file>...          no promise of Playwright is started and dropped
//   seconds <step> <max> <spec>...  runs the specs with one worker and measures them, first test to last;
//                              the report has the line "Browser seconds: <n>"
//   shell <max kB> <marker>... `pnpm bundle:report`: the first load, nothing of the chat in it, each marker in a
//                              chunk of its own kind, Recharts not among the static imports of the chat
//   shots                      the pictures of SHOTS at both widths
//   whole <step>               the three parts of the browser suite ran green after the builder's last change
//   limits <commit>            TUI16S01: only limits lowered, each at least 1.5 times a fresh reading, caps kept
//   reported <step>            that step's review names its model and changed no file of the product
//   answered <step> <review>    the step's report has a line for each finding of that review
//   fable in|out               for the session: the plan with the independent review on fable, or without fable
//   reviews <step>             every earlier step that has a review in the plan is done and its review applied
//   base                       no product code is newer than the newest independent re-review
//   readings <step> <id>...    recorded suites passed and are newer than the last product code
//   selftest                   the cases `awaited` and `titles` must tell apart
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const root = resolve(new URL('../..', import.meta.url).pathname);
const [cmd, ...args] = process.argv.slice(2);
const at = (rel) => join(root, rel);
const read = (rel) => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : '');
const stop = (message) => {
  console.error(`tui16-checks ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const run = (command, a, env = {}) =>
  spawnSync(command, a, { cwd: root, encoding: 'utf8', maxBuffer: 256 << 20, env: { ...process.env, ...env } });
const reportOf = (step, review = false) => `autobuild/reports/${step}${review ? '.review' : ''}.md`;
/** Order 1031: a run with every job green on the pushed head of the track's draft pull request is the whole verify. */
const ON_GITHUB = /^Verify: on GitHub, before the step closes\s*$/m;
const GREEN = /^Verify: GitHub run (\d+) green on ([0-9a-f]{40})\s*$/m;
const VERIFIED = /^Verify: exit 0 in \d+ s\s*$/m;

/** The pictures of the acceptance step: `<name>-desktop.jpg` and `<name>-phone.jpg`. */
const SHOTS = [
  'empty', 'conversations', 'list-failed', 'answer-record-table', 'answer-chart', 'answer-withheld', 'answer-failed',
  'conversation-closed', 'conversation-full', 'conversation-gone', 'conversation-failed', 'conversation-delete', 'not-kept',
  'card-create', 'card-update', 'card-workflow', 'card-incomplete', 'card-doing', 'card-done', 'card-dismissed', 'card-failed',
  'card-changed', 'card-expired', 'card-begun', 'no-plan', 'right-to-left',
];
/** What only the chat's own chunks may hold: names of its parts, which survive minification. */
const MARKERS = ['chat-block', 'conversation-list', 'answer-chart', 'proposal-card'];
/** The files that are the product: a reading or a review is about them. */
// A pattern with a star must match the whole path: `packages/*/src` alone would match nothing.
const PRODUCT = ['packages/*/src/*', 'packages/i18n/locales', 'packages/*/package.json', 'apps', 'templates', ':(exclude)apps/*/test/*'];

/** Asks GitHub, not the report: the run ended green in every job, on a head that holds the content of this tree. */
function greenOnGitHub(step) {
  const line = GREEN.exec(read(reportOf(step, true)));
  if (!line) stop(`${reportOf(step, true)} lacks the line "Verify: GitHub run <id> green on <sha>"`);
  const [, id, sha] = line;
  const api = (path) => {
    const r = run('gh', ['api', `repos/Abdes77/System_infra/actions/runs/${id}${path}`]);
    if (r.status !== 0) stop(`GitHub does not answer about run ${id}: ${r.stderr.trim()}`);
    return JSON.parse(r.stdout);
  };
  const seen = api('');
  if (seen.head_sha !== sha || seen.event !== 'pull_request') stop(`run ${id} is not a pull request's run on ${sha}`);
  if (seen.status !== 'completed' || seen.conclusion !== 'success') stop(`run ${id} is ${seen.status}, ${seen.conclusion}`);
  const { jobs, total_count: total } = api('/jobs?per_page=100');
  const ran = (name) => jobs.some((j) => j.name === name && j.conclusion === 'success');
  if (jobs.length !== total || !ran('verify') || !ran('e2e')) stop(`run ${id}: the jobs verify and e2e are not both green`);
  const red = jobs.filter((j) => !['success', 'skipped'].includes(j.conclusion)).map((j) => j.name);
  if (red.length) stop(`run ${id}: not green: ${red.join(', ')}`);
  const paths = ['--', '.', ':(exclude)autobuild'];
  const differs = run('git', ['diff', '--name-only', sha, ...paths]);
  const fresh = run('git', ['ls-files', '--others', '--exclude-standard', ...paths]);
  if (differs.status !== 0 || fresh.status !== 0) stop(`git cannot compare the tree with ${sha}`);
  if (differs.stdout.trim() || fresh.stdout.trim()) stop(`the tree differs from ${sha}: ${(differs.stdout + fresh.stdout).trim()}`);
  return `GitHub run ${id} is green on ${sha}`;
}

function report() {
  const [step] = args;
  const touched = () => run('git', ['status', '--porcelain', '--', 'packages', 'apps', 'tools', 'templates', 'e2e']).stdout.trim();
  if (state().current?.phase !== 'review' && /^Verify: no product file changed\s*$/m.test(read(reportOf(step))) && !touched()) return 'no product file changed';
  const reviewing = state().current?.phase === 'review';
  if (!reviewing && ON_GITHUB.test(read(reportOf(step)))) return 'the whole verify runs on GitHub; the gate of the review asks for it';
  if (reviewing && ON_GITHUB.test(read(reportOf(step)))) return greenOnGitHub(step);
  const spared = state().current?.phase === 'review' && /^Verify: no product file changed\s*$/m.test(read(reportOf(step)));
  if (!spared && !VERIFIED.test(read(reportOf(step))))
    stop(`${reportOf(step)} lacks the line "Verify: exit 0 in <n> s" (one full pnpm verify, run to its end)`);
  if (state().current?.phase === 'review') {
    if (touched() && !VERIFIED.test(read(reportOf(step, true))))
      stop(`the review changed product files, so ${reportOf(step, true)} needs its own line "Verify: exit 0 in <n> s"`);
  }
  return 'verified';
}
function lines() {
  const [step, ...texts] = args;
  const missing = texts.filter((t) => !read(reportOf(step)).includes(t));
  if (missing.length) stop(`${reportOf(step)} lacks: ${missing.join(' | ')}`);
  return `${texts.length} found`;
}
// ---------- the syntax tree ----------

/** Every node of a spec, with the nodes above it (nearest last). */
function walk(source, visit, tsx = false) {
  const { parseSync } = createRequire(import.meta.url)('@swc/core');
  const go = (node, above) => {
    if (Array.isArray(node)) return node.forEach((n) => go(n, above));
    if (!node || typeof node !== 'object') return;
    const typed = typeof node.type === 'string';
    if (typed) visit(node, above);
    const next = typed ? [...above, node] : above;
    for (const [k, v] of Object.entries(node)) if (k !== 'span' && k !== 'ctxt') go(v, next);
  };
  go(parseSync(source, { syntax: 'typescript', tsx, target: 'es2022' }).body, []);
}
const bare = (e) => {
  let n = e;
  while (n && ['ParenthesisExpression', 'TsAsExpression', 'TsNonNullExpression', 'TsSatisfiesExpression'].includes(n.type)) n = n.expression;
  if (n?.type === 'OptionalChainingExpression') n = n.base.type === 'CallExpression' ? { ...n.base, type: 'CallExpression' } : n.base;
  return n;
};
/** The names called along a chain, outermost first, and the name it starts from: a.b(x).c() gives [c, b], a. */
function chain(e) {
  const names = [];
  let n = bare(e);
  while (n) {
    if (n.type === 'CallExpression') {
      n = bare(n.callee);
      if (n?.type === 'MemberExpression') names.push(n.property.value ?? '');
      else if (n?.type === 'Identifier') return { names, root: n.value, called: true };
    } else if (n.type === 'MemberExpression') n = bare(n.object);
    else if (n.type === 'Identifier') return { names, root: n.value, called: false };
    else return { names, root: '', called: false };
  }
  return { names, root: '', called: false };
}
const str = (e) => {
  const n = bare(e);
  if (n?.type === 'StringLiteral') return n.value;
  if (n?.type === 'TemplateLiteral') return n.quasis.map((q) => q.cooked ?? q.raw).join('*');
  return null;
};

function titlesOf(source, tsx = false) {
  const found = [];
  walk(source, (n) => {
    if (n.type !== 'CallExpression') return;
    const { root: from } = chain(n);
    const first = str(n.arguments[0]?.expression);
    if (['it', 'test', 'describe'].includes(from) && first !== null) found.push(first);
  }, tsx);
  return found;
}
function titles() {
  const [file, ...wanted] = args;
  if (!read(file)) stop(`${file} is missing`);
  const found = titlesOf(read(file), file.endsWith('x'));
  const missing = wanted.filter((t) => !found.some((f) => f.includes(t)));
  if (missing.length) stop(`${file} has no test or step titled: ${missing.join(' | ')}`);
  return `${wanted.length} titles`;
}

const ACTIONS = new Set(
  'click dblclick fill press pressSequentially type check uncheck setChecked selectOption setInputFiles hover focus blur goto reload goBack goForward tap waitFor waitForURL waitForLoadState waitForTimeout waitForFunction waitForEvent waitForRequest waitForResponse waitForSelector setViewportSize evaluate evaluateAll screenshot route unroute fulfill continue abort close clear dispatchEvent scrollIntoViewIfNeeded bringToFront addInitScript addScriptTag setContent dragTo down up move wheel textContent innerText inputValue count isVisible isDisabled isEnabled isChecked all allTextContents getAttribute boundingBox step'.split(' '),
);
const ASSERTIONS =
  /^(?:toBe(?:Visible|Hidden|Enabled|Disabled|Focused|Checked|Editable|Empty|Attached|InViewport|OK)|toHave(?:Text|Value|Values|Count|URL|Title|Attribute|Class|CSS|Id|Role|JSProperty|AccessibleName|AccessibleDescription|AccessibleErrorMessage|Screenshot)|toContain(?:Text|Class)|toMatchAriaSnapshot|toPass)$/;
/** Functions of the browser's page: what stands in them runs there, not in the test. */
const IN_PAGE = new Set(['evaluate', 'evaluateAll', 'evaluateHandle', 'addInitScript', 'waitForFunction', '$eval', '$$eval']);
/** Methods that ignore the promise their callback returns. */
const IGNORES = new Set(['forEach', 'filter', 'some', 'every', 'find', 'findIndex', 'sort']);

/** The promises a spec starts and drops, as lines of its text. */
export function floating(source) {
  const out = [];
  const made = new Set();
  walk(source, (n) => {
    if (n.type === 'FunctionDeclaration' && n.async) made.add(n.identifier.value);
    if (n.type === 'VariableDeclarator' && n.init?.type === 'ArrowFunctionExpression' && n.init.async && n.id.type === 'Identifier') made.add(n.id.value);
  });
  /** Whether the value of `e` is a promise of the browser or of a helper of the spec. */
  const starts = (e) => {
    const n = bare(e);
    if (n?.type === 'UnaryExpression' && n.operator === 'void') return starts(n.argument);
    if (n?.type === 'BinaryExpression' && ['&&', '||', '??'].includes(n.operator)) return starts(n.right) || starts(n.left);
    if (n?.type === 'ConditionalExpression') return starts(n.consequent) || starts(n.alternate);
    if (n?.type === 'SequenceExpression') return n.expressions.some(starts);
    if (n?.type !== 'CallExpression') return false;
    const { names, root: from, called } = chain(n);
    if (from === 'expect') {
      const all = [...names];
      return all.includes('poll') || all.some((x) => ASSERTIONS.test(x)) || usesPromiseMatcher(n);
    }
    if (from === 'Promise') return names.length > 0;
    if (from === 'test') return names[0] === 'step';
    if (names.length === 0 && called) return made.has(from) || n.arguments.some((a) => bare(a.expression)?.type === 'Identifier' && /^(?:page|context|browser)$/i.test(bare(a.expression).value));
    return ACTIONS.has(names[0]) || (names[0] === 'then' || names[0] === 'finally' ? names.some((x) => ACTIONS.has(x)) : false);
  };
  // `expect(p).resolves.toBe(…)`: the members between the calls are not calls themselves.
  const usesPromiseMatcher = (n) => {
    let m = bare(n.callee);
    while (m?.type === 'MemberExpression') {
      if (['resolves', 'rejects'].includes(m.property.value)) return true;
      m = bare(m.object);
    }
    return false;
  };
  const inPage = (above) =>
    above.some((a, i) => a.type === 'CallExpression' && IN_PAGE.has(chain(a).names[0]) && above.slice(i + 1).some((b) => /Function/.test(b.type)));
  walk(source, (n, above) => {
    if (inPage(above)) return;
    let e;
    if (n.type === 'ExpressionStatement') e = n.expression;
    else if (n.type === 'ArrowFunctionExpression' && n.body.type !== 'BlockStatement') {
      const call = above.at(-1);
      const by = call?.type === 'CallExpression' ? chain(call).names[0] : undefined;
      if (!IGNORES.has(by) && !(by === 'map' && above.at(-2)?.type === 'ExpressionStatement')) return;
      e = n.body;
    } else return;
    if (starts(e)) out.push(lineOf(source, e));
  });
  return out;
}
const lineOf = (source, e) => {
  const { names, root: from } = chain(bare(e));
  const words = `${from}${names.length ? `…${names[0]}()` : '()'}`;
  const at = source.split('\n').findIndex((l) => names[0] && l.includes(from) && l.includes(names[0]) && !/\bawait\b/.test(l));
  return at < 0 ? words : `line ${at + 1}: ${source.split('\n')[at].trim().slice(0, 110)}`;
};
function awaited() {
  const bad = args.flatMap((f) => {
    if (!existsSync(at(f))) stop(`${f} is missing`);
    return floating(read(f)).map((s) => `${f}: ${s}`);
  });
  if (bad.length) stop(`started and not awaited (it proves nothing):\n${bad.join('\n')}`);
  return `${args.length} files`;
}
function selftest() {
  const wrap = (body) => `import { expect, test } from '@playwright/test';\nasync function openList(p) { await p.click('x'); }\ntest('t', async ({ page, card, rows, h, x, n }) => {\n${body}\n});\n`;
  const bad = {
    'a click after a glob that looks like a comment': `await page.route('**/api/trpc/**', h);\npage.click('a');\nawait page.route('**/api/x', h);`,
    'an assertion after such a glob': `await page.route('**/api/trpc/**', h);\nexpect(page.getByText('x')).toBeVisible();\nawait page.route('**/api/x', h);`,
    'behind an if': `if (x) page.click('x');`,
    'in a forEach': `rows.forEach((r) => expect(r).toBeVisible());`,
    'in a map nobody waits for': `rows.map((r) => expect(r).toBeVisible());`,
    'with an await inside its argument': `expect(page.getByText(await n())).toBeVisible();`,
    'over several lines': `expect(page.locator('b'))\n  .not\n  .toHaveText(\n    'x;',\n  );`,
    'after a locator chain': `card.getByRole('button', { name: 'Go; now' }).first().click();`,
    'expect.poll': `expect.poll(() => n()).toBe(1);`,
    'expect.soft': `expect.soft(page).toHaveURL('/');`,
    'resolves': `expect(n()).resolves.toBe(1);`,
    'Promise.all': `Promise.all([page.click('a'), page.click('b')]);`,
    'a helper of the spec': `openList(page);`,
    'a helper from elsewhere': `signIn(page, 'a', 'b');`,
    'test.step': `test.step('s', async () => { await page.click('a'); });`,
    'void': `void page.click('a');`,
    'a short circuit': `x && page.click('a');`,
    'keyboard': `page.keyboard.press('Enter');`,
  };
  const good = {
    'awaited': `await page.click('a');\nawait expect(page.locator('a')).toBeVisible();`,
    'a value': `expect(n).toBe(1);\nexpect(rows).toEqual([]);`,
    'returned': `const f = () => page.click('a');\nawait f();`,
    'a wait begun before its cause': `const p = page.waitForResponse('x');\nawait page.click('a');\nawait p;`,
    'all awaited together': `await Promise.all(rows.map((r) => expect(r).toBeVisible()));`,
    'code of the page': `await page.evaluate(() => { const link = document.querySelector('a'); link.click(); });`,
    'text': `n("page.click('a')"); // page.click('b');\n/* expect(page).toHaveURL('/'); */`,
    'a step': `await test.step('s', () => expect(page).toHaveURL('/'));`,
  };
  const wrong = [
    ...Object.entries(bad).filter(([, s]) => floating(wrap(s)).length !== 1).map(([k, s]) => `not found once: ${k} (${floating(wrap(s)).length})`),
    ...Object.entries(good).filter(([, s]) => floating(wrap(s)).length !== 0).map(([k, s]) => `found by mistake: ${k}: ${floating(wrap(s)).join(', ')}`),
  ];
  const t = titlesOf(`describe('d', () => { it.each([1])('each %s', () => {}); });\ntest('t', async () => { await test.step('attack 1: a "card"', async () => {}); await test.step(\`s \${1} end\`, f); });\n// test('no', f)`);
  if (t.join('|') !== 'd|each %s|t|attack 1: a "card"|s * end') wrong.push(`titles: ${t.join('|')}`);
  if (wrong.length) stop(wrong.join('\n'));
  return `${Object.keys(bad).length} dropped promises found, ${Object.keys(good).length} sound pieces left alone, titles read`;
}

function seconds() {
  const [step, max, ...specs] = args;
  if (!/^Browser seconds: \d+(\.\d+)?\s*$/m.test(read(reportOf(step)))) stop(`${reportOf(step)} lacks the line "Browser seconds: <n>"`);
  mkdirSync(at('.tmp'), { recursive: true });
  const out = at(`.tmp/${step}-browser.json`);
  writeFileSync(out, '');
  const r = run('pnpm', ['test:e2e', ...specs, '--reporter=list,json'], { PLAYWRIGHT_JSON_OUTPUT_NAME: out });
  if (r.status !== 0 && existsSync(at('.tmp/test-results'))) {
    // The gate runs a red check a second time, and that run empties the folder: what the page showed is kept.
    cpSync(at('.tmp/test-results'), at(`.tmp/${step}-red-${Date.now()}`), { recursive: true });
  }
  if (r.status !== 0) stop(`${specs.join(', ')}: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-4000)}`);
  const { suites, stats, config } = JSON.parse(readFileSync(out, 'utf8'));
  const all = (s) => [...(s.specs ?? []), ...(s.suites ?? []).flatMap(all)];
  const runs = suites.flatMap(all).flatMap((s) => s.tests).flatMap((x) => x.results);
  if (!runs.length || stats.skipped || stats.flaky || config.workers !== 1) stop('not a full run with one worker');
  const from = Math.min(...runs.map((x) => Date.parse(x.startTime)));
  const wall = (Math.max(...runs.map((x) => Date.parse(x.startTime) + x.duration)) - from) / 1000;
  if (wall > Number(max)) stop(`${wall.toFixed(1)} s, at most ${max}: shorten the journeys, raise nothing`);
  return `${runs.length} tests in ${wall.toFixed(1)} s of ${max}`;
}

function shell() {
  const [max, ...expected] = [Number(args[0]), ...args.slice(1)];
  const r = run('pnpm', ['bundle:report']);
  if (r.status !== 0) stop(`pnpm bundle:report: exit ${r.status}\n${`${r.stdout}${r.stderr}`.slice(-2000)}`);
  const { shellKb, shell: files, lazy } = JSON.parse(read('apps/client/dist/bundle-report.json'));
  const holds = (list, m) => list.filter((f) => f.file.endsWith('.js') && read(`apps/client/dist/${f.file}`).includes(m)).map((f) => f.file);
  const early = MARKERS.flatMap((m) => holds(files, m).map((f) => `${m} in ${f}`));
  if (early.length) stop(`the first load holds the chat: ${early.join(', ')}`);
  const none = expected.filter((m) => !holds(lazy, m).length);
  if (none.length) stop(`no chunk holds ${none.join(', ')}: the proof would be empty`);
  if (expected.includes('answer-chart')) {
    // From the chunk of the block, through static imports only, nothing of Recharts may be reached.
    const manifest = JSON.parse(read('apps/client/dist/.vite/manifest.json'));
    const seen = new Set();
    const visit = (key) => {
      if (seen.has(key)) return;
      seen.add(key);
      for (const next of manifest[key]?.imports ?? []) visit(next);
    };
    for (const file of holds(lazy, 'chat-block')) for (const [key, c] of Object.entries(manifest)) if (c.file === file) visit(key);
    const with_ = [...seen].map((k) => manifest[k].file).filter((f) => /recharts-(?:wrapper|surface|layer)/.test(read(`apps/client/dist/${f}`)));
    if (!seen.size) stop('the chunk of the chat is not in the manifest');
    if (with_.length) stop(`Recharts comes with the chat, not with the first chart: ${with_.join(', ')}`);
  }
  if (!(shellKb <= max)) stop(`the first load is ${shellKb} kB, at most ${max}`);
  return `first load ${shellKb} kB of ${max}, nothing of the chat in it; found in chunks: ${expected.join(', ')}`;
}

function shots() {
  const dir = 'autobuild/reports/TUI16-screens';
  if (!existsSync(at(dir))) stop(`${dir} is missing`);
  const files = readdirSync(at(dir));
  const missing = SHOTS.flatMap((n) => [`${n}-desktop.jpg`, `${n}-phone.jpg`]).filter((f) => !files.includes(f));
  if (missing.length) stop(`missing: ${missing.join(', ')}`);
  const sizes = files.filter((f) => f.endsWith('.jpg')).map((f) => [f, statSync(at(`${dir}/${f}`)).size]);
  const odd = sizes.filter(([, n]) => n < 3000 || n > 200_000).map(([f, n]) => `${f} ${n} bytes`);
  if (odd.length) stop(`nearly empty or over 200 kB: ${odd.join(', ')}`);
  return `${sizes.length} pictures, ${Math.round(sizes.reduce((s, [, n]) => s + n, 0) / 1000)} kB`;
}

/** `.tmp/<step>-part<n>.log`: the output of `node tools/e2e/shard.mjs <n>/3`, all three. */
function whole() {
  const [step] = args;
  const least = JSON.parse(read('tools/accept/suites.json')).suites.find((s) => s.id === 'test:e2e').minPassed;
  const reviewing = state().current?.phase === 'review';
  // Order 1031: GitHub's run holds the whole browser suite in its jobs `browser (1)` to `(3)`; `report` has asked for the run itself.
  if (ON_GITHUB.test(read(reportOf(step)))) {
    if (!reviewing) return 'the three parts run on GitHub; the gate of the review counts them';
    greenOnGitHub(step);
    const [, id] = GREEN.exec(read(reportOf(step, true)));
    const { jobs } = JSON.parse(run('gh', ['api', `repos/Abdes77/System_infra/actions/runs/${id}/jobs?per_page=100`]).stdout);
    let sum = 0;
    for (const n of [1, 2, 3]) {
      const job = jobs.find((j) => j.name === `browser (${n})`);
      const log = job && run('gh', ['api', `repos/Abdes77/System_infra/actions/jobs/${job.id}/logs`]);
      if (!log || log.status !== 0) stop(`run ${id}: the log of browser (${n}) cannot be read`);
      const lines = log.stdout.replace(/\u001b\[[0-9;]*m/g, '').split('\n').map((l) => l.replace(/^\S+Z /, ''));
      const count = (word) => lines.reduce((s, l) => s + Number(new RegExp(`^\\s*(\\d+) ${word}\\b`).exec(l)?.[1] ?? 0), 0);
      if (!count('passed')) stop(`run ${id}: browser (${n}) has no "<n> passed"`);
      for (const word of ['failed', 'flaky', 'skipped', 'did not run', 'interrupted']) if (count(word)) stop(`run ${id}, browser (${n}): ${count(word)} ${word}`);
      sum += count('passed');
    }
    if (sum <= least) stop(`${sum} passed in all, more than ${least} expected (this track adds tests)`);
    return `${sum} passed in the three parts on GitHub`;
  }
  const files = git('status', '--porcelain', '--no-renames', '--', ...PRODUCT, 'e2e', 'tools/seed', 'tools/dev').split('\n').map((l) => l.slice(3));
  const last = Math.max(0, ...files.filter((f) => f && existsSync(at(f)) && statSync(at(f)).isFile()).map((f) => statSync(at(f)).mtimeMs));
  let passed = 0;
  for (const n of [1, 2, 3]) {
    const log = `.tmp/${step}-part${n}.log`;
    const text = read(log).replace(/\u001b\[[0-9;]*m/g, '');
    const count = (word) => [...text.matchAll(new RegExp(`^\\s*(\\d+) ${word}\\b`, 'gm'))].reduce((s, m) => s + Number(m[1]), 0);
    if (!count('passed')) stop(`${log} has no "<n> passed": run node tools/e2e/shard.mjs ${n}/3 2>&1 | tee ${log}`);
    for (const word of ['failed', 'flaky', 'skipped', 'did not run', 'interrupted']) if (count(word)) stop(`${log}: ${count(word)} ${word}`);
    // A review that repaired something runs what it touched; the acceptance runs everything again.
    if (!reviewing && statSync(at(log)).mtimeMs < last) stop(`${log} is older than the last change of the product`);
    passed += count('passed');
  }
  if (passed <= least) stop(`${passed} passed in all, more than ${least} expected (this track adds tests)`);
  return `${passed} passed in three parts`;
}

// ---------- limits, reviews, readings ----------

const plan = () => JSON.parse(read('autobuild/plan.json'));
const state = () => JSON.parse(read('autobuild/state.json') || '{"steps":{}}');
const recorded = () => new Map(JSON.parse(read('docs/acceptance/suites.json')).map((e) => [e.id, e]));
const git = (...a) => {
  const r = run('git', a);
  if (r.status !== 0) stop(`git ${a[0]}: ${r.stderr}`);
  return r.stdout.trim();
};

function limits() {
  const [base] = args;
  const since = Date.parse(git('log', '-1', '--format=%cI', base));
  const old = JSON.parse(git('show', `${base}:tools/accept/suites.json`)).suites;
  const now = JSON.parse(read('tools/accept/suites.json')).suites;
  const by = new Map(now.map((s) => [s.id, s]));
  const rec = recorded();
  const bad = [];
  if (now.length !== old.length) bad.push('a suite was added or dropped');
  for (const s of old) {
    const n = by.get(s.id);
    if (!n) continue;
    if (JSON.stringify({ ...n, timeout: 0 }) !== JSON.stringify({ ...s, timeout: 0 })) bad.push(`${s.id} changed beside its limit`);
    if (n.timeout > s.timeout) bad.push(`${s.id}: limit raised`);
    if (n.timeout < s.timeout) {
      const e = rec.get(s.id);
      if (!e || e.result !== 'pass' || !(Date.parse(e.at) > since)) bad.push(`${s.id}: no passing run since ${base}`);
      else if (n.timeout < 1.5 * e.seconds) bad.push(`${s.id}: ${n.timeout} s is under 1.5 times ${e.seconds} s`);
    }
  }
  const core = now.filter((s) => !s.extras).reduce((a, s) => a + s.timeout, 0);
  const all = now.reduce((a, s) => a + s.timeout, 0);
  if (core > 12_600 || all > 16_200) bad.push(`core ${core} of 12600 s, all ${all} of 16200 s`);
  if (bad.length) stop(bad.join('; '));
  return `core ${core} of 12600 s, all ${all} of 16200 s`;
}

/** The model a review names in its line "Model: …". */
const modelOf = (step) => /^#*\s*Model:\s*(.+)$/m.exec(read(reportOf(step, true)))?.[1] ?? '';
function reported() {
  const [step] = args;
  if (state().current?.phase !== 'review') return 'the review has not run yet';
  const changed = git('status', '--porcelain', '--', 'packages', 'apps', 'tools', 'templates', 'e2e', 'docs');
  if (changed) stop(`this review only reports; it changed:\n${changed}`);
  if (!/fable|opus/i.test(modelOf(step))) stop(`${reportOf(step, true)} does not begin with "Model: <the model>"`);
  if (!/^Findings: (?:\d+|none)\s*$/m.test(read(reportOf(step, true)))) stop(`${reportOf(step, true)} has no line "Findings: <n>" or "Findings: none"`);
  return `reviewed on ${modelOf(step)}`;
}
function answered() {
  const [step, from] = args;
  const text = read(reportOf(from, true));
  const count = /^Findings: (\d+|none)\s*$/m.exec(text)?.[1];
  if (!count) stop(`${reportOf(from, true)} has no line "Findings: <n>"`);
  if (count === 'none' || count === '0') {
    if (!/^Findings: none\s*$/m.test(read(reportOf(step)))) stop(`${reportOf(step)} lacks the line "Findings: none"`);
    return 'none';
  }
  const open = Array.from({ length: Number(count) }, (_, i) => `F${i + 1}`).filter(
    (id) => !new RegExp(`^(?:- )?${id}: (?:repaired|no fault), .{10,}`, 'm').test(read(reportOf(step))),
  );
  if (open.length) stop(`${reportOf(step)} has no line for ${open.join(', ')}`);
  return `${count} findings answered`;
}
/** Run by the session between two steps, then `node autobuild/ab.mjs replan`. */
function fable() {
  const p = plan();
  const step = p.steps.find((x) => x.id === 'TUI16S13');
  if (!step || !['in', 'out'].includes(args[0])) stop('usage: fable in | fable out');
  const on = args[0] === 'in';
  if (on && state().steps?.TUI16S13?.status === 'done') stop('the review of TUI16S13 has run');
  p.models = on ? ['haiku', 'sonnet', 'opus', 'fable'] : ['haiku', 'sonnet', 'opus'];
  // Two attempts while fable is there: a third build attempt would climb to it.
  p.max_attempts = on ? 2 : 3;
  // A plan may not name a reviewer that is not in models, also for a step that is done.
  step.review = { model: on ? 'fable' : 'opus', effort: 'high' };
  writeFileSync(at('autobuild/plan.json'), `${JSON.stringify(p, null, 2)}\n`);
  return on ? 'the review of TUI16S13 runs on fable at high; now: node autobuild/ab.mjs replan' : 'no fable in the plan; now: node autobuild/ab.mjs replan';
}
function reviews() {
  const [self] = args;
  const steps = plan().steps;
  const s = state().steps ?? {};
  const review = read('autobuild/PLAN_REVIEW.md');
  const bad = [];
  for (const step of steps.slice(0, steps.findIndex((x) => x.id === self))) {
    if (s[step.id]?.status !== 'done') bad.push(`${step.id}: ${s[step.id]?.status ?? 'not run'}`);
    else if (step.review && s[step.id].review !== 'applied') {
      const again = new RegExp(`^${step.id} reviewed again in (\\S+)`, 'm').exec(review)?.[1];
      if (!again || s[again]?.review !== 'applied') bad.push(`${step.id}: review ${s[step.id].review} (repair: a step that reviews it again, and the line "${step.id} reviewed again in <step>" in PLAN_REVIEW.md)`);
    }
  }
  const ind = steps.find((x) => x.id === 'TUI16S13');
  if (!ind) bad.push('TUI16S13, the independent review, is not in the plan');
  else if (!/fable/i.test(modelOf('TUI16S13')) && !/^\| TUI16 \| TUI16S13/m.test(read('autobuild/FABLE_OWED.md')))
    bad.push('the independent review did not run on fable and autobuild/FABLE_OWED.md has no line for it');
  if (bad.length) stop(bad.join('; '));
  return 'every review applied';
}
/** The newest commit an independent agent has read the code of the track at. */
function baseCommit() {
  const line = [...read('autobuild/PLAN_REVIEW.md').matchAll(/^TUI16 code reviewed again up to: ([0-9a-f]{7,40})\b/gm)].at(-1)?.[1];
  const step = git('log', '-1', '--format=%H', '-E', '--grep', '^TUI16S14[a-z]?: review');
  if (!line && !step) stop('there is no commit "TUI16S14…: review"');
  if (!line) return step;
  if (!step) return line;
  return run('git', ['merge-base', '--is-ancestor', step, line]).status === 0 ? line : step;
}
function base() {
  const from = baseCommit();
  const files = git('diff', '--name-only', from, '--', ...PRODUCT);
  const added = git('ls-files', '-o', '--exclude-standard', '--', ...PRODUCT);
  if (files || added) stop(`product code changed after the re-review ${from.slice(0, 9)}:\n${files}\n${added}`);
  return `the code is that of ${from.slice(0, 9)}`;
}
function readings() {
  const [step, ...ids] = args;
  const since = Date.parse(git('log', '-1', '--format=%cI', '--', ...PRODUCT, 'e2e', 'tools/seed', 'tools/dev'));
  const report = read(reportOf(step));
  const rec = recorded();
  const open = {
    'test:e2e': (e) => e.timedOut && !(e.counts?.failed > 0) && /^Open: test:e2e not run whole locally/m.test(report),
    'kpi:k1': (e) => e.timedOut && /^K1: over 240 s, 0 leaks/m.test(report),
  };
  const bad = [];
  for (const id of ids) {
    const e = rec.get(id);
    if (!e) bad.push(`${id}: no reading`);
    else if (!(Date.parse(e.at) > since)) bad.push(`${id}: the reading of ${e.at} is older than the last code`);
    else if (e.result !== 'pass' && !open[id]?.(e)) bad.push(`${id}: ${e.result}`);
  }
  if (bad.length) stop(bad.join('; '));
  return `${ids.length} readings newer than the last code`;
}

const commands = {
  report, lines, titles, awaited, seconds, shell, shots, whole, limits, reported, answered, fable, reviews, base, readings, selftest,
};
if (!commands[cmd]) stop(`usage: ${Object.keys(commands).join(' | ')}`);
console.log(`tui16-checks ${cmd}: ${commands[cmd]()}`);
