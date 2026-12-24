// Checks of track TPO10 (`@erp/posts-wire-meta`), written by the planning agent. Every step protects this
// file. `node autobuild/steps/tpo10-checks.mjs <mode> [step]`, from anywhere; exit 1 with one line per problem.
//
//   facts          docs/research/posting-meta.md has every request with page, day, `Confirmed`, and its sections
//   step <id>      the test files of the step and of all before it hold enough passing tests, nothing is
//                  skipped, `test/recorded/open.json` names exactly what later steps build, and
//                  docs/DECISIONS.md has a line of the step
//   kpi [--record] the KPI TPO10-K1: every request against a recorded answer; with --record it writes
//                  autobuild/kpi.json
//   docs           the sections and lines of TPO10S16 are there, and no line of a document was deleted
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = 'packages/posts-wire-meta';
const RESEARCH = 'docs/research/posting-meta.md';
const errors = [];
const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });

/** The requests and notices of the package, by the step that builds them. */
const KEYS = {
  TPO10S04: ['accounts', 'granted', 'facts'],
  TPO10S05: ['fb.photo', 'fb.post'],
  TPO10S06: ['fb.reel.start', 'fb.reel.upload', 'fb.reel.status', 'fb.reel.finish'],
  TPO10S07: ['ig.child', 'ig.container', 'ig.reel', 'ig.status', 'ig.limit', 'ig.publish'],
  TPO10S08: ['fb.look.feed', 'fb.look.reel', 'ig.look.container', 'ig.look.media', 'fb.edit', 'fb.remove', 'ig.remove'],
  TPO10S09: ['fb.notice', 'ig.notice'],
  TPO10S10: ['fb.comments.list', 'fb.comments.answer', 'fb.comments.hide', 'fb.fields.read', 'fb.fields.write', 'ig.comments.list', 'ig.comments.replies', 'ig.comments.one', 'ig.comments.answer', 'ig.comments.hide'],
  TPO10S11: ['fb.figures.post', 'fb.figures.reel', 'ig.figures'],
};
const ALL = Object.values(KEYS).flat();

/** Test files a step adds, with the least number of passing tests in each. */
const TESTS = {
  TPO10S02: { 'pure.test.ts': 15, 'request.test.ts': 20, 'read.test.ts': 20, 'recorded.test.ts': 1, 'recorded/run.test.ts': 12 },
  TPO10S03: { 'errors.test.ts': 60 },
  TPO10S04: { 'accounts.test.ts': 15, 'account-of.test.ts': 30 },
  TPO10S05: { 'facebook/post.test.ts': 20 },
  TPO10S06: { 'facebook/reel.test.ts': 25 },
  TPO10S07: { 'instagram/post.test.ts': 35 },
  TPO10S08: { 'facebook/look.test.ts': 25, 'instagram/look.test.ts': 15, 'change.test.ts': 15 },
  TPO10S09: { 'notices.test.ts': 40 },
  TPO10S10: { 'comments.test.ts': 35 },
  TPO10S11: { 'figures.test.ts': 15 },
  TPO10S12: { 'whole.test.ts': 40, 'broken.test.ts': 10 },
  TPO10S14: { 'pretended.test.ts': 40 },
};
const ORDER = ['TPO10S02', 'TPO10S03', 'TPO10S04', 'TPO10S05', 'TPO10S06', 'TPO10S07', 'TPO10S08', 'TPO10S09', 'TPO10S10', 'TPO10S11', 'TPO10S12', 'TPO10S14'];

/** Runs the tests under `where`; the assertions by file path below `test/`. */
function tests(where) {
  const out = '.tmp/tpo10-tests.json';
  mkdirSync(join(root, '.tmp'), { recursive: true });
  rmSync(join(root, out), { force: true });
  const r = run('pnpm', ['exec', 'vitest', 'run', where, '--reporter=json', `--outputFile=${out}`]);
  const result = read(out) ? JSON.parse(read(out)) : { testResults: [] };
  if (r.status !== 0) {
    errors.push(`vitest ended with ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ')}`);
    for (const f of result.testResults) for (const t of f.assertionResults) if (t.status === 'failed') errors.push(`failed: ${t.fullName}: ${(t.failureMessages[0] ?? '').split('\n')[0]}`);
  }
  const files = new Map(result.testResults.map((f) => [f.name.split(`${PKG}/test/`)[1], f.assertionResults]));
  for (const [file, all] of files) for (const t of all) if (t.status !== 'passed' && t.status !== 'failed') errors.push(`test/${file}: "${t.fullName}" is ${t.status}`);
  return files;
}
/** The steps the run gave up: later ones are not judged by them. */
const leftOut = () => {
  const states = JSON.parse(read('autobuild/state.json') || '{}').steps ?? {};
  return ORDER.filter((s) => ['blocked', 'skipped'].includes(states[s]?.status));
};
/** `open.json` holds exactly the keys that no step in `done` builds. */
function openIs(done) {
  const text = read(`${PKG}/test/recorded/open.json`);
  if (!text) return errors.push(`${PKG}/test/recorded/open.json is missing`);
  const expected = Object.entries(KEYS).flatMap(([s, keys]) => (done.includes(s) ? [] : keys)).sort();
  const found = [...JSON.parse(text)].sort();
  if (JSON.stringify(found) !== JSON.stringify(expected)) errors.push(`open.json holds [${found.join(', ')}], expected [${expected.join(', ')}]`);
}

const modes = {
  facts() {
    const text = read(RESEARCH);
    if (!text) return errors.push(`${RESEARCH} is missing`);
    for (const h of ['## Pages read', '## Requests', '## Error codes', '## For the live check', '## Pages that differ']) if (!text.split('\n').includes(h)) errors.push(`no heading "${h}"`);
    for (const key of ALL) {
      const part = text.split(`\n### ${key}\n`)[1]?.split(/\n##+ /)[0];
      if (part === undefined) {
        errors.push(`no section "### ${key}"`);
        continue;
      }
      for (const [name, form] of [
        ['Page', /^- Page: https:\/\/developers\.facebook\.com\/\S+/m],
        ['Read', /^- Read: 20\d\d-\d\d-\d\d$/m],
        ['Confirmed', /^- Confirmed: (?:yes|no)\b/m],
        ['Answer', /^- Answer:/m],
        ['Missing', /^- Must be there:/m],
      ]) if (!form.test(part)) errors.push(`### ${key}: no line "- ${name === 'Missing' ? 'Must be there' : name}: ..." in its form`);
      if (/^- Confirmed: no\b/m.test(part) && !/^- Not confirmed: \S/m.test(part)) errors.push(`### ${key}: "Confirmed: no" without a line "- Not confirmed: <what>"`);
    }
  },
  step(id) {
    if (!ORDER.includes(id)) return errors.push(`no such step: ${id}`);
    const without = leftOut().filter((s) => s !== id);
    const until = ORDER.slice(0, ORDER.indexOf(id) + 1).filter((s) => !without.includes(s));
    const files = tests(PKG);
    for (const s of until) {
      for (const [file, least] of Object.entries(TESTS[s])) {
        const own = (files.get(file) ?? []).filter((t) => t.status === 'passed').length;
        if (own < least) errors.push(`test/${file} of ${s}: ${own} passing tests, at least ${least} expected`);
      }
    }
    openIs(until);
    if (!new RegExp(`^- ${id}\\b`, 'm').test(read('docs/DECISIONS.md'))) errors.push(`docs/DECISIONS.md has no line "- ${id}: ..."`);
  },
  kpi(flag) {
    const files = tests(`${PKG}/test/recorded.test.ts`);
    const open = JSON.parse(read(`${PKG}/test/recorded/open.json`) || JSON.stringify(ALL));
    const own = files.get('recorded.test.ts') ?? [];
    const good = ALL.filter((key) => {
      const about = own.filter((t) => t.fullName.includes(`[${key}]`));
      return !open.includes(key) && about.length > 0 && about.every((t) => t.status === 'passed');
    });
    const value = Math.floor((good.length / ALL.length) * 1000) / 10;
    console.log(`TPO10-K1 recorded answers: ${good.length} of ${ALL.length} (${value} %)`);
    if (good.length !== ALL.length) errors.push(`without a passing recorded answer: ${ALL.filter((k) => !good.includes(k)).join(', ')}`);
    if (flag === '--record') {
      const all = JSON.parse(read('autobuild/kpi.json') || '{}');
      all['TPO10-K1'] = { value, target: '100 %', pass: good.length === ALL.length, detail: `${good.length} of ${ALL.length} requests and notices of packages/posts-wire-meta against recorded answers; Meta was not called` };
      writeFileSync(join(root, 'autobuild/kpi.json'), `${JSON.stringify(all, null, 2)}\n`);
    }
  },
  docs() {
    for (const [file, line] of [
      ['docs/ARCHITECTURE.md', '## Posts on channels: the wire for Facebook and Instagram (track TPO10)'],
      ['docs/HOWTO.md', '## Move the posting wire of Meta to a new API version'],
      ['docs/BUILD_REPORT.md', '## Final build, track TPO10'],
    ]) if (!read(file).split('\n').includes(line)) errors.push(`${file} has no line "${line}"`);
    if (!/^posts-wire-meta +-> posts\b/m.test(read('docs/ARCHITECTURE.md'))) errors.push('the import list of docs/ARCHITECTURE.md has no line "posts-wire-meta -> posts"');
    if (!read('docs/HUMAN_TODO.md').includes('node tools/posts/live-meta.mjs')) errors.push('docs/HUMAN_TODO.md, 12.TPO-8, does not name `node tools/posts/live-meta.mjs`');
    const report = read('autobuild/reports/TPO10S16.md').split('\n');
    for (const l of ['Deploy: nothing', 'For TPO1:', 'For TPO2:', 'For TPO6:']) if (!report.some((x) => x.startsWith(l))) errors.push(`the report has no line "${l}"`);
    const base = run('git', ['log', '-1', '--format=%H', '--grep=^TPO10S15']).stdout.trim() || 'HEAD';
    for (const l of run('git', ['diff', '--numstat', base, '--', 'docs']).stdout.split('\n').filter(Boolean)) if (l.split('\t')[1] !== '0') errors.push(`lines deleted: ${l}`);
  },
};

const [mode, arg] = process.argv.slice(2);
if (!Object.hasOwn(modes, mode ?? '')) {
  console.error(`usage: tpo10-checks.mjs ${Object.keys(modes).join(' | ')} [step]`);
  process.exit(2);
}
modes[mode](arg);
if (errors.length > 0) {
  console.error(`tpo10 ${mode} ${arg ?? ''} failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`tpo10 ${mode} ${arg ?? ''}: ok`);
