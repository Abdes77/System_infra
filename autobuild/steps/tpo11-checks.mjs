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
//   verified <id>  a full `pnpm verify` of exactly this work ran to its end with exit 0: after the build
//                  .tmp/tpo11-verify.log and the step's report say so; after a review that changed code or
//                  tests, .tmp/tpo11-verify-review.log and the review's report
//                  (TPO11S02a and TPO11S13; the steps between them are closed by `closed`)
//   prove <id>     runs the full `pnpm verify` of a finished step on its final commit, in a git worktree of its own
//                  outside the repository; takes over an hour, ends with verify's code; log .tmp/prove/<id>.log
//   closed <id>    that run ended with exit 0 on exactly that commit; prints the line for
//                  autobuild/handoff/TPO11/runs.md. Reads only and waits for nothing
//   kpi [--record] the KPI TPO11-K1: every request against a recorded answer; with --record it writes
//                  autobuild/kpi.json
//   live [id]      tools/posts/live-linkedin.mjs asks exactly the questions of the research page, and has its tests;
//                  with TPO11S11a the tool and its own tests alone, for the questions come with TPO11S11b
//   docs           the sections and lines of TPO11S13 and the record of the KPI are there, and the step deleted
//                  no line of a document; the closing runs stand in runs.md and in the report
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
  TPO11S14: ['accounts.list', 'accounts.names', 'accounts.facts', 'figures.shares', 'figures.ugc', 'figures.both'],
  TPO11S05: ['image.start', 'image.upload', 'image.status', 'post.text', 'post.article', 'post.picture', 'post.pictures'],
  TPO11S06: ['video.start', 'video.part', 'video.finish', 'video.status', 'post.video'],
  TPO11S07: ['look.one', 'look.list', 'edit', 'remove'],
  TPO11S15: ['comments.notice', 'notices.list', 'comments.list', 'comments.under', 'comments.one', 'comments.answer', 'names.people', 'names.organizations'],
};
const ALL = Object.values(KEYS).flat();
/** Their page promises a status and shows no body, so nothing in the answer can be taken away. */
const STATUS_ONLY = ['image.upload', 'video.finish', 'edit', 'remove'];

/** Test files a step adds, with the least number of passing tests in each. */
const TESTS = {
  TPO11S02a: { 'pure.test.ts': 15, 'request.test.ts': 20, 'read.test.ts': 20, 'restli.test.ts': 4 },
  TPO11S02b: { 'recorded.test.ts': 2, 'recorded/run.test.ts': 25 },
  TPO11S03: { 'errors.test.ts': 100 },
  TPO11S14: { 'accounts.test.ts': 25, 'account-of.test.ts': 30, 'figures.test.ts': 15 },
  TPO11S05: { 'little.test.ts': 20, 'post.test.ts': 25, 'carried.test.ts': 10 },
  TPO11S06: { 'video.test.ts': 25 },
  TPO11S07: { 'look.test.ts': 45, 'change.test.ts': 12 },
  TPO11S15: { 'notices.test.ts': 25, 'comments.test.ts': 30, 'names.test.ts': 12 },
  TPO11S10: { 'whole.test.ts': 30, 'broken.test.ts': 10 },
  TPO11S12a: { 'contract.test.ts': 218 },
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
/** Neither code nor test: `check` in the gate reads it. */
const isText = (f) => f.startsWith('autobuild/') || (f.startsWith('docs/') && f.endsWith('.md'));
const PHASES = ['pnpm typecheck', 'pnpm lint', 'pnpm check', 'pnpm test'];

/** The commit a finished step ended with. `state.json` holds no commit of it, but ab.mjs writes `done` there in
 *  this very commit, with the subject `<id>: review`, or `<id>: <title>` for a step without a review. */
function finalCommit(id) {
  const step = JSON.parse(read('autobuild/state.json') || '{}').steps?.[id];
  if (step?.status !== 'done') return void errors.push(`${id} is not finished: autobuild/state.json calls it ${step?.status ?? 'nothing'}`);
  const title = JSON.parse(read('autobuild/plan.json') || '{}').steps?.find((s) => s.id === id)?.title;
  const subject = `${id}: ${step.review === 'none' ? title : 'review'}`;
  for (const line of run('git', ['log', '--format=%H %s', '--fixed-strings', `--grep=${subject}`]).stdout.split('\n')) {
    if (line.slice(41) !== subject) continue;
    const then = JSON.parse(run('git', ['show', `${line.slice(0, 40)}:autobuild/state.json`]).stdout || '{}');
    if (then.steps?.[id]?.status === 'done') return line.slice(0, 40);
  }
  errors.push(`no commit "${subject}" with ${id} as done in its autobuild/state.json`);
}
/** The commits right after a step's last one that bring `main` in or touch `autobuild/` alone, newest first. */
function mergedAfter(sha) {
  const out = [];
  for (const line of run('git', ['rev-list', '--first-parent', '--reverse', '--parents', `${sha}..HEAD`]).stdout.split('\n').filter(Boolean)) {
    const [commit, first, second] = line.split(' ');
    const isMain = second && run('git', ['merge-base', '--is-ancestor', second, 'origin/main']).status === 0;
    const files = run('git', ['diff', '--name-only', first, commit]).stdout.split('\n').filter(Boolean);
    if (!isMain && (second || files.some((f) => !f.startsWith('autobuild/')))) break;
    out.unshift(commit);
  }
  return out;
}
const LOGS = '.tmp/prove';
const LOCK = join(root, LOGS, 'lock');
/** Outside the repository: below it, Node would find a package that the commit forgot in the node_modules above. */
const TREE = join(tmpdir(), `tpo11-prove-${createHash('sha256').update(root).digest('hex').slice(0, 8)}`);
/** The step whose run is going, or null. */
function going() {
  const [pid, id] = (existsSync(LOCK) ? readFileSync(LOCK, 'utf8') : '').split(' ');
  const command = `/proc/${pid}/cmdline`;
  return pid && existsSync(command) && readFileSync(command, 'utf8').includes('tpo11-checks.mjs') ? id : null;
}
/** A log of `prove`: the commit at its start, and what its last line says; null when there is no log. */
function logOf(file) {
  const text = read(file).replace(/\u001b\[[0-9;]*m/g, '');
  const start = /^TPO11-START (\d+) ([0-9a-f]{40})\n/.exec(text);
  if (!start) return null;
  const end = /\nTPO11-EXIT (\d+) ([0-9a-f]{40}) (\d+)\s*$/.exec(text);
  return { text, at: start[1], sha: start[2], exit: end && Number(end[1]), last: end?.[2], changed: end && Number(end[3]) };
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
  async live(id) {
    const isWhole = id !== 'TPO11S11a';
    const wanted = questions().filter((q) => q.by === 'live tool').map((q) => q.key);
    if (wanted.length === 0) errors.push('the research page has no question for the live tool');
    if (!existsSync(join(root, 'tools/posts/live-linkedin.mjs'))) return errors.push('tools/posts/live-linkedin.mjs is missing');
    const { QUESTIONS } = isWhole ? await import(pathToFileURL(join(root, 'tools/posts/live-linkedin.mjs')).href) : {};
    if (isWhole && JSON.stringify(QUESTIONS) !== JSON.stringify(wanted)) errors.push(`QUESTIONS is [${QUESTIONS}], the research page asks [${wanted}]`);
    for (const [file, least] of Object.entries({ 'live-linkedin.test.ts': 22, ...(isWhole ? { 'live-linkedin-questions.test.ts': 14 } : {}) })) {
      const own = (tests(`tools/posts/test/${file}`, 'tools/posts').get(file) ?? []).filter((t) => t.status === 'passed').length;
      if (own < least) errors.push(`tools/posts/test/${file}: ${own} passing tests, at least ${least} expected`);
    }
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
    const { base, built } = current(id);
    // The builder proved the state `built`. Code or tests a review changed since then need a run of their own.
    const repaired = built ? changedSince(built).filter((f) => !isText(f)) : [];
    const isReview = repaired.length > 0 || (built !== null && !read('.tmp/tpo11-verify.log'));
    const log = `.tmp/tpo11-verify${isReview ? '-review' : ''}.log`;
    const report = `autobuild/reports/${id}${isReview ? '.review' : ''}.md`;
    const text = read(log).replace(/\u001b\[[0-9;]*m/g, '');
    const start = Number(/^TPO11-START (\d+)$/m.exec(text)?.[1] ?? Number.NaN);
    const exit = /\nTPO11-EXIT (\d+)\s*$/.exec(text)?.[1];
    if (Number.isNaN(start) || exit === undefined) return errors.push(`${log} is missing or is no run that came to its end (TPO11-COMMON.md, section 4)${repaired.length > 0 ? `; the review changed ${repaired.join(', ')}` : ''}`);
    if (exit !== '0') errors.push(`${log}: the full verify ended with ${exit}; only exit 0 counts`);
    if (!/^verify: ok in /m.test(text)) errors.push(`${log} does not say that verify was ok`);
    for (const p of PHASES) if (!text.includes(`\nverify: ${p} ok in `)) errors.push(`${log} does not say that ${p} was ok: it is no full run`);
    if (!read(report).split('\n').includes('Verify: exit 0')) errors.push(`${report} has no line "Verify: exit 0"`);
    if (isReview && start < Number(run('git', ['log', '-1', '--format=%ct', built]).stdout)) errors.push(`${log} is older than the work under review`);
    if (built && !isReview) return;
    for (const f of isReview ? repaired : changedSince(base).filter((x) => !x.startsWith('autobuild/'))) if (existsSync(join(root, f)) && lstatSync(join(root, f)).mtimeMs > start * 1000 + 999) errors.push(`${f} was changed after the full verify began`);
  },
  prove(id) {
    const final = finalCommit(id);
    if (!final) return;
    // When `main` was merged in right after the step, the next one is built on that merge: it is what has to be green.
    const sha = mergedAfter(final).find((c) => run('git', ['rev-parse', '--verify', '--quiet', `${c}^2`]).status === 0) ?? final;
    if (going()) return errors.push(`the run of ${going()} is still going; nothing was started`);
    if (run('ps', ['-eo', 'args=']).stdout.split('\n').some((l) => /\bnode tools\/verify\.mjs$/.test(l.trim()))) return errors.push('another full verify is running on this machine; nothing was started');
    const log = `${LOGS}/${id}.log`;
    const first = `${LOGS}/${id}.first.log`;
    const move = (from, to) => existsSync(join(root, from)) && renameSync(join(root, from), join(root, to));
    const [before, older] = [logOf(log), logOf(first)];
    const isGood = before?.exit === 0 && before.last === before.sha && before.changed === 0;
    const isRed = before?.sha === sha && before.exit !== null && !isGood;
    if (before?.sha === sha && isGood) return errors.push(`${log} already ended with exit 0 on ${sha}; nothing was started (ask \`closed ${id}\`)`);
    if (isRed && older?.sha === sha) return errors.push(`${sha} was red twice (${first}, ${log}); there is no third run, this goes to the chain session`);
    if (older && older.sha !== sha) move(first, `${LOGS}/${id}.${older.at}.log`);
    // Only a run that came to its end counts as the first one.
    move(log, isRed ? first : `${LOGS}/${id}.${before?.at ?? Date.now()}.log`);
    mkdirSync(join(root, LOGS), { recursive: true });
    rmSync(LOCK, { force: true });
    writeFileSync(LOCK, `${process.pid} ${id}`, { flag: 'wx' });
    let code = 1;
    try {
      const inTree = (...args) => run('git', ['-C', TREE, ...args]);
      const isOurs = run('git', ['worktree', 'list', '--porcelain']).stdout.split('\n').includes(`worktree ${TREE}`);
      const made = isOurs && existsSync(TREE) ? inTree('checkout', '--quiet', '--force', '--detach', sha) : run('git', ['worktree', 'add', '--quiet', '--force', '--detach', TREE, sha]);
      if (made.status !== 0) return errors.push(`no worktree at ${TREE}: ${made.stderr.trim()}`);
      // What the lock file and the hashes of turbo vouch for may stay; everything else an earlier run left goes.
      inTree('clean', '-ffdxq', '-e', 'node_modules', '-e', '.turbo');
      const state = () => `${inTree('rev-parse', 'HEAD').stdout.trim()} ${inTree('status', '--porcelain', '--untracked-files=no').stdout.split('\n').filter(Boolean).length}`;
      if (state() !== `${sha} 0`) return errors.push(`${TREE} is not a clean tree of ${sha}: ${state()}`);
      writeFileSync(join(root, log), `TPO11-START ${Math.floor(Date.now() / 1000)} ${sha}\n`);
      const out = openSync(join(root, log), 'a');
      const pnpm = (...args) => spawnSync('pnpm', args, { cwd: TREE, stdio: ['ignore', out, out] }).status ?? 1;
      code = pnpm('install', '--frozen-lockfile') || pnpm('verify');
      closeSync(out);
      appendFileSync(join(root, log), `\nTPO11-EXIT ${code} ${state()}\n`);
      console.log(`${id}: the full verify of ${sha} ended with ${code}, ${log}`);
    } finally {
      rmSync(LOCK, { force: true });
    }
    if (code !== 0) process.exit(code);
  },
  closed(id) {
    const final = finalCommit(id);
    if (!final) return;
    const file = `${LOGS}/${id}.log`;
    const log = logOf(file);
    if (going() === id) return errors.push(`${id}: the full verify is still going`);
    if (!log) return errors.push(`${id}: there is no run (${file} is missing); start \`prove ${id}\``);
    if (log.exit === null) return errors.push(`${id}: the run was cut before its end (${file}); start \`prove ${id}\` again`);
    if (![...mergedAfter(final), final].includes(log.sha)) return errors.push(`${id}: ${file} is of commit ${log.sha}, not of ${final}, the final commit of the step, or a merge of main right after it`);
    if (log.exit !== 0) {
      const red = [...new Set([...log.text.matchAll(/^ ?FAIL .*?([\w@./-]+\.test\.tsx?)/gm)].map((m) => m[1]))];
      return errors.push(`${id}: red, the full verify of ${log.sha} ended with ${log.exit} (${[...log.text.matchAll(/^verify: FAILED at "(.*)"$/gm)].map((m) => m[1]).join(', ') || 'before its first phase'}${red.length > 0 ? `: ${red.join(', ')}` : ''}); see ${file}`);
    }
    if (log.last !== log.sha || log.changed !== 0) errors.push(`${id}: the tree did not stay as it was: ${log.last} at the end, ${log.changed} tracked files changed`);
    const seconds = /^verify: ok in ([\d.]+) s$/m.exec(log.text)?.[1];
    if (!seconds) errors.push(`${file} does not say that verify was ok`);
    for (const p of PHASES) if (!log.text.includes(`\nverify: ${p} ok in `)) errors.push(`${file} does not say that ${p} was ok: it is no full run`);
    const count = [...log.text.matchAll(/^ *Tests +(\d+) passed\b/gm)].at(-1)?.[1];
    if (!count) errors.push(`${file} does not say how many tests passed`);
    if (errors.length === 0) console.log(`${id}: commit ${log.sha}, ${Math.round(Number(seconds))} s, ${count} tests, exit 0`);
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
    // Every step between TPO11S02a and this one, with the line of its run: in the kept list and in the report.
    const kept = read('autobuild/handoff/TPO11/runs.md').split('\n');
    const at = report.findIndex((x) => x.startsWith('Closing runs:'));
    if (at < 0) errors.push('the report has no line "Closing runs:"');
    const states = JSON.parse(read('autobuild/state.json') || '{}').steps ?? {};
    for (const id of Object.keys(states).filter((s) => states[s].status === 'done' && !['TPO11S01a', 'TPO11S01b', 'TPO11S02a', 'TPO11S13'].includes(s))) {
      const final = finalCommit(id);
      if (!final) continue;
      const shas = [...mergedAfter(final), final].join('|');
      const green = new RegExp(`^${id}: commit (?:${shas}), \\d+ s, \\d+ tests, exit 0$`);
      const red = new RegExp(`^${id}: commit (?:${shas}), red, closed by (\\S+)$`);
      const line = kept.find((x) => green.test(x)) ?? kept.find((x) => states[red.exec(x)?.[1]]?.status === 'done');
      if (!line) errors.push(`autobuild/handoff/TPO11/runs.md has no closing line of ${id} for commit ${final}`);
      else if (at >= 0 && !report.slice(at).some((x) => x.replace(/^- /, '') === line)) errors.push(`"Closing runs:" of the report does not have the line "${line}"`);
    }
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
// `closed` prints the one line that is kept, `prove` its own.
if (!['closed', 'prove'].includes(mode)) console.log(`tpo11 ${mode} ${arg ?? ''}: ok`);
