// Checks of track TPO10 (`@erp/posts-wire-meta`), written by the planning agent. Every step protects this
// file. `node autobuild/steps/tpo10-checks.mjs <mode> [step]`, from anywhere; exit 1 with one line per problem.
//
//   page <address> fetches a page of Meta as text into .tmp/meta-posting/ and prints the file's name and length
//   facts          docs/research/posting-meta.md has every request with page, day and `Confirmed`
//   judged         it also has a row for every error code the plan names, and the list for the live check
//   step <id>      the test files of the step and of all before it hold enough passing tests, nothing is
//                  skipped, `test/recorded/open.json` names exactly what later steps build, and
//                  docs/DECISIONS.md has a line of the step
//   kpi [--record] the KPI TPO10-K1: every request against a recorded answer; with --record it writes
//                  autobuild/kpi.json
//   live           tools/posts/live-meta.mjs asks exactly the questions of the research page, and has its tests
//   docs           the sections and lines of TPO10S15a are there, its report names an existing test file for each
//                  requirement, and no line of a document was deleted
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
// Also from autobuild/archive/TPO10/steps, where the closing measures the KPI again.
const root = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: here, encoding: 'utf8' }).stdout.trim();
const PKG = 'packages/posts-wire-meta';
const RESEARCH = 'docs/research/posting-meta.md';
const errors = [];
const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });

/** The requests and notices of the package, by the step that builds them. */
const KEYS = {
  TPO10S04: ['accounts', 'granted', 'facts'],
  TPO10S05: ['fb.photo', 'fb.post', 'fb.reel.start', 'fb.reel.upload', 'fb.reel.status', 'fb.reel.finish'],
  TPO10S07: ['ig.child', 'ig.container', 'ig.reel', 'ig.status', 'ig.limit', 'ig.publish'],
  TPO10S08: ['fb.look.feed', 'fb.look.reel', 'ig.look.container', 'ig.look.media', 'fb.edit', 'fb.remove', 'ig.remove'],
  TPO10S09: ['fb.notice', 'ig.notice'],
  TPO10S10: ['fb.comments.list', 'fb.comments.answer', 'fb.comments.hide', 'fb.comments.one', 'ig.comments.list', 'ig.comments.replies', 'ig.comments.one', 'ig.comments.answer', 'ig.comments.hide'],
  TPO10S11: ['fb.fields.read', 'fb.fields.write', 'fb.figures.post', 'fb.figures.reel', 'ig.figures'],
};
const ALL = Object.values(KEYS).flat();

/** Test files a step adds, with the least number of passing tests in each. */
const TESTS = {
  TPO10S02: { 'pure.test.ts': 15, 'request.test.ts': 20, 'read.test.ts': 20, 'recorded.test.ts': 1, 'recorded/run.test.ts': 12 },
  TPO10S03: { 'errors.test.ts': 60 },
  TPO10S04: { 'accounts.test.ts': 15, 'account-of.test.ts': 30 },
  TPO10S05: { 'facebook/post.test.ts': 20, 'facebook/reel.test.ts': 25 },
  TPO10S07: { 'instagram/post.test.ts': 35 },
  TPO10S07b: { 'facebook/post.test.ts': 62, 'facebook/reel.test.ts': 125 },
  TPO10S08: { 'instagram/post.test.ts': 175, 'facebook/look.test.ts': 25, 'instagram/look.test.ts': 15, 'change.test.ts': 15 },
  TPO10S08b: { 'account-of.test.ts': 150, 'accounts.test.ts': 44, 'errors.test.ts': 168, 'facebook/post.test.ts': 77, 'facebook/reel.test.ts': 244 },
  TPO10S08c: { 'errors.test.ts': 180, 'read.test.ts': 127, 'account-of.test.ts': 342, 'facebook/look.test.ts': 108, 'instagram/look.test.ts': 59 },
  TPO10S09: { 'notices.test.ts': 40 },
  TPO10S10: { 'comments.test.ts': 30, 'account-of.test.ts': 350 },
  TPO10S11: { 'figures.test.ts': 15, 'fields.test.ts': 8 },
  TPO10S12: { 'whole.test.ts': 40, 'broken.test.ts': 10 },
  TPO10S14: { 'pretended.test.ts': 425 },
  TPO10S14b: { 'caller.test.ts': 80 },
};
const ORDER = ['TPO10S02', 'TPO10S03', 'TPO10S04', 'TPO10S05', 'TPO10S07', 'TPO10S07b', 'TPO10S08', 'TPO10S08b', 'TPO10S08c', 'TPO10S09', 'TPO10S10', 'TPO10S11', 'TPO10S12', 'TPO10S14', 'TPO10S14b'];

/** Codes the research page must have a row for: those TPO10S03 names. */
const CODES = ['1', '1/2853006', '2', '3', '4', '4/2207051', '9/2207042', '10', '17', '24/2207006', '24/2207008', '25/2207050', '32', '100', '100/33', '100/2207040', '102', '190', '190/2069032', '200', '200/2069030', '200/2069031', '200/2069033', '324', '341', '352', '368', '382', '389', '459', '463', '464', '467', '506', '613', '803', '1705', '2500', '3001', '6000', '6001', '9004/2207052', '9007/2207027', '36000', '36001', '36003', '36004', '80001', '80002', '1363040', '1363127', '1363128', '1363129', '1609005', '-1', '-1/2207073', '-2/2207020'];
const CLASSES = ['refused', 'later', 'sign_in', 'not_found', 'unclear'];
const section = (text, heading) => text.split(`\n${heading}\n`)[1]?.split(/\n## /)[0] ?? '';
/** The questions of the research page: `- <key>: <question> (live tool)` or `(by hand)`. */
function questions() {
  const lines = section(read(RESEARCH), '## For the live check').split('\n').filter((l) => l.startsWith('- '));
  return lines.map((l) => {
    const m = /^- ([a-z][a-z0-9_]*): \S.*\? \((live tool|by hand)\)$/.exec(l);
    if (!m) errors.push(`"For the live check": not of the form "- <key>: <question>? (live tool|by hand)": ${l.slice(0, 80)}`);
    return { key: m?.[1], by: m?.[2] };
  });
}

/** Runs the tests under `where`; the assertions by file path below `test/`. */
function tests(where, base = PKG) {
  const out = '.tmp/tpo10-tests.json';
  mkdirSync(join(root, '.tmp'), { recursive: true });
  rmSync(join(root, out), { force: true });
  const r = run('pnpm', ['exec', 'vitest', 'run', where, '--reporter=json', `--outputFile=${out}`]);
  const result = read(out) ? JSON.parse(read(out)) : { testResults: [] };
  if (r.status !== 0) {
    errors.push(`vitest ended with ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ')}`);
    for (const f of result.testResults) for (const t of f.assertionResults) if (t.status === 'failed') errors.push(`failed: ${t.fullName}: ${(t.failureMessages[0] ?? '').split('\n')[0]}`);
  }
  const files = new Map(result.testResults.map((f) => [f.name.split(`${base}/test/`)[1], f.assertionResults]));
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
  page(address) {
    if (!/^https:\/\/(?:developers\.facebook\.com|transparency\.meta\.com)\//.test(address ?? '')) return errors.push('an address of developers.facebook.com or transparency.meta.com is needed');
    const r = run('curl', ['-sSL', '-A', 'Mozilla/5.0', '--compressed', '--max-time', '60', '-w', '\n%{http_code} %{url_effective}', address]);
    if (r.status !== 0) return errors.push(`curl ended with ${r.status}: ${r.stderr.trim()}`);
    const at = r.stdout.lastIndexOf('\n');
    const signs = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' };
    const plain = (t) => t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16))).replace(/&(lt|gt|quot|apos|nbsp|amp);/g, (_, n) => signs[n]);
    const text = plain(
      r.stdout.slice(0, at).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<(?:br|tr|p|div|li|h\d)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' '),
    ).replace(/\]\(https?:[^)]*\)/g, ']').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n');
    const file = `.tmp/meta-posting/${address.replace(/^https:\/\/[^/]+\//, '').replace(/\W+/g, '_').slice(-100)}.txt`;
    mkdirSync(join(root, '.tmp/meta-posting'), { recursive: true });
    writeFileSync(join(root, file), `${address}\n${text}\n`);
    const [status, where] = r.stdout.slice(at + 1).split(' ');
    console.log(`${file}: ${text.length} characters, ${text.split('\n').length} lines, status ${status}, ${where}${/Page Not Found/.test(text.slice(0, 3000)) ? ' NOT FOUND' : ''}`);
    if (status !== '200' || text.length < 500 || /Page Not Found/.test(text.slice(0, 3000))) errors.push('the page could not be read');
  },
  facts() {
    const text = read(RESEARCH);
    if (!text) return errors.push(`${RESEARCH} is missing`);
    for (const h of ['## Pages read', '## Requests']) if (!text.split('\n').includes(h)) errors.push(`no heading "${h}"`);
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
  judged() {
    modes.facts();
    const text = read(RESEARCH);
    for (const h of ['## Error codes', '## For the live check', '## Pages that differ']) if (!text.split('\n').includes(h)) errors.push(`no heading "${h}"`);
    const rows = section(text, '## Error codes').split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim().replace(/`/g, '')));
    for (const code of CODES) {
      const row = rows.find((c) => c[0] === code);
      if (!row) errors.push(`"Error codes" has no row whose first cell is ${code}`);
      else if (!row.some((c) => CLASSES.includes(c))) errors.push(`"Error codes", ${code}: no cell is a class (${CLASSES.join(', ')})`);
    }
    const asked = questions();
    if (asked.length < 12) errors.push(`"For the live check": ${asked.length} questions, at least 12 expected`);
    if (new Set(asked.map((q) => q.key)).size !== asked.length) errors.push('"For the live check": a key stands twice');
  },
  async live() {
    const wanted = questions().filter((q) => q.by === 'live tool').map((q) => q.key);
    if (wanted.length === 0) errors.push('the research page has no question for the live tool');
    if (!existsSync(join(root, 'tools/posts/live-meta.mjs'))) return errors.push('tools/posts/live-meta.mjs is missing');
    const { QUESTIONS } = await import(pathToFileURL(join(root, 'tools/posts/live-meta.mjs')).href);
    if (JSON.stringify(QUESTIONS) !== JSON.stringify(wanted)) errors.push(`QUESTIONS is [${QUESTIONS}], the research page asks [${wanted}]`);
    const own = (tests('tools/posts/test/live-meta.test.ts', 'tools/posts').get('live-meta.test.ts') ?? []).filter((t) => t.status === 'passed').length;
    if (own < 12) errors.push(`tools/posts/test/live-meta.test.ts: ${own} passing tests, at least 12 expected`);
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
      const isNotice = key.endsWith('.notice');
      const at = `${PKG}/test/recorded/${key}`;
      const files = existsSync(join(root, at)) ? readdirSync(join(root, at)) : [];
      const isWhole = files.includes('answer.json') && (isNotice || (files.includes('request.json') && files.some((f) => f.startsWith('error-'))));
      return !open.includes(key) && isWhole && about.length >= (isNotice ? 5 : 10) && about.every((t) => t.status === 'passed');
    });
    const value = Math.floor((good.length / ALL.length) * 1000) / 10;
    console.log(`TPO10-K1 recorded answers: ${good.length} of ${ALL.length} (${value} %)`);
    if (good.length !== ALL.length) errors.push(`without whole and passing recorded answers: ${ALL.filter((k) => !good.includes(k)).join(', ')}`);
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
    const report = read('autobuild/reports/TPO10S15a.md').split('\n');
    for (const l of ['Deploy: nothing', 'Wires:', 'Not verified:', 'For TPO1:', 'For TPO2:', 'For TPO6:', 'For TPO7:', 'For TPO9:']) if (!report.some((x) => x.startsWith(l))) errors.push(`the report has no line "${l}"`);
    for (let n = 1001; n <= 1010; n += 1) {
      const rows = report.filter((x) => x.startsWith('|') && x.includes(`Q58.${n}`));
      const named = rows.flatMap((x) => x.match(/[\w./-]+\.test\.ts\b/g) ?? []);
      if (named.length === 0 || !named.every((f) => existsSync(join(root, f)))) errors.push(`the report's table names no existing test file for Q58.${n}`);
    }
    const last = run('git', ['log', '-1', '--format=%H', '--grep=^TPO10S14']).stdout.trim() || 'HEAD';
    // What a merge of main after that step brought is main's own; the step's work is counted from there.
    const base = run('git', ['log', '-1', '--format=%H', '--first-parent', '--merges', `${last}..HEAD`]).stdout.trim() || last;
    for (const l of run('git', ['diff', '--numstat', base, '--', 'docs']).stdout.split('\n').filter(Boolean)) if (l.split('\t')[1] !== '0') errors.push(`lines deleted: ${l}`);
  },
};

const [mode, arg] = process.argv.slice(2);
if (!Object.hasOwn(modes, mode ?? '')) {
  console.error(`usage: tpo10-checks.mjs ${Object.keys(modes).join(' | ')} [step or address]`);
  process.exit(2);
}
await modes[mode](arg);
if (errors.length > 0) {
  console.error(`tpo10 ${mode} ${arg ?? ''} failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`tpo10 ${mode} ${arg ?? ''}: ok`);
