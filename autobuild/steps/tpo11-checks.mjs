// Checks of track TPO11 (`@erp/posts-wire-linkedin`), written by the planning agent. Every step protects this
// file. `node autobuild/steps/tpo11-checks.mjs <mode> [step]`, from anywhere; exit 1 with one line per problem.
//
//   page <address> fetches a public page of LinkedIn as text into .tmp/linkedin-posting/, prints file and length
//   facts          docs/research/posting-linkedin.md has every request with page, day and `Confirmed`, every page
//                  of the plan, and the terms L9 to L12
//   judged         it also has a row for every error the plan names, and the list for the live check
//   step <id>      the test files of the step and of all before it hold enough passing tests, nothing is
//                  skipped, `test/recorded/open.json` names exactly what later steps build, and
//                  docs/DECISIONS.md has a line of the step
//   verified <id>  .tmp/tpo11-verify.log is a full `pnpm verify` that ended after the last change of the step
//                  with exit 0, or was red only on tests outside the track that the log and the report name
//   kpi [--record] the KPI TPO11-K1: every request against a recorded answer; with --record it writes
//                  autobuild/kpi.json
//   live           tools/posts/live-linkedin.mjs asks exactly the questions of the research page, and has its tests
//   docs           the sections and lines of TPO11S13 and the record of the KPI are there, and the step deleted
//                  no line of a document
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PKG = 'packages/posts-wire-linkedin';
const RESEARCH = 'docs/research/posting-linkedin.md';
const errors = [];
const read = (f) => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
const run = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });

/** The requests and the notice of the package, by the step that builds them. */
const KEYS = {
  TPO11S04: ['accounts.list', 'accounts.names'],
  TPO11S05: ['image.start', 'image.upload', 'image.status', 'post.text', 'post.article', 'post.picture', 'post.pictures'],
  TPO11S06: ['video.start', 'video.part', 'video.finish', 'video.status', 'post.video'],
  TPO11S07: ['look.one', 'look.list', 'edit', 'remove'],
  TPO11S08: ['comments.notice', 'notices.list', 'figures.shares', 'figures.ugc', 'figures.both'],
  TPO11S09: ['comments.list', 'comments.under', 'comments.one', 'comments.answer', 'names.people', 'names.organizations'],
};
const ALL = Object.values(KEYS).flat();
/** Their page promises a status and shows no body, so nothing in the answer can be taken away. */
const STATUS_ONLY = ['image.upload', 'video.finish', 'edit', 'remove'];

/** Test files a step adds, with the least number of passing tests in each. */
const TESTS = {
  TPO11S02a: { 'pure.test.ts': 15, 'request.test.ts': 20, 'read.test.ts': 20, 'restli.test.ts': 4 },
  TPO11S02b: { 'recorded.test.ts': 2, 'recorded/run.test.ts': 25 },
  TPO11S03: { 'errors.test.ts': 100 },
  TPO11S04: { 'accounts.test.ts': 12, 'account-of.test.ts': 30 },
  TPO11S05: { 'little.test.ts': 20, 'post.test.ts': 25, 'carried.test.ts': 10 },
  TPO11S06: { 'video.test.ts': 25 },
  TPO11S07: { 'look.test.ts': 30, 'change.test.ts': 12 },
  TPO11S08: { 'notices.test.ts': 25, 'figures.test.ts': 15 },
  TPO11S09: { 'comments.test.ts': 30, 'names.test.ts': 12 },
  TPO11S10: { 'whole.test.ts': 30, 'broken.test.ts': 10 },
  TPO11S12a: { 'contract.test.ts': 80 },
  TPO11S12b: { 'pretended.test.ts': 40 },
};
const ORDER = Object.keys(TESTS);

/** Pages the table "Pages read" must name (design 3.5, L1 to L15, and those the briefs rest on). */
const LEARN = 'learn.microsoft.com/en-us/linkedin';
const PAGES = [
  ...['posts-api', 'post-api-schema', 'comments-api', 'images-api', 'videos-api', 'multiimage-post-api', 'little-text-format', 'network-update-social-actions', 'vector-asset-api', 'ugc-post-api'].map((p) => `${LEARN}/marketing/community-management/shares/${p}`),
  ...['organization-social-action-notifications', 'share-statistics', 'organization-access-control-by-role', 'organization-lookup-api'].map((p) => `${LEARN}/marketing/community-management/organizations/${p}`),
  ...['community-management/community-management-overview', 'community-management/integration-requirements-community-management', 'community-management-app-review', 'developer-ai-policy', 'data-storage-requirements', 'restricted-use-cases', 'versioning', 'integrations/ads/advertising-targeting/version/article-ads-integrations'].map((p) => `${LEARN}/marketing/${p}`),
  ...['api-guide/concepts/error-handling', 'api-guide/concepts/rate-limits', 'api-guide/concepts/pagination', 'api-guide/concepts/protocol-version', 'api-guide/webhook-validation', 'integrations/people/profile-api'].map((p) => `${LEARN}/shared/${p}`),
  'www.linkedin.com/legal/l/api-terms-of-use',
  'www.linkedin.com/help/linkedin/answer/a528176',
];
/** Sentences of the terms, word for word, as the pages had them on 24 December 2026. */
const TERMS = {
  L9: 'Use the Content or the APIs to automate posting on the LinkedIn Services.',
  L10: 'Restrict automated posting of AI-generated content to external sites (including LinkedIn) or automated execution of generated code, without end user involvement.',
  L11: 'For clarity, nothing in these requirements or the LI MDP Terms shall permit you to cache this data in excess of 24 hours or store this data.',
  L12: 'Member data can only be displayed via your application.',
  'Profile API': 'You may never store data returned from the Profile API for members other than the authenticated member.',
};
/** Rows the table of errors must have: `<status>` or `<status>/<word of the page>`. */
const CODES = ['400', '400/FIELD_LENGTH_TOO_LONG', '400/MEDIA_ASSET_PROCESSING_FAILED', '400/MEDIA_ASSET_WAITING_UPLOAD', '400/EXPIRED_UPLOAD_URL', '401', '401/unauthorized', '401/part_upload', '403', '404', '404/post', '404/remove', '404/comments', '404/answer', '405', '408', '409', '411', '412', '414', '422', '422/post', '422/answer', '426', '429', '500', '503', '504'];
const CLASSES = ['refused', 'later', 'sign_in', 'not_found', 'unclear', 'empty'];

const flat = (t) => t.replace(/^> ?/gm, '').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ');
const section = (text, heading) => text.split(`\n${heading}\n`)[1]?.split(/\n## /)[0] ?? '';
/** The questions of the research page: `- <key>: <question>? (live tool)` or `(by hand)`. */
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
  if (!existsSync(join(root, where))) {
    errors.push(`${where} is missing`);
    return new Map();
  }
  const out = '.tmp/tpo11-tests.json';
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
/** What the run says of the step in progress: its first commit, and the build a review started from. */
function current(id) {
  const c = JSON.parse(read('autobuild/state.json') || '{}').current;
  return c?.id === id ? { base: c.base || 'HEAD', built: c.phase === 'review' ? c.built : null } : { base: 'HEAD', built: null };
}
/** Files changed since a commit: committed, in the working tree, and new. */
const changedSince = (base) => [
  ...run('git', ['diff', '--name-only', base]).stdout.split('\n'),
  ...run('git', ['ls-files', '--others', '--exclude-standard']).stdout.split('\n'),
].filter(Boolean);
/** What nobody outside imports: its own checks in the gate are enough after a review. */
const OURS = [`${PKG}/`, 'packages/linkedin-restli/', 'tools/posts/', 'docs/', 'autobuild/'];
const isOurs = (f) => OURS.some((o) => f.startsWith(o));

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
    if (!/^https:\/\/(?:learn\.microsoft\.com\/en-us\/linkedin|www\.linkedin\.com\/(?:legal|help))\//.test(address ?? '')) return errors.push('a public page is needed: https://learn.microsoft.com/en-us/linkedin/…, https://www.linkedin.com/legal/… or /help/…');
    const r = run('curl', ['-sSL', '-A', 'Mozilla/5.0', '--compressed', '--max-time', '60', '-w', '\n%{http_code} %{url_effective}', address]);
    if (r.status !== 0) return errors.push(`curl ended with ${r.status}: ${r.stderr.trim()}`);
    const at = r.stdout.lastIndexOf('\n');
    const html = r.stdout.slice(0, at);
    const signs = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' };
    const plain = (t) => t.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Number.parseInt(n, 16))).replace(/&(lt|gt|quot|apos|nbsp|amp);/g, (_, n) => signs[n]);
    const text = plain(
      (/<main\b[\s\S]*<\/main>/i.exec(html)?.[0] ?? html).replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<(?:br|tr|p|div|li|h\d|pre)\b[^>]*>/gi, '\n').replace(/<\/t[dh]>/gi, ' | ').replace(/<[^>]*>/g, ' '),
    ).replace(/[ \t]+/g, ' ').replace(/\n(?: ?\n)+/g, '\n');
    const file = `.tmp/linkedin-posting/${address.replace(/^https:\/\/[^/]+\//, '').replace(/\?.*$/, '').replace(/\W+/g, '_').slice(-100)}.txt`;
    const [status, where] = r.stdout.slice(at + 1).split(' ');
    const isGood = status === '200' && text.length >= 1000;
    if (isGood) {
      mkdirSync(join(root, '.tmp/linkedin-posting'), { recursive: true });
      writeFileSync(join(root, file), `${address}\n${text}\n`);
    }
    console.log(`${isGood ? file : 'NOT FOUND'}: ${text.length} characters, ${text.split('\n').length} lines, status ${status}, ${where}`);
    if (!isGood) errors.push(`the page is missing or could not be read: ${address}`);
  },
  facts() {
    const text = read(RESEARCH);
    if (!text) return errors.push(`${RESEARCH} is missing`);
    for (const h of ['## Pages read', '## Terms', '## Common to every request', '## Error texts', '## Subscription to notices', '## Requests']) if (!text.split('\n').includes(h)) errors.push(`no heading "${h}"`);
    const pages = section(text, '## Pages read');
    for (const page of PAGES) if (!pages.split('\n').some((l) => l.startsWith('|') && l.includes(page) && /20\d\d-\d\d-\d\d/.test(l))) errors.push(`"Pages read" has no row with a day for ${page}`);
    const terms = section(text, '## Terms');
    for (const [name, words] of Object.entries(TERMS)) {
      const part = terms.split(`\n### ${name}`)[1]?.split('\n### ')[0] ?? '';
      if (!flat(part).includes(words)) errors.push(`"Terms", ### ${name}: the words "${words.slice(0, 60)}…" do not stand there as on the page`);
    }
    for (const key of ALL) {
      const part = text.split(`\n### ${key}\n`)[1]?.split(/\n##+ /)[0];
      if (part === undefined) {
        errors.push(`no section "### ${key}"`);
        continue;
      }
      for (const [name, form] of [
        ['Page', /^- Page: https:\/\/(?:learn\.microsoft\.com|www\.linkedin\.com)\/\S+/m],
        ['Read', /^- Read: 20\d\d-\d\d-\d\d$/m],
        ['Confirmed', /^- Confirmed: (?:yes|no)$/m],
        ['Answer', /^- Answer:/m],
        ['Must be there', /^- Must be there:/m],
      ]) if (!form.test(part)) errors.push(`### ${key}: no line "- ${name}: ..." in its form`);
      if (/^- Confirmed: no$/m.test(part)) for (const name of ['Not confirmed', 'Careful behaviour']) if (!new RegExp(`^- ${name}: \\S`, 'm').test(part)) errors.push(`### ${key}: "Confirmed: no" without a line "- ${name}: ..."`);
    }
  },
  judged() {
    modes.facts();
    const text = read(RESEARCH);
    if (!text) return;
    for (const h of ['## Errors', '## For the live check', '## Pages that differ']) if (!text.split('\n').includes(h)) errors.push(`no heading "${h}"`);
    const rows = section(text, '## Errors').split('\n').filter((l) => l.startsWith('|')).map((l) => l.split('|').slice(1, -1).map((c) => c.trim().replace(/`/g, '')));
    for (const code of CODES) {
      const row = rows.find((c) => c[0] === code);
      if (!row) errors.push(`"Errors" has no row whose first cell is ${code}`);
      else if (!row.some((c) => CLASSES.includes(c))) errors.push(`"Errors", ${code}: no cell is a class (${CLASSES.join(', ')})`);
    }
    const asked = questions();
    if (asked.length < 12) errors.push(`"For the live check": ${asked.length} questions, at least 12 expected`);
    const keys = new Set(asked.map((q) => q.key));
    if (keys.size !== asked.length) errors.push('"For the live check": a key stands twice');
    for (const key of ALL) {
      const part = text.split(`\n### ${key}\n`)[1]?.split(/\n##+ /)[0] ?? '';
      if (!/^- Confirmed: no$/m.test(part)) continue;
      const named = /^- Live check: (.+)$/m.exec(part)?.[1].split(/,\s*/) ?? [];
      if (named.length === 0 || named.some((k) => !keys.has(k.replace(/`/g, '')))) errors.push(`### ${key}: "Confirmed: no" without a line "- Live check: <key>, <key>" that names questions of "For the live check"`);
    }
  },
  async live() {
    const wanted = questions().filter((q) => q.by === 'live tool').map((q) => q.key);
    if (wanted.length === 0) errors.push('the research page has no question for the live tool');
    if (!existsSync(join(root, 'tools/posts/live-linkedin.mjs'))) return errors.push('tools/posts/live-linkedin.mjs is missing');
    const { QUESTIONS } = await import(pathToFileURL(join(root, 'tools/posts/live-linkedin.mjs')).href);
    if (JSON.stringify(QUESTIONS) !== JSON.stringify(wanted)) errors.push(`QUESTIONS is [${QUESTIONS}], the research page asks [${wanted}]`);
    const own = (tests('tools/posts/test/live-linkedin.test.ts', 'tools/posts').get('live-linkedin.test.ts') ?? []).filter((t) => t.status === 'passed').length;
    if (own < 12) errors.push(`tools/posts/test/live-linkedin.test.ts: ${own} passing tests, at least 12 expected`);
  },
  step(id) {
    if (!ORDER.includes(id)) return errors.push(`no such step: ${id} (one of ${ORDER.join(', ')})`);
    const without = leftOut().filter((s) => s !== id);
    const until = ORDER.slice(0, ORDER.indexOf(id) + 1).filter((s) => !without.includes(s));
    const files = tests(PKG);
    for (const s of until) {
      for (const [file, least] of Object.entries(TESTS[s])) {
        const own = (files.get(file) ?? []).filter((t) => t.status === 'passed').length;
        if (own < least) errors.push(`test/${file} of ${s}: ${own} passing tests, at least ${least} expected`);
      }
    }
    if (until.includes('TPO11S02b')) openIs(until);
    if (!new RegExp(`^- ${id}\\b`, 'm').test(read('docs/DECISIONS.md'))) errors.push(`docs/DECISIONS.md has no line "- ${id}: ..."`);
  },
  verified(id) {
    const text = read('.tmp/tpo11-verify.log').replace(/\u001b\[[0-9;]*m/g, '');
    const report = read(`autobuild/reports/${id}.md`).split('\n').filter((l) => l.startsWith('Verify: '));
    const start = Number(/^TPO11-START (\d+)$/m.exec(text)?.[1] ?? Number.NaN);
    const exit = /\nTPO11-EXIT (\d+)\s*$/.exec(text)?.[1];
    if (Number.isNaN(start) || exit === undefined) return errors.push('.tmp/tpo11-verify.log is missing or is no run that came to its end (TPO11-COMMON.md, section 4)');
    const { base, built } = current(id);
    // A review may repair our own package afterwards; what others import asks for a run of its own.
    const changed = built ? changedSince(built).filter((f) => !isOurs(f)) : changedSince(base).filter((f) => !f.startsWith('autobuild/'));
    for (const f of changed) if (existsSync(join(root, f)) && lstatSync(join(root, f)).mtimeMs > start * 1000 + 999) errors.push(`${f} was changed after the full verify began`);
    if (exit === '0') {
      if (!/^verify: ok/m.test(text)) errors.push('the log does not say that verify was ok');
      if (!report.includes('Verify: exit 0')) errors.push(`autobuild/reports/${id}.md has no line "Verify: exit 0"`);
      return;
    }
    if (id === 'TPO11S13') return errors.push(`the full verify ended with ${exit}; here only exit 0 counts`);
    const phases = [...text.matchAll(/^verify: FAILED at "([^"]+)"/gm)].map((m) => m[1]);
    if (phases.length === 0 || phases.some((p) => p !== 'pnpm test')) errors.push(`failed at ${phases.join(', ') || 'nothing the log names'}: only red tests outside the track may be left over`);
    const red = new Set([...text.matchAll(/^ *FAIL +(?:\|[^|]*\| +)?(\S+\.test\.[cm]?[jt]sx?)/gm)].map((m) => m[1]));
    const named = new Set();
    for (const l of report) {
      const m = /^Verify: red only on ([^ ,]+), "[^"]+", (?:passes alone|fails alone too, not ours)$/.exec(l);
      if (!m) errors.push(`not a line of section 4: ${l}`);
      else named.add(m[1]);
    }
    if (red.size === 0) errors.push('the log names no failed test');
    for (const f of red) {
      if (!named.has(f)) errors.push(`${f} is red in the log and has no line "Verify: red only on ..." in the report`);
      // TPO11S02a changes the shared lists, and their tests lie below `tools`.
      if (isOurs(f) || (id === 'TPO11S02a' && f.startsWith('tools/')) || changedSince(base).includes(f)) errors.push(`${f} is red and belongs to the track`);
    }
    for (const f of named) if (!red.has(f)) errors.push(`the report names ${f}, which is not red in the log`);
  },
  kpi(flag) {
    const files = tests(`${PKG}/test/recorded.test.ts`);
    const open = JSON.parse(read(`${PKG}/test/recorded/open.json`) || JSON.stringify(ALL));
    const own = files.get('recorded.test.ts') ?? [];
    const good = ALL.filter((key) => {
      const about = own.filter((t) => t.fullName.includes(`[${key}]`));
      const isNotice = key.endsWith('.notice');
      const at = `${PKG}/test/recorded/${key}`;
      const there = existsSync(join(root, at)) ? readdirSync(join(root, at)) : [];
      const isWhole = there.includes('answer.json') && (isNotice || (there.includes('request.json') && there.some((f) => f.startsWith('error-'))));
      return !open.includes(key) && isWhole && about.length >= (isNotice ? 8 : STATUS_ONLY.includes(key) ? 33 : 34) && about.every((t) => t.status === 'passed');
    });
    const value = Math.floor((good.length / ALL.length) * 1000) / 10;
    console.log(`TPO11-K1 recorded answers: ${good.length} of ${ALL.length} (${value} %)`);
    if (good.length !== ALL.length) errors.push(`without whole and passing recorded answers: ${ALL.filter((k) => !good.includes(k)).join(', ')}`);
    if (flag === '--record') {
      const all = JSON.parse(read('autobuild/kpi.json') || '{}');
      all['TPO11-K1'] = { value, target: '100 %', pass: good.length === ALL.length, detail: `${good.length} of ${ALL.length} requests and notices of packages/posts-wire-linkedin against recorded answers; LinkedIn was not called` };
      writeFileSync(join(root, 'autobuild/kpi.json'), `${JSON.stringify(all, null, 2)}\n`);
    }
  },
  docs() {
    for (const [file, line] of [
      ['docs/ARCHITECTURE.md', '## Posts on channels: the wire for LinkedIn (track TPO11)'],
      ['docs/HOWTO.md', '## Move the posting wire of LinkedIn to a new API version'],
      ['docs/BUILD_REPORT.md', '## Final build, track TPO11'],
    ]) if (!read(file).split('\n').includes(line)) errors.push(`${file} has no line "${line}"`);
    for (const line of [/^posts-wire-linkedin +-> posts, linkedin-restli\b/m, /^linkedin-restli +-> ads-wire-linkedin \(\/restli\)/m]) if (!line.test(read('docs/ARCHITECTURE.md'))) errors.push(`the import list of docs/ARCHITECTURE.md has no line ${line}`);
    if (!read('docs/HUMAN_TODO.md').includes('node tools/posts/live-linkedin.mjs')) errors.push('docs/HUMAN_TODO.md, 12.TPO-8, does not name `node tools/posts/live-linkedin.mjs`');
    const report = read('autobuild/reports/TPO11S13.md').split('\n');
    for (const l of ['Deploy: nothing', 'Wires:', 'Not verified:', 'Facts:', 'For TPO1:', 'For TPO2:', 'For TPO6:', 'For TPO7:', 'For TPO9:']) if (!report.some((x) => x.startsWith(l))) errors.push(`the report has no line "${l}"`);
    const kpi = JSON.parse(read('autobuild/kpi.json') || '{}')['TPO11-K1'];
    if (kpi?.pass !== true || kpi.value !== 100) errors.push('autobuild/kpi.json does not hold TPO11-K1 with 100 % (`kpi --record`)');
    // From the commit this step began at: what `main` brought before is not its work.
    for (const l of run('git', ['diff', '--numstat', current('TPO11S13').base, '--', 'docs']).stdout.split('\n').filter(Boolean)) if (l.split('\t')[1] !== '0') errors.push(`lines deleted: ${l}`);
  },
};

const [mode, arg] = process.argv.slice(2);
if (!Object.hasOwn(modes, mode ?? '')) {
  console.error(`usage: tpo11-checks.mjs ${Object.keys(modes).join(' | ')} [step or address]`);
  process.exit(2);
}
await modes[mode](arg);
if (errors.length > 0) {
  console.error(`tpo11 ${mode} ${arg ?? ''} failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`tpo11 ${mode} ${arg ?? ''}: ok`);
