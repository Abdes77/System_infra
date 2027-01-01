// The e2e-gate check (docs/design/part-00.md, "Q0.4 and Q0.8"). `pnpm verify` starts no browser,
// so this check keeps the browser suite whole by reading files only. It refuses, each with file
// and line: a skipped, fixme, fail, only or retried browser test under e2e/, an axe scan that
// leaves something out, a Playwright configuration that retries or filters, a testIgnore that
// hides tests, and a package script that retries or filters. A real exception is an entry of
// tools/e2e-gate-allow.json with a reason and the report of an independent review.
//   node tools/checks/e2e-gate.mjs [root] [--reviewed]
// `--reviewed` only asks for the review report of each entry (it exists and names the file).
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { finish, lineOf, repoRoot } from './lib.mjs';

export const ALLOW = 'tools/e2e-gate-allow.json';
export const HOWTO = '(docs/HOWTO.md, "Skip or exclude a browser test")';
const REVIEW = /^autobuild\/reports\/[A-Za-z0-9]+\.review\.md$/;
const ALLOWED_FORMS = ['skip', 'fixme', 'fail', 'axe'];
const FIELDS = ['file', 'test', 'form', 'reason', 'review'];
export const IGNORE = ['pwa/**', 'perf/**', 'second-factor/**', 'portal/**'];

// The forms found in a file under e2e/. `pattern` is global; `axe` applies to a file that
// imports the axe package only. They are regular expressions, so this file holds none of the
// words that "the fast gate starts no browser" (tools/test/verify-no-browser.test.ts) looks for.
const FORMS = [
  { form: 'skip', pattern: /\.skip\b/g, what: 'a skipped test' },
  { form: 'fixme', pattern: /\.fixme\b/g, what: 'a fixme test' },
  { form: 'fail', pattern: /\.fail\s*\(/g, what: 'an expected-failure test' },
  {
    form: 'only',
    pattern: /\b(?:test|describe|it)(?:\.[A-Za-z]+)*\.only\b/g,
    what: 'a test that runs alone',
  },
  { form: 'retries', pattern: /\bretries\b/g, what: 'a retry' },
  {
    form: 'axe',
    pattern: /\.(?:exclude|include|disableRules|withRules|withTags|options)\s*\(/g,
    what: 'an axe scan that leaves something out',
    when: (text) => text.includes('@axe-core/playwright'),
  },
];

/** Occurrences in the text of a file under e2e/: [{ form, what, line, text }]. */
export function occurrences(text) {
  const out = [];
  for (const { form, pattern, what, when } of FORMS) {
    if (when && !when(text)) continue;
    for (const m of text.matchAll(pattern)) {
      out.push({ form, what, line: lineOf(text, m.index), text: m[0].trim() });
    }
  }
  return out.sort((a, b) => a.line - b.line);
}

function walk(root, rel, extension, out = []) {
  const dir = join(root, rel);
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : 1,
  )) {
    if (e.isSymbolicLink() || e.name === 'node_modules') continue;
    if (e.isDirectory()) walk(root, `${rel}/${e.name}`, extension, out);
    else if (e.isFile() && e.name.endsWith(extension)) out.push(`${rel}/${e.name}`);
  }
  return out;
}

const withoutComments = (text) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/.*$/gm, '$1');

/** The allow-list: { entries, errors }. A missing file is an empty list. */
function readAllow(root) {
  const file = join(root, ALLOW);
  if (!existsSync(file)) return { entries: [], errors: [] };
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { entries: [], errors: [`${ALLOW}: is not JSON ${HOWTO}`] };
  }
  if (!Array.isArray(data)) {
    return { entries: [], errors: [`${ALLOW}: must be a JSON array ${HOWTO}`] };
  }
  return { entries: data, errors: [] };
}

/** Errors of the allow-list entries on their own (shape and fields), with the entry's number. */
function entryErrors(entries) {
  const errors = [];
  entries.forEach((e, i) => {
    const at = `${ALLOW}: entry ${i + 1}`;
    if (e === null || typeof e !== 'object' || Array.isArray(e)) {
      errors.push(`${at}: is not an object ${HOWTO}`);
      return;
    }
    for (const f of FIELDS) {
      const v = e[f];
      if (typeof v !== 'string' || v.trim() === '' || /^TODO$/i.test(v.trim())) {
        errors.push(`${at}: "${f}" is empty or TODO ${HOWTO}`);
      }
    }
    if (
      typeof e.review === 'string' &&
      e.review.trim() !== '' &&
      !/^TODO$/i.test(e.review.trim())
    ) {
      if (!REVIEW.test(e.review)) {
        errors.push(`${at}: "review" is not autobuild/reports/<step id>.review.md ${HOWTO}`);
      }
    }
    if (typeof e.form === 'string' && e.form.trim() !== '' && !/^TODO$/i.test(e.form.trim())) {
      if (!ALLOWED_FORMS.includes(e.form)) {
        errors.push(
          `${at}: form "${e.form}" can never be allowed (only ${ALLOWED_FORMS.join(', ')}) ${HOWTO}`,
        );
      }
    }
  });
  return errors;
}

function checkSpecs(root, entries) {
  const errors = [];
  const files = walk(root, 'e2e', '.ts');
  const texts = new Map(files.map((f) => [f, readFileSync(join(root, f), 'utf8')]));
  const usable = entries.filter(
    (e) =>
      e &&
      typeof e === 'object' &&
      typeof e.file === 'string' &&
      typeof e.form === 'string' &&
      ALLOWED_FORMS.includes(e.form),
  );
  const count = (file, form) => usable.filter((e) => e.file === file && e.form === form).length;

  for (const [file, text] of texts) {
    const found = occurrences(text);
    for (const form of new Set(found.map((o) => o.form))) {
      const these = found.filter((o) => o.form === form);
      if (ALLOWED_FORMS.includes(form) && count(file, form) >= these.length) continue;
      for (const o of these) {
        const note = ALLOWED_FORMS.includes(form)
          ? ` (${these.length} found, ${count(file, form)} recorded in ${ALLOW})`
          : '';
        errors.push(`${file}:${o.line}: ${o.what} [${form}] "${o.text}"${note} ${HOWTO}`);
      }
    }
  }

  entries.forEach((e, i) => {
    if (!e || typeof e !== 'object' || typeof e.file !== 'string' || e.file.trim() === '') return;
    const at = `${ALLOW}: entry ${i + 1} (${e.file})`;
    const rel = e.file;
    if (!/^e2e\/.+\.ts$/.test(rel) || rel.includes('..')) {
      errors.push(`${at}: the file is not a .ts file under e2e/ ${HOWTO}`);
      return;
    }
    if (!existsSync(join(root, rel))) {
      errors.push(`${at}: the file does not exist ${HOWTO}`);
      return;
    }
    const text = texts.get(rel) ?? readFileSync(join(root, rel), 'utf8');
    if (typeof e.test === 'string' && e.test.trim() !== '' && !text.includes(e.test)) {
      errors.push(`${at}: the test "${e.test}" is not in the file ${HOWTO}`);
    }
    if (ALLOWED_FORMS.includes(e.form) && !occurrences(text).some((o) => o.form === e.form)) {
      errors.push(`${at}: the file holds no "${e.form}" (a stale entry) ${HOWTO}`);
    }
  });
  return errors;
}

function checkConfigs(root) {
  const errors = [];
  if (!existsSync(join(root, 'playwright.config.ts'))) {
    errors.push(`playwright.config.ts: the file is missing ${HOWTO}`);
  }
  const configs = existsSync(root)
    ? readdirSync(root).filter((n) => /^playwright.*\.config\.ts$/.test(n))
    : [];
  for (const name of configs.sort()) {
    const raw = readFileSync(join(root, name), 'utf8');
    const text = withoutComments(raw);
    // Every `retries` of the file (top level, a project, a shorthand key) must read `retries: 0`.
    const retries = [...text.matchAll(/\bretries\b(?:\s*:\s*([^,}\n]+))?/g)];
    if (retries.length === 0) {
      errors.push(`${name}: "retries" is missing; it must be 0 ${HOWTO}`);
    }
    for (const m of retries) {
      const value = (m[1] ?? '').trim();
      if (value !== '0') {
        errors.push(
          `${name}:${lineOf(text, m.index)}: "retries${value ? `: ${value}` : ''}" must be 0 ${HOWTO}`,
        );
      }
    }
    // `grep` and `grepInvert` in any form (a key, a shorthand key, a variable passed on).
    for (const m of text.matchAll(/\b(grepInvert|grep)\b/g)) {
      errors.push(`${name}:${lineOf(text, m.index)}: "${m[1]}" filters the suite ${HOWTO}`);
    }
    if (name === 'playwright.config.ts') {
      // Every testIgnore (top level and each project) must be exactly the list; one must exist.
      const found = [...text.matchAll(/\btestIgnore\b(?:\s*:\s*(\[[^\]]*\]|[^,\n]+))?/g)];
      const exact = (m) => {
        if (!m[1] || !m[1].trim().startsWith('[')) return false;
        const list = [...m[1].matchAll(/(['"`])([^'"`]*)\1/g)].map((x) => x[2]);
        return list.join('\n') === IGNORE.join('\n');
      };
      const wrong = found.length === 0 ? [null] : found.filter((m) => !exact(m));
      for (const m of wrong) {
        errors.push(
          `${name}:${m ? lineOf(text, m.index) : 1}: testIgnore must be exactly ${JSON.stringify(IGNORE).replaceAll('"', "'")} ${HOWTO}`,
        );
      }
    }
  }
  return errors;
}

const SCRIPT_FLAGS =
  /(?:^|\s)(--retries|--grep-invert|--grep|--last-failed|--shard|-g)(?=$|[\s=])/g;

function checkScripts(root) {
  const errors = [];
  const file = join(root, 'package.json');
  if (!existsSync(file)) return errors;
  const raw = readFileSync(file, 'utf8');
  let scripts;
  try {
    scripts = JSON.parse(raw).scripts ?? {};
  } catch {
    return [`package.json: is not JSON ${HOWTO}`];
  }
  // A script runs the suite when it starts the Playwright test runner or runs (pnpm, npm run, yarn) a
  // script that does: `pnpm test:e2e --grep x` narrows the suite as much as the flag itself.
  const runsSuite = new Set();
  const calls = /\b(?:pnpm|npm|yarn)(?:\s+run)?\s+([\w:.-]+)/g;
  for (let changed = true; changed; ) {
    changed = false;
    for (const [name, command] of Object.entries(scripts)) {
      if (runsSuite.has(name) || typeof command !== 'string') continue;
      if (
        /\bplaywright\s+test\b/.test(command) ||
        [...command.matchAll(calls)].some((m) => runsSuite.has(m[1]))
      ) {
        runsSuite.add(name);
        changed = true;
      }
    }
  }
  for (const [name, command] of Object.entries(scripts)) {
    if (!runsSuite.has(name)) continue;
    const at = raw.indexOf(`"${name}"`);
    const line = at < 0 ? 1 : lineOf(raw, at);
    for (const m of command.matchAll(SCRIPT_FLAGS)) {
      errors.push(`package.json:${line}: script "${name}" uses ${m[1]} ${HOWTO}`);
    }
  }
  return errors;
}

/** Errors of the browser suite's files: e2e/, the configurations, the scripts, the allow-list. */
export function checkGate({ root }) {
  const { entries, errors: readErrors } = readAllow(root);
  return [
    ...readErrors,
    ...entryErrors(entries),
    ...checkSpecs(root, entries),
    ...checkConfigs(root),
    ...checkScripts(root),
  ];
}

/** Errors of the review reports of the allow-list entries (`--reviewed`). */
export function checkGateReviewed({ root }) {
  const errors = [];
  const archive = join(root, 'autobuild', 'archive');
  const reportAt = (review) => {
    const name = review.slice(review.lastIndexOf('/') + 1);
    const found = [];
    if (existsSync(join(root, review))) found.push(join(root, review));
    if (existsSync(archive)) {
      for (const run of readdirSync(archive)) {
        const candidate = join(archive, run, 'reports', name);
        if (existsSync(candidate)) found.push(candidate);
      }
    }
    return found;
  };
  const { entries, errors: readErrors } = readAllow(root);
  errors.push(...readErrors);
  entries.forEach((e, i) => {
    if (!e || typeof e !== 'object' || typeof e.review !== 'string' || !REVIEW.test(e.review)) {
      return; // the entry itself is refused by checkGate
    }
    const at = `${e.review} (${ALLOW} entry ${i + 1}, ${e.file})`;
    const reports = reportAt(e.review);
    if (reports.length === 0) errors.push(`${at} does not exist ${HOWTO}`);
    else if (
      typeof e.file === 'string' &&
      !reports.some((f) => readFileSync(f, 'utf8').includes(e.file))
    ) {
      errors.push(`${at} does not name ${e.file} ${HOWTO}`);
    }
  });
  return errors;
}

// Run as a command only when this file is the main script; importing it runs nothing.
const isMain = () => {
  try {
    return pathToFileURL(realpathSync(process.argv[1] ?? '')).href === import.meta.url;
  } catch {
    return false;
  }
};
if (isMain()) {
  const args = process.argv.slice(2);
  const given = args.find((a) => !a.startsWith('--'));
  const root = given === undefined ? repoRoot : resolve(given);
  if (args.includes('--reviewed')) {
    const n = readAllow(root).entries.length;
    finish('e2e-gate', checkGateReviewed({ root }), `${n} recorded exceptions are reviewed`);
  } else {
    const n = readAllow(root).entries.length;
    finish(
      'e2e-gate',
      checkGate({ root }),
      `the browser suite is whole (${n} recorded exceptions)`,
    );
  }
}
