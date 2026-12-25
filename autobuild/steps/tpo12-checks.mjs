// Checks of track TPO12 (`@erp/posts-wire-google`), written by the planning agent after those of TPO10. Every
// step protects this file. `node autobuild/steps/tpo12-checks.mjs <mode> [step]`, from anywhere; exit 1 with one
// line per problem.
//
//   page <address> fetches a page of Google's documentation as text into .tmp/google-posting/
//   facts          docs/research/posting-google.md has every request with quote, page, day and `Confirmed`, a row
//                  with its source for every error, limit and state the plan names, and the list for the live
//                  check; TPO12S01 has its lines in docs/DECISIONS.md and in its report
//   contract [id]  TPO12S01b, or TPO12S02c when it is named, changed only the three files of packages/posts, and the
//                  tests of both hold
//   verified <id>  autobuild/reports/<id>.verify.md, written by the session, says `Verify: exit 0` in its last block,
//                  on the build commit of the step or on a later one of this branch, after the red run of the first;
//                  for TPO12S08, that the files outside autobuild/ are still those its own run saw
//   run TPO12S08   runs the full verify and writes that block; its log is .tmp/tpo12-verify.log, whose last line is
//                  `TPO12-EXIT <n>`
//   step <id>      the test files of the step and of all before it hold enough passing tests and the names their
//                  briefs put in square brackets, nothing is skipped, all of the package's in 30 s; `test/recorded/open.json` names exactly what later
//                  steps build; the recorded files say of their source what the research page says; and
//                  docs/DECISIONS.md has a line of the step
//   kpi [--record] the KPI TPO12-K1: every request against a recorded answer; with --record it writes
//                  autobuild/kpi.json
//   live           tools/posts/live-google.mjs asks exactly the questions of the research page, and has its tests by name
//   docs           the sections and lines of TPO12S08 are there, and no line of a document was deleted (the research page may change)
import { spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = 'packages/posts-wire-google';
const RESEARCH = 'docs/research/posting-google.md';
const errors = [];
const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });

/** The requests of the package, by the step that builds them. */
const KEYS = {
  TPO12S03: ['accounts', 'places', 'place', 'post.standard', 'post.call', 'post.offer', 'post.event'],
  TPO12S05: ['look.one', 'look.list', 'edit', 'remove'],
};
const ALL = Object.values(KEYS).flat();

/** Test files a step adds, with the least number of passing tests in each. */
const TESTS = {
  TPO12S02: { 'pure.test.ts': 15, 'request.test.ts': 20, 'read.test.ts': 20, 'recorded.test.ts': 1, 'recorded/run.test.ts': 15 },
  TPO12S02b: { 'errors.test.ts': 40 },
  TPO12S02c: { 'errors.test.ts': 108, 'request.test.ts': 70, 'read.test.ts': 145, 'recorded/run.test.ts': 125 },
  TPO12S03: { 'accounts.test.ts': 30, 'account-of.test.ts': 27, 'post.test.ts': 35 },
  TPO12S03b: { 'request.test.ts': 105, 'accounts.test.ts': 73, 'account-of.test.ts': 58, 'post.test.ts': 148, 'recorded/run.test.ts': 160 },
  TPO12S05: { 'look.test.ts': 30, 'change.test.ts': 20, 'wire.test.ts': 4 },
  TPO12S06a: { 'pretended.test.ts': 196 },
  TPO12S06a2: { 'caller.test.ts': 20 },
  TPO12S06b: { 'whole.test.ts': 20, 'broken.test.ts': 10, 'look.test.ts': 115, 'change.test.ts': 85, 'wire.test.ts': 8 },
};
const ORDER = Object.keys(TESTS);
/** What stands in square brackets in the names of tests, with the least number of passing ones; 1 where none is given. */
const NAMES = {
  TPO12S02c: ['recorded/run.test.ts', Object.fromEntries(['status alone', 'other 2xx', '4xx with an empty object', 'scalar as empty', 'throws at null', 'gone under 200', 'gone under 500', 'foreign word as refusal', 'foreign word as code', 'member twice', 'BOM', 'blanks', 'raw query', 'inherited header', 'hidden member'].map((name) => [name, 1]))],
  TPO12S03b: ['recorded/run.test.ts', { 'throws at a missing member': 1, 'throws at another kind': 1, 'reason as code': 1, 'gone at any 404': 1 }],
  TPO12S06a: ['pretended.test.ts', { 'at once': 86, '7 minutes': 86, strict: 12, headers: 1, 'refused text': 1, 'oldest first': 1, 'button learn_more': 1, 'button book': 1, 'button call': 1, event: 1, language: 1, 'link of a post': 1, 'link of an offer': 1, places: 1, 'two companies': 1 }],
  TPO12S06a2: ['caller.test.ts', { 'caller words': 1, 'caller link': 1, 'caller picture': 1, 'caller no words': 1, 'caller offer': 1, 'caller offer no address': 1, 'caller 429': 1, 'caller signed out': 1, 'late 90 minutes': 1, 'late post': 1, 'late answer': 1, rejected: 1, 'same words last week': 1, 'two that fit': 1, 'broken at null': 1, 'broken at now': 1, 'broken processing': 1, 'broken early': 1, 'broken no words': 1, 'broken link': 1 }],
};
const STAGES = ['at once', '7 minutes'];
/** The same of tools/posts/test/live-google.test.ts, each at least once. */
const LIVE = ['good run', 'no argument', 'missing variable', 'arguments', 'in CI', 'wrong place', 'foreign request', 'token form', 'one post first', '20 minutes', 'signed out', 'lost and found', 'lost and late', 'lost for good', 'stopped', 'error in the middle', 'foreign post', 'unreadable list', 'empty object', 'strange id', 'pause', 'offer button', 'earlier run', 'clean', 'nothing secret'];
/** Cases of `@erp/posts/stand-in/contract` that a stage can lose without a word: in both stages of TPO12S06a. */
const CASES = ['text: every account is found, on all pages', 'text: an offer arrives as one', 'text: a look goes through all pages', 'text: the facts of the account are told'];

/** The answers `## Errors` of the research page must have a row for. */
const CODES = ['401 UNAUTHENTICATED', '403 PERMISSION_DENIED', '403 quota 0', '429 quota 0', '429 RESOURCE_EXHAUSTED', '404 NOT_FOUND', '404 NOT_FOUND at create', '404 NOT_FOUND of a place', '400 INVALID_ARGUMENT', '400 FAILED_PRECONDITION', '409', '408', '5xx', '2xx with error'];
/** Google's documentation: the only addresses this track opens. */
const PAGE = /^https:\/\/(?:developers\.google\.com|support\.google\.com|docs\.cloud\.google\.com|google\.aip\.dev)\//;
/** First cells of the tables `## Limits` and `## States`. */
const LIMITS = ['text', 'heading', 'code', 'terms', 'picture smallest', 'picture formats', 'picture largest', 'picture number', 'calls a minute', 'id form', 'page token length'];
const STATES = ['LIVE', 'RECURRING', 'PROCESSING', 'SCHEDULED', 'REJECTED', 'LOCAL_POST_STATE_UNSPECIFIED'];
/** Questions that a step after TPO12S01 adds to the research page. */
const ASKED = { place_by_name: 'by hand', place_no_right: 'by hand', managed_places: 'by hand', offer_button: 'live tool', offer_button_shown: 'by hand' };
const DAY = /^20\d\d-\d\d-\d\d$/;
const CLASSES = ['refused', 'later', 'sign_in', 'not_found', 'unclear'];
const section = (text, heading) => text.split(`\n${heading}\n`)[1]?.split(/\n## /)[0] ?? '';
/** The rows of the table under a heading of the research page, their cells without the signs for code. */
const rowsOf = (heading) => section(read(RESEARCH), heading).split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim().replace(/`/g, '')));
/** What a row says of its source: the page, the day, yes or no; null when one of them is missing. */
function sourceOf(row) {
  const page = row?.find((c) => PAGE.test(c))?.split(/\s/)[0];
  const day = row?.find((c) => DAY.test(c));
  const confirmed = row?.find((c) => c === 'yes' || c === 'no');
  return page && day && confirmed ? { page, read: day, confirmed: confirmed === 'yes' } : null;
}
/** The rows named in `names` are there, each with its source. */
function sourced(heading, names) {
  const rows = rowsOf(heading);
  for (const name of names) {
    const row = rows.find((c) => c[0] === name);
    if (!row) errors.push(`"${heading}" has no row whose first cell is ${name}`);
    else if (!sourceOf(row)) errors.push(`"${heading}", ${name}: page, day read, or "yes"/"no" is missing`);
  }
  return rows;
}
/** Which row of `## Errors` a recorded answer belongs to; null: none. */
function rowNameOf(key, { status, body }) {
  const error = body?.error;
  if (status === 408) return '408';
  if (status === 409) return '409';
  if (status >= 500) return '5xx';
  if (status >= 200 && status < 300) return error === undefined ? null : '2xx with error';
  if (error === null || typeof error !== 'object') return null;
  const isNoQuota = Array.isArray(error.details) && error.details.some((d) => d?.metadata?.quota_limit_value === '0');
  if (isNoQuota) return `${status} quota 0`;
  // The page of the plain row speaks of a post: a create and a place asked by its name have rows of their own.
  const where = key === 'place' ? ' of a place' : key.startsWith('post.') ? ' at create' : '';
  return `${status} ${error.status}${status === 404 ? where : ''}`;
}
/** Every recorded file says of its source what the research page says: its section, or its row in `## Errors`. */
function marks() {
  const rows = rowsOf('## Errors');
  for (const key of ALL) {
    const at = `${PKG}/test/recorded/${key}`;
    if (!existsSync(join(root, at))) continue;
    const part = read(RESEARCH).split(`\n### ${key}\n`)[1]?.split(/\n##+ /)[0] ?? '';
    const own = { page: /^- Page: (\S+)/m.exec(part)?.[1], read: /^- Read: (\S+)/m.exec(part)?.[1], confirmed: /^- Confirmed: yes\b/m.test(part) };
    for (const name of readdirSync(join(root, at)).filter((f) => f.endsWith('.json'))) {
      let file;
      try {
        file = JSON.parse(read(`${at}/${name}`));
      } catch {
        errors.push(`${at}/${name} is no JSON`);
        continue;
      }
      if (name.startsWith('answer-')) {
        if (file.confirmed !== false) errors.push(`${at}/${name}: a variant made up here is "confirmed": false`);
        continue;
      }
      if (!name.startsWith('error')) {
        // Both ways: a file left at `false` beside a section that says yes is as wrong as a `true` nobody read.
        if (part === '' && file.confirmed !== false) errors.push(`${at}/${name}: "confirmed" is not false, but the research page has no section "### ${key}"`);
        for (const member of part === '' ? [] : ['page', 'read', 'confirmed']) if (file[member] !== own[member]) errors.push(`${at}/${name}: "${member}" is ${file[member]}, but the section "### ${key}" says ${own[member]}`);
        continue;
      }
      const row = rowNameOf(key, file.answer ?? {});
      const source = sourceOf(rows.find((c) => c[0] === row));
      if (file.confirmed === true && (!source?.confirmed || source.page !== file.page)) errors.push(`${at}/${name}: "confirmed": true, but the row "${row}" of "## Errors" says ${source ? `${source.confirmed ? 'yes' : 'no'}, ${source.page}` : 'nothing'}`);
    }
  }
}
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
  const out = '.tmp/tpo12-tests.json';
  mkdirSync(join(root, '.tmp'), { recursive: true });
  rmSync(join(root, out), { force: true });
  const r = run('pnpm', ['exec', 'vitest', 'run', where, '--reporter=json', `--outputFile=${out}`]);
  const result = read(out) ? JSON.parse(read(out)) : { testResults: [] };
  if (r.status !== 0) {
    errors.push(`vitest ended with ${r.status}: ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | ')}`);
    for (const f of result.testResults) for (const t of f.assertionResults) if (t.status === 'failed') errors.push(`failed: ${t.fullName}: ${(t.failureMessages[0] ?? '').split('\n')[0]}`);
  }
  const span = Math.max(0, ...result.testResults.map((f) => f.endTime)) - Math.min(...result.testResults.map((f) => f.startTime));
  if (where === PKG && span > 30_000) errors.push(`the tests of ${PKG} took ${Math.round(span / 1000)} s, more than 30 s`);
  const files = new Map(result.testResults.map((f) => [f.name.split(`${base}/test/`)[1], f.assertionResults]));
  for (const [file, all] of files) for (const t of all) if (t.status !== 'passed' && t.status !== 'failed') errors.push(`test/${file}: "${t.fullName}" is ${t.status}`);
  return files;
}
/** Each name of `wanted` stands in square brackets in the names of so many passing tests. */
function named(file, all, wanted) {
  for (const [name, least] of Object.entries(wanted)) {
    const many = all.filter((t) => t.status === 'passed' && t.fullName.includes(`[${name}]`)).length;
    if (many < least) errors.push(`${file}: ${many} passing tests with [${name}] in their name, at least ${least} expected`);
  }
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

/** The step that runs the full verify itself, before its work is committed. */
const ITS_OWN = 'TPO12S08';
const LOG = '.tmp/tpo12-verify.log';
/** The hash of every file outside autobuild/, of a commit or of the working tree. The index of the session stays as it is. */
function treeOf(commit) {
  mkdirSync(join(root, '.tmp'), { recursive: true });
  const index = join(root, '.tmp/tpo12-tree.index');
  rmSync(index, { force: true });
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, GIT_INDEX_FILE: index } });
    if (r.status !== 0) throw new Error(`git ${args[0]} ended with ${r.status}: ${r.stderr.trim()}`);
    return r.stdout.trim();
  };
  git('read-tree', commit ?? 'HEAD');
  if (!commit) git('add', '-A');
  git('rm', '-r', '-q', '-f', '--cached', '--ignore-unmatch', 'autobuild');
  const tree = git('write-tree');
  rmSync(index, { force: true });
  return tree;
}

const modes = {
  page(address) {
    if (!PAGE.test(address ?? '')) return errors.push('an address of developers.google.com, support.google.com, docs.cloud.google.com or google.aip.dev is needed');
    const r = run('curl', ['-sSL', '-A', 'Mozilla/5.0', '--compressed', '--max-time', '60', '-w', '\n%{http_code} %{url_effective}', address]);
    if (r.status !== 0) return errors.push(`curl ended with ${r.status}: ${r.stderr.trim()}`);
    const at = r.stdout.lastIndexOf('\n');
    const signs = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' };
    const plain = (t) => t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16))).replace(/&(lt|gt|quot|apos|nbsp|amp);/g, (_, n) => signs[n]);
    const text = plain(
      r.stdout.slice(0, at).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<(?:br|tr|p|div|li|h\d)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, ' '),
    ).replace(/\]\(https?:[^)]*\)/g, ']').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n');
    const file = `.tmp/google-posting/${address.replace(/^https:\/\/[^/]+\//, '').replace(/\W+/g, '_').slice(-100)}.txt`;
    mkdirSync(join(root, '.tmp/google-posting'), { recursive: true });
    writeFileSync(join(root, file), `${address}\n${text}\n`);
    const [status, where] = r.stdout.slice(at + 1).split(' ');
    console.log(`${file}: ${text.length} characters, ${text.split('\n').length} lines, status ${status}, ${where}${/Page Not Found/.test(text.slice(0, 3000)) ? ' NOT FOUND' : ''}`);
    if (status !== '200' || text.length < 500 || /Page Not Found/.test(text.slice(0, 3000))) errors.push('the page could not be read');
  },
  facts() {
    const text = read(RESEARCH);
    if (!text) return errors.push(`${RESEARCH} is missing`);
    for (const h of ['## Pages', '## Requests', '## States', '## Limits', '## Errors', '## Rules of use', '## Pages that differ', '## For the live check']) if (!text.split('\n').includes(h)) errors.push(`no heading "${h}"`);
    for (const key of ALL) {
      const part = text.split(`\n### ${key}\n`)[1]?.split(/\n##+ /)[0];
      if (part === undefined) {
        errors.push(`no section "### ${key}"`);
        continue;
      }
      for (const [name, form] of [
        ['Page', /^- Page: https:\/\/(?:developers|support)\.google\.com\/\S+/m],
        ['Quote', /^- Quote: "[^"\n]{10,}/m],
        ['Read', /^- Read: 20\d\d-\d\d-\d\d$/m],
        ['Confirmed', /^- Confirmed: (?:yes|no)\b/m],
        ['Answer', /^- Answer:/m],
        ['Missing', /^- Must be there:/m],
      ]) if (!form.test(part)) errors.push(`### ${key}: no line "- ${name === 'Missing' ? 'Must be there' : name}: ..." in its form`);
      if (/^- Confirmed: no\b/m.test(part) && !/^- Not confirmed: \S/m.test(part)) errors.push(`### ${key}: "Confirmed: no" without a line "- Not confirmed: <what>"`);
    }
    const rows = sourced('## Errors', CODES);
    for (const code of CODES) {
      const row = rows.find((c) => c[0] === code);
      if (row && !row.some((c) => CLASSES.includes(c))) errors.push(`"Errors", ${code}: no cell is a class (${CLASSES.join(', ')})`);
    }
    sourced('## Limits', LIMITS);
    sourced('## States', STATES);
    const places = text.split('\n### places\n')[1]?.split(/\n##+ /)[0] ?? '';
    for (const [where, part, words] of [
      ['### places', places, ['the response returns only locations directly owned by that account']],
      ['## Pages that differ', section(text, '## Pages that differ'), ['choices.0.link', 'choices.1.unless']],
      ['## Rules of use', section(text, '## Rules of use'), ['Google My Business API', 'My Business Account Management API', 'My Business Business Information API']],
    ]) for (const w of words) if (!part.includes(w)) errors.push(`"${where}" does not say "${w}" (brief of TPO12S06a)`);
    if (!/^- TPO12S01:/m.test(read('docs/DECISIONS.md'))) errors.push('docs/DECISIONS.md has no line "- TPO12S01: ..."');
    const said = read('autobuild/reports/TPO12S01.md').split('\n');
    for (const l of ['For TPO9:', 'For TPO1:', 'For TPO2:']) if (!said.some((x) => x.startsWith(l))) errors.push(`autobuild/reports/TPO12S01.md has no line "${l}"`);
    const asked = questions();
    if (asked.length < 12) errors.push(`"For the live check": ${asked.length} questions, at least 12 expected`);
    for (const [key, by] of Object.entries(ASKED)) if (!asked.some((q) => q.key === key && q.by === by)) errors.push(`"For the live check": no question "${key}" (${by})`);
    if (new Set(asked.map((q) => q.key)).size !== asked.length) errors.push('"For the live check": a key stands twice');
  },
  contract(id = 'TPO12S01b') {
    if (!['TPO12S01b', 'TPO12S02c'].includes(id)) return errors.push(`no step that changes packages/posts: ${id}`);
    const own = ['src/stand-in/sending.ts', 'src/stand-in/contract-beside.ts', 'test/stand-in/removed.test.ts'].map((f) => `packages/posts/${f}`);
    // What came with a merge of TPO9 is no work of this step: only its own commit and the working tree count.
    const commits = run('git', ['log', '--no-merges', '--format=%H', '--grep=^TPO12S', '--', 'packages/posts']).stdout.split('\n').filter(Boolean);
    const of = (args) => run('git', args).stdout.split('\n').filter(Boolean);
    const changed = [...of(['diff', '--name-only', 'HEAD', '--', 'packages/posts']), ...of(['ls-files', '--others', '--exclude-standard', '--', 'packages/posts']), ...commits.flatMap((c) => of(['show', '--name-only', '--format=', c, '--', 'packages/posts']))];
    for (const f of new Set(changed)) if (!own.includes(f)) errors.push(`${f} is no file of TPO12S01b and TPO12S02c`);
    const sending = read(own[0]);
    for (const member of ['removedIsEmpty?: true', 'someId?: string']) if (!sending.includes(member)) errors.push(`Stage has no member "${member}"`);
    const passed = [...tests('packages/posts/test/stand-in', 'packages/posts')].map(([f, all]) => [f, all.filter((t) => t.status === 'passed').length]);
    const count = Object.fromEntries(passed);
    for (const [f, least] of [['stand-in/removed.test.ts', id === 'TPO12S02c' ? 33 : 6], ['stand-in/sending.test.ts', 100], ['stand-in/beside.test.ts', 20]]) if ((count[f] ?? 0) < least) errors.push(`test/${f}: ${count[f] ?? 0} passing tests, at least ${least} expected`);
    if (!new RegExp(`^- ${id}\\b`, 'm').test(read('docs/DECISIONS.md'))) errors.push(`docs/DECISIONS.md has no line "- ${id}: ..."`);
  },
  async live() {
    const wanted = questions().filter((q) => q.by === 'live tool').map((q) => q.key);
    if (wanted.length === 0) errors.push('the research page has no question for the live tool');
    if (!existsSync(join(root, 'tools/posts/live-google.mjs'))) return errors.push('tools/posts/live-google.mjs is missing');
    const { QUESTIONS } = await import(pathToFileURL(join(root, 'tools/posts/live-google.mjs')).href);
    if (JSON.stringify(QUESTIONS) !== JSON.stringify(wanted)) errors.push(`QUESTIONS is [${QUESTIONS}], the research page asks [${wanted}]`);
    const own = tests('tools/posts/test/live-google.test.ts', 'tools/posts').get('live-google.test.ts') ?? [];
    named('tools/posts/test/live-google.test.ts', own, Object.fromEntries(LIVE.map((name) => [name, 1])));
  },
  verified(id) {
    const step = JSON.parse(read('autobuild/plan.json')).steps.find((s) => s.id === id);
    if (!step) return errors.push(`no such step: ${id}`);
    const file = `autobuild/reports/${id}.verify.md`;
    if (!read(file)) return errors.push(`${file} is missing: no full verify of ${id} yet`);
    const subject = `${id}: ${step.title}`;
    const log = run('git', ['log', '--format=%H%x09%s']).stdout.split('\n').map((l) => l.split('\t'));
    const build = log.find(([, title]) => title === subject)?.[0];
    if (!build && id !== ITS_OWN) return errors.push(`git log has no commit "${subject}"`);
    const lines = read(file).split('\n').map((l) => l.trimEnd());
    const starts = lines.flatMap((l, i) => (l.startsWith('Commit:') ? [i] : []));
    const blocks = starts.map((from, i) => {
      const own = lines.slice(from, starts[i + 1]);
      const name = /^Commit: ([0-9a-f]{7,40})$/.exec(own[0])?.[1];
      const commit = name && run('git', ['rev-parse', '--verify', '--quiet', `${name}^{commit}`]).stdout.trim();
      return { own, commit };
    });
    const last = blocks.at(-1);
    if (!last) return errors.push(`${file} has no line "Commit: <hash>"`);
    const isIn = (a, b) => run('git', ['merge-base', '--is-ancestor', a, b]).status === 0;
    if (!last.commit) errors.push(`${file}: the last block names no commit of this repository`);
    else if (id === ITS_OWN) {
      if (!isIn(last.commit, 'HEAD')) errors.push(`${file}: ${last.commit.slice(0, 9)} is no commit of this branch`);
      const tree = last.own.flatMap((l) => /^Tree: ([0-9a-f]{40})$/.exec(l)?.[1] ?? []);
      if (tree.length !== 1) errors.push(`${file}: the last block has no line "Tree: <hash>"; the mode run writes it`);
      else if (tree[0] !== treeOf(build)) errors.push(`${file}: a file outside autobuild/ changed after the run: run it again`);
    } else if (last.commit !== build) {
      if (!isIn(build, last.commit) || !isIn(last.commit, 'HEAD')) errors.push(`${file}: ${last.commit.slice(0, 9)} is neither the build commit ${build.slice(0, 9)} nor a later one of this branch`);
      if (!blocks.some((b) => b.commit === build)) errors.push(`${file}: no block for the build commit ${build.slice(0, 9)} stands before the later run`);
    }
    for (const word of ['Start:', 'End:']) if (!last.own.some((l) => l.startsWith(word))) errors.push(`${file}: the last block has no line "${word}"`);
    const said = last.own.filter((l) => l.startsWith('Verify:'));
    if (said.length !== 1 || said[0] !== 'Verify: exit 0') errors.push(`${file}: the last block says "${said.join(' / ') || 'nothing of Verify'}", not "Verify: exit 0"`);
    for (const l of last.own.filter((x) => x.startsWith('Red:'))) errors.push(`${file}: ${l}`);
  },
  run(id) {
    if (id !== ITS_OWN) return errors.push(`only ${ITS_OWN} runs the full verify itself`);
    const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const [commit, tree, start] = [run('git', ['rev-parse', 'HEAD']).stdout.trim(), treeOf(), now()];
    mkdirSync(join(root, '.tmp'), { recursive: true });
    const log = openSync(join(root, LOG), 'w');
    const { status } = spawnSync('pnpm', ['verify'], { cwd: root, stdio: ['ignore', log, log] });
    closeSync(log);
    // Vitest names each red test in a line of its own: ` FAIL  <project> <file> > <test>`.
    const red = [...new Set(read(LOG).replace(/\u001b\[[0-9;]*m/g, '').split('\n').filter((l) => /^\s*FAIL\s+\S/.test(l)).map((l) => `Red: ${l.replace(/^\s*FAIL\s+/, '').trim()}`))];
    const code = status ?? 1;
    const file = join(root, `autobuild/reports/${id}.verify.md`);
    const before = existsSync(file) ? readFileSync(file, 'utf8').trimEnd() : `# Full verify of ${id}`;
    const block = [`Commit: ${commit}`, `Tree: ${tree}`, `Start: ${start}`, `End: ${now()}`, `Verify: exit ${code}`, ...(code === 0 ? [] : red)];
    writeFileSync(file, `${before}\n\n${block.join('\n')}\n`);
    // Last of all: whoever waits for this line finds the block written.
    appendFileSync(join(root, LOG), `\nTPO12-EXIT ${code}\n`);
    if (code !== 0) errors.push(`pnpm verify ended with ${code}: ${LOG}`);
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
    for (const s of until) if (NAMES[s]) named(`test/${NAMES[s][0]} of ${s}`, files.get(NAMES[s][0]) ?? [], NAMES[s][1]);
    if (until.includes('TPO12S06a')) {
      const passed = (files.get('pretended.test.ts') ?? []).filter((t) => t.status === 'passed');
      for (const name of CASES) for (const stage of STAGES) if (!passed.some((t) => t.fullName.includes(`[${stage}]`) && t.fullName.includes(name))) errors.push(`test/pretended.test.ts: the case "${name}" does not pass in the stage [${stage}]`);
    }
    openIs(until);
    marks();
    if (!new RegExp(`^- ${id}\\b`, 'm').test(read('docs/DECISIONS.md'))) errors.push(`docs/DECISIONS.md has no line "- ${id}: ..."`);
  },
  kpi(flag) {
    const files = tests(`${PKG}/test/recorded.test.ts`);
    const open = JSON.parse(read(`${PKG}/test/recorded/open.json`) || JSON.stringify(ALL));
    const own = files.get('recorded.test.ts') ?? [];
    const good = ALL.filter((key) => {
      const about = own.filter((t) => t.fullName.includes(`[${key}]`));
      const at = `${PKG}/test/recorded/${key}`;
      const files = existsSync(join(root, at)) ? readdirSync(join(root, at)) : [];
      const isWhole = files.includes('answer.json') && files.includes('request.json') && files.some((f) => f.startsWith('error-'));
      return !open.includes(key) && isWhole && about.length >= 10 && about.every((t) => t.status === 'passed');
    });
    const value = Math.floor((good.length / ALL.length) * 1000) / 10;
    console.log(`TPO12-K1 recorded answers: ${good.length} of ${ALL.length} (${value} %)`);
    if (good.length !== ALL.length) errors.push(`without whole and passing recorded answers: ${ALL.filter((k) => !good.includes(k)).join(', ')}`);
    if (flag === '--record') {
      const all = JSON.parse(read('autobuild/kpi.json') || '{}');
      all['TPO12-K1'] = { value, target: '100 %', pass: good.length === ALL.length, detail: `${good.length} of ${ALL.length} requests of packages/posts-wire-google against recorded answers; Google was not called` };
      writeFileSync(join(root, 'autobuild/kpi.json'), `${JSON.stringify(all, null, 2)}\n`);
    }
  },
  docs() {
    for (const [file, line] of [
      ['docs/ARCHITECTURE.md', '## Posts on channels: the wire for Google Business Profile (track TPO12)'],
      ['docs/BUILD_REPORT.md', '## Final build, track TPO12'],
    ]) if (!read(file).split('\n').includes(line)) errors.push(`${file} has no line "${line}"`);
    if (!/^posts-wire-google +-> posts\b/m.test(read('docs/ARCHITECTURE.md'))) errors.push('the import list of docs/ARCHITECTURE.md has no line "posts-wire-google -> posts"');
    if (!read('docs/HUMAN_TODO.md').includes('node tools/posts/live-google.mjs')) errors.push('docs/HUMAN_TODO.md, 12.TPO-8, does not name `node tools/posts/live-google.mjs`');
    for (const id of ['TPO12S07', 'TPO12S08']) if (!new RegExp(`^- ${id}:`, 'm').test(read('docs/DECISIONS.md'))) errors.push(`docs/DECISIONS.md has no line "- ${id}: ..."`);
    const report = read('autobuild/reports/TPO12S08.md').split('\n');
    for (const l of ['Deploy: nothing', 'Wires:', 'Not verified:', 'For TPO1:', 'For TPO2:', 'For TPO9:', 'For chain E:']) if (!report.some((x) => x.startsWith(l))) errors.push(`the report has no line "${l}"`);
    // What this step itself deletes: against the commit before its build, or HEAD while it is not committed.
    // A line the session reworded between two steps, or a merge brought, is not this step's.
    const subject = `${ITS_OWN}: ${JSON.parse(read('autobuild/plan.json')).steps.find((s) => s.id === ITS_OWN)?.title}`;
    const built = run('git', ['log', '--format=%H%x09%s']).stdout.split('\n').map((l) => l.split('\t')).filter(([, title]) => title === subject).at(-1)?.[0];
    const base = built ? `${built}^` : 'HEAD';
    for (const l of run('git', ['diff', '--numstat', base, '--', 'docs', `:!${RESEARCH}`]).stdout.split('\n').filter(Boolean)) if (l.split('\t')[1] !== '0') errors.push(`lines deleted: ${l}`);
  },
};

const [mode, arg] = process.argv.slice(2);
if (!Object.hasOwn(modes, mode ?? '')) {
  console.error(`usage: tpo12-checks.mjs ${Object.keys(modes).join(' | ')} [step or address]`);
  process.exit(2);
}
await modes[mode](arg);
if (errors.length > 0) {
  console.error(`tpo12 ${mode} ${arg ?? ''} failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`tpo12 ${mode} ${arg ?? ''}: ok`);
