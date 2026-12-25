import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname, join, matchesGlob, relative, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { configDefaults, defineConfig } from 'vitest/config';
import type { TestSequencer, TestSpecification, Vitest } from 'vitest/node';

// The `node` side takes these packages and `tools/`; the `browser` project takes every other
// package (including ones added later) and the apps. The node side is two projects with the same
// environment and setup: `node-isolated` takes the files that need a fresh module context
// (`nodeIsolationReasons`), `node` the rest, which share their worker's modules (`isolate: false`:
// a file's imports are loaded once per worker instead of once per file); `node-alone` takes the
// few files that run alone at the end of the run (`ALONE_FILES`).
const nodePackages = [
  'db',
  'jobs',
  'records',
  'permissions',
  'config',
  'api-contract*',
  'server*',
  'egress',
  'knowledge',
  'script-*',
];
const testFile = '**/*.test.{ts,tsx}';

// Frozen contract tests that are not implemented yet are skipped by `pnpm test`;
// `pnpm test:contract` (ERP_CONTRACT=1) runs everything.
const pending: string[] = JSON.parse(readFileSync('tools/contract-pending.json', 'utf8'));
const skipPending = process.env.ERP_CONTRACT === '1' ? [] : pending.flatMap((p) => [p, `${p}/**`]);
// Slow tests (`*.slow.test.ts`, minutes each) stay out of `pnpm test` and `pnpm verify`;
// ERP_SLOW_TESTS=1 collects them.
const skipSlow = process.env.ERP_SLOW_TESTS === '1' ? [] : ['**/*.slow.test.{ts,tsx}'];
// Tests against the local hot standby (`*.replica.test.ts`) need `pnpm db:replica`; only
// `pnpm test:replica` collects them (ERP_REPLICA_TESTS=1), so `pnpm test` skips nothing.
const skipReplica = process.env.ERP_REPLICA_TESTS === '1' ? [] : ['**/*.replica.test.{ts,tsx}'];
const exclude = [...configDefaults.exclude, ...skipPending, ...skipSlow, ...skipReplica];

// Connection URLs and the rest of the local test environment.
// `pnpm test:split` (ERP_TEST_ENV=split) uses three databases: .env.test.split.
const split = process.env.ERP_TEST_ENV === 'split';
const env = parseEnv(readFileSync(split ? '.env.test.split' : '.env.test', 'utf8'));
const globalSetup = ['tools/db/global-setup.mjs'];

const root = dirname(new URL(import.meta.url).pathname);
const nodeInclude = [...nodePackages.map((n) => `packages/${n}/${testFile}`), `tools/${testFile}`];

// ---------- which node files keep a fresh module context ----------

/** Suites that always run isolated, whatever their text: tenant isolation and permissions. */
const ISOLATED_DIRS = [
  'packages/server/test/isolation',
  'packages/server/test/permissions',
  'packages/server/test/security',
  'packages/permissions/test',
];
export const ISOLATED_SUITES = ISOLATED_DIRS.map((dir) => `${dir}/${testFile}`);

/**
 * What makes a file need its own module context, searched in the test file and in every local
 * file it imports (relative imports, transitively; product code under `packages/<name>/src` is
 * not searched: it changes none of these). `process` listeners count only in the test file itself
 * (a helper adds its listeners once, at import or inside a command's main).
 */
export const ISOLATION_PATTERNS: Record<string, RegExp> = {
  'mocks modules':
    /\bvi\s*\.\s*(mock|doMock|unmock|doUnmock|resetModules|importActual|importMock)\b/,
  'stubs env or globals': /\bvi\s*\.\s*(stubEnv|stubGlobal)\b/,
  'writes process.env':
    /process\.env(\.[\w$]+|\[[^\]]+\])\s*(=(?!=)|\?\?=|\|\|=|&&=)|delete\s+process\.env|Object\.assign\(\s*process\.env|process\.env\s*=(?!=)/,
  'changes the working directory': /process\.(chdir|umask)\s*\(/,
  'writes a global':
    /\b(globalThis|global)(\.[\w$]+|\[[^\]]+\])\s*=(?!=)|\(\s*(globalThis|global)\s+as\b[^)]*\)(\.[\w$]+|\[[^\]]+\])\s*=(?!=)/,
  'fakes timers': /\bvi\s*\.\s*useFakeTimers\b/,
  'spies on shared objects': /\bvi\s*\.\s*spyOn\b/,
  // The seams of module state: registries, caches, runtimes and test hooks set from a test.
  'changes module state':
    /\b(?:(?:register|unregister|configure|install)[A-Z]\w*|define(?!Config\b|Project\b|Workspace\b)[A-Z]\w*|(?:reset|clear)(?!Timeout\b|Interval\b|Immediate\b)[A-Z]\w*|set(?:Mock)?\w*?(?:ForTests?|Runtime|Seam|DbRole|Clock|Uptime|LimitMs|Runner|Domains|FakeWire)|\w+ForTests?)\s*\(/,
};

/**
 * Files that read module state another file changes, found by running the shared files
 * together (TVSPS04): they keep a fresh module context.
 */
export const MODULE_STATE_FILES: Record<string, string> = {
  // the sweep of expired verification rows runs at most once per process
  'packages/server/test/auth/adapter-functions.test.ts': 'reads module state',
};
/**
 * Files that undo what they change (UNDOABLE_REASONS) but stay isolated all the same: the shared
 * files run first, while the run starts its workers and the lane of typecheck, lint and check
 * runs beside it, and these files have cases near their 5 s limit there (TVSPS05a).
 */
export const KEEP_ISOLATED_FILES: Record<string, string> = {
  // five tsx starts of the admin entry, 4.1 to 4.4 s a case isolated (TVSPS05 runs), 4.9 to 5.3 s
  // and four of them over 5 s among the first shared files (TVSPS05a run 1)
  'packages/server-admin/test/gate/entry.test.ts': 'starts processes near its 5 s limit',
  // two tsx starts of the server entry, up to 4.2 s a case isolated (TVSPS05 runs), 5.1 s among
  // the first shared files (TVSPS05a run 2)
  'packages/server/test/request-path/request-path.test.ts': 'starts processes near its 5 s limit',
};
const OWN_FILE_PATTERNS: Record<string, RegExp> = {
  'adds process listeners':
    /process\.(on|once|addListener|prependListener|setMaxListeners|removeAllListeners)\s*\(|process\.exitCode\s*=/,
};

/**
 * The isolation reasons a test file can undo itself, by cause: the cause (searched in the test
 * file and every local file it imports, as `ISOLATION_PATTERNS`) and the call that undoes every
 * use of it. A reason is undone, and the file may share its worker's modules, when for every
 * cause of the reason that the file or a helper shows, an `afterEach` or `afterAll` hook at the
 * top level of the test file itself calls the undo (it then runs after every case of the file,
 * whatever describe the cause is in), and no helper shows the cause at its own top level (a
 * helper's top-level code runs once per shared worker, not once per file).
 */
export const UNDOABLE_REASONS: Record<string, { cause: RegExp; undo: RegExp }[]> = {
  'stubs env or globals': [
    { cause: /\bvi\s*\.\s*stubEnv\b/, undo: /\bvi\s*\.\s*unstubAllEnvs\s*\(\s*\)/ },
    { cause: /\bvi\s*\.\s*stubGlobal\b/, undo: /\bvi\s*\.\s*unstubAllGlobals\s*\(\s*\)/ },
  ],
  'spies on shared objects': [
    { cause: /\bvi\s*\.\s*spyOn\b/, undo: /\bvi\s*\.\s*restoreAllMocks\s*\(\s*\)/ },
  ],
  'fakes timers': [
    { cause: /\bvi\s*\.\s*useFakeTimers\b/, undo: /\bvi\s*\.\s*useRealTimers\s*\(\s*\)/ },
  ],
};

/** The code of a file at its top level: nesting depth per character, comments and strings blanked. */
export interface TopLevel {
  /** The depth of brackets (`(`, `[`, `{`, `${`) at each character. */
  depth: Uint16Array;
  /** The text with comments, string and template text and regular expressions blanked. */
  code: string;
  /** The `afterEach(…)` and `afterAll(…)` calls at the top level, as code. */
  afterHooks: string[];
}

const REGEX_AFTER = new Set([...'(,=:[!&|?{};+-*%<>~^']);
const REGEX_AFTER_WORDS = new Set([
  'return',
  'typeof',
  'case',
  'do',
  'else',
  'in',
  'of',
  'void',
  'yield',
  'await',
  'delete',
  'new',
  'throw',
]);

/**
 * Reads a file's structure: what is at its top level and its top-level after hooks. A small
 * scanner of TypeScript text (comments, strings, template literals, regular expressions,
 * brackets); null when the text does not end balanced, and the file is then taken to undo nothing.
 */
export function scanTopLevel(text: string): TopLevel | null {
  const n = text.length;
  const depth = new Uint16Array(n);
  const code = text.split('');
  const stack: string[] = [];
  const afterHooks: string[] = [];
  const blank = (from: number, to: number) => {
    for (let k = from; k < to && k < n; k++) if (code[k] !== '\n') code[k] = ' ';
  };
  let hookStart = -1;
  let prev = '';
  let word = '';
  let template = false;
  let i = 0;
  while (i < n) {
    depth[i] = stack.length;
    const c = text[i] as string;
    if (template) {
      if (c === '\\') {
        blank(i, i + 2);
        i += 2;
      } else if (c === '`') {
        template = false;
        prev = 'a';
        i++;
      } else if (c === '$' && text[i + 1] === '{') {
        stack.push('${');
        template = false;
        prev = '{';
        i += 2;
      } else {
        blank(i, i + 1);
        i++;
      }
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      const end = text.indexOf('\n', i);
      const to = end < 0 ? n : end;
      blank(i, to);
      i = to;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      if (end < 0) return null;
      blank(i, end + 2);
      i = end + 2;
      continue;
    }
    if (c === '/' && (prev === '' || REGEX_AFTER.has(prev) || REGEX_AFTER_WORDS.has(word))) {
      let k = i + 1;
      let inClass = false;
      for (; k < n; k++) {
        const r = text[k];
        if (r === '\\') k++;
        else if (r === '\n') return null;
        else if (inClass) inClass = r !== ']';
        else if (r === '[') inClass = true;
        else if (r === '/') break;
      }
      if (k >= n) return null;
      k++;
      while (k < n && /[a-z]/i.test(text[k] as string)) k++;
      blank(i, k);
      prev = 'a';
      word = '';
      i = k;
      continue;
    }
    if (c === "'" || c === '"') {
      let k = i + 1;
      for (; k < n && text[k] !== c; k++) {
        if (text[k] === '\\') k++;
        else if (text[k] === '\n') return null;
      }
      if (k >= n) return null;
      blank(i + 1, k);
      prev = 'a';
      word = '';
      i = k + 1;
      continue;
    }
    if (c === '`') {
      template = true;
      i++;
      continue;
    }
    if (/[\w$]/.test(c)) {
      if (!/[\w$]/.test(text[i - 1] ?? '')) {
        word = '';
        if (stack.length === 0 && hookStart < 0 && text[i - 1] !== '.') {
          const m = /^(afterEach|afterAll)\s*\(/.exec(text.slice(i, i + 40));
          if (m) hookStart = i;
        }
      }
      word += c;
      prev = c;
      i++;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      stack.push(c);
    } else if (c === ')' || c === ']' || c === '}') {
      const open = stack.pop();
      if (open === undefined) return null;
      if (open === '${') {
        if (c !== '}') return null;
        template = true;
        i++;
        continue;
      }
      if ('([{'.indexOf(open) !== ')]}'.indexOf(c)) return null;
      if (c === ')' && stack.length === 0 && hookStart >= 0) {
        afterHooks.push(code.slice(hookStart, i + 1).join(''));
        hookStart = -1;
      }
    }
    if (!/\s/.test(c)) {
      prev = c;
      word = '';
    }
    i++;
  }
  if (stack.length > 0 || template) return null;
  return { depth, code: code.join(''), afterHooks };
}

/** The causes of UNDOABLE_REASONS a file's text shows (`<reason>#<index>`), and where. */
function causesOf(text: string): { causes: string[]; topCauses: string[]; undoes: string[] } {
  const scan = scanTopLevel(text);
  const causes: string[] = [];
  const topCauses: string[] = [];
  const undoes: string[] = [];
  for (const [why, list] of Object.entries(UNDOABLE_REASONS)) {
    list.forEach(({ cause, undo }, index) => {
      const key = `${why}#${index}`;
      // the undo counts in the hooks of a file that does not show the cause (a helper may)
      if (scan?.afterHooks.some((hook) => undo.test(hook))) undoes.push(key);
      const at = [...text.matchAll(new RegExp(cause.source, 'g'))].map((m) => m.index ?? 0);
      if (at.length === 0) return;
      causes.push(key);
      // a cause outside every bracket is top-level code; one whose place cannot be read counts so
      if (!scan || at.some((p) => scan.depth[p] === 0)) topCauses.push(key);
    });
  }
  return { causes, topCauses, undoes };
}

const IMPORT =
  /(?:import|export)\s[^'"]*?from\s*['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]\s*\)|import\s+['"](\.[^'"]+)['"]/g;

function resolveLocal(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`];
  if (/\.js$/.test(base)) candidates.push(base.replace(/\.js$/, '.ts'));
  candidates.push(join(base, 'index.ts'));
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

interface FileFacts {
  /** The reasons of ISOLATION_PATTERNS this file's own text shows. */
  shared: string[];
  /** The causes of UNDOABLE_REASONS it shows (`<reason>#<index>`), anywhere in its text. */
  causes: string[];
  /** Those of them it shows at its top level (or anywhere, when its text cannot be read). */
  topCauses: string[];
  /** The causes its own top-level `afterEach` / `afterAll` hooks undo. */
  undoes: string[];
  /** The reasons of OWN_FILE_PATTERNS this file's own text shows. */
  own: string[];
  /** The local files it imports (absolute), outside product code. */
  imports: string[];
}
const facts = new Map<string, FileFacts>();

// The facts of earlier loads, kept on disk by file (relative path) while the file's size and change
// time stay the same and the patterns are the ones they were found with: the configuration loads
// in every vitest process, and reading every node test file each time costs a few hundred ms.
const FACTS_FILE = join(root, 'node_modules', '.cache', 'erp-vitest-isolation.json');
const FACTS_KEY = JSON.stringify([
  ...[ISOLATION_PATTERNS, OWN_FILE_PATTERNS, IMPORT].map((p) =>
    p instanceof RegExp ? p.source : Object.entries(p).map(([why, re]) => [why, re.source]),
  ),
  Object.entries(UNDOABLE_REASONS).map(([why, list]) => [
    why,
    list.map(({ cause, undo }) => [cause.source, undo.source]),
  ]),
  scanTopLevel.toString(),
  causesOf.toString(),
]);
type StoredFacts = {
  stamp: string;
  shared: string[];
  own: string[];
  imports: string[];
  causes: string[];
  topCauses: string[];
  undoes: string[];
};
let stored: Record<string, StoredFacts> = {};
try {
  const saved = JSON.parse(readFileSync(FACTS_FILE, 'utf8'));
  if (saved?.key === FACTS_KEY && saved.files && typeof saved.files === 'object')
    stored = saved.files;
} catch {
  // no facts yet, or unreadable: found again
}
let storedChanged = false;

const relOf = (abs: string) => relative(root, abs).split('\\').join('/');

/** What one local file shows by itself; read once per process, or taken from the stored facts. */
function factsOf(abs: string): FileFacts {
  let f = facts.get(abs);
  if (f) return f;
  const rel = relOf(abs);
  let stamp: string;
  try {
    const st = statSync(abs);
    stamp = `${st.size}:${st.mtimeMs}:${st.ctimeMs}`;
  } catch {
    f = { shared: [], own: [], imports: [], causes: [], topCauses: [], undoes: [] };
    facts.set(abs, f);
    return f;
  }
  const saved = stored[rel];
  if (saved?.stamp === stamp) {
    f = {
      shared: saved.shared,
      own: saved.own,
      imports: saved.imports.map((r) => join(root, r)),
      causes: saved.causes,
      topCauses: saved.topCauses,
      undoes: saved.undoes,
    };
    facts.set(abs, f);
    return f;
  }
  const text = readFileSync(abs, 'utf8');
  const hits = (patterns: Record<string, RegExp>) =>
    Object.entries(patterns)
      .filter(([, re]) => re.test(text))
      .map(([why]) => why);
  const imports: string[] = [];
  for (const m of text.matchAll(IMPORT)) {
    const target = resolveLocal(abs, (m[1] ?? m[2] ?? m[3]) as string);
    if (!target) continue;
    const to = relOf(target);
    if (to.startsWith('..') || to.includes('node_modules/') || /^packages\/[^/]+\/src\//.test(to)) {
      continue;
    }
    imports.push(target);
  }
  f = {
    shared: hits(ISOLATION_PATTERNS),
    own: hits(OWN_FILE_PATTERNS),
    imports,
    ...causesOf(text),
  };
  facts.set(abs, f);
  stored[rel] = {
    stamp,
    shared: f.shared,
    own: f.own,
    imports: imports.map(relOf),
    causes: f.causes,
    topCauses: f.topCauses,
    undoes: f.undoes,
  };
  storedChanged = true;
  return f;
}

/** Writes the facts found in this load for the next one (a whole file at once; errors ignored). */
function storeFacts(): void {
  if (!storedChanged) return;
  try {
    mkdirSync(dirname(FACTS_FILE), { recursive: true });
    const tmp = `${FACTS_FILE}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ key: FACTS_KEY, files: stored }));
    renameSync(tmp, FACTS_FILE);
    storedChanged = false;
  } catch {
    // a read-only or missing node_modules: the next load reads the files again
  }
}

/**
 * The reasons a node test file (path relative to the root) needs a fresh module context; empty
 * when it may share its worker's modules with other files.
 */
export function nodeIsolationReasons(file: string): string[] {
  return isolationOf(file).reasons;
}

/**
 * The reasons of UNDOABLE_REASONS a node test file (path relative to the root) shows and undoes
 * itself; they are not among its `nodeIsolationReasons`.
 */
export function nodeUndoneReasons(file: string): string[] {
  return isolationOf(file).undone;
}

function isolationOf(file: string): { reasons: string[]; undone: string[] } {
  const reasons = new Set<string>();
  if (ISOLATED_DIRS.some((dir) => file.startsWith(`${dir}/`))) {
    reasons.add('isolation or permission suite');
  }
  const state = MODULE_STATE_FILES[file];
  if (state) reasons.add(state);
  const keep = KEEP_ISOLATED_FILES[file];
  if (keep) reasons.add(keep);
  const start = join(root, file);
  if (!existsSync(start)) return { reasons: [...reasons].sort(), undone: [] };
  const own = factsOf(start);
  for (const why of own.own) reasons.add(why);
  const causes = new Set<string>();
  const helperTop = new Set<string>();
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const abs = stack.pop() as string;
    if (seen.has(abs)) continue;
    seen.add(abs);
    const f = factsOf(abs);
    for (const why of f.shared) reasons.add(why);
    for (const c of f.causes) causes.add(c);
    if (abs !== start) for (const c of f.topCauses) helperTop.add(c);
    stack.push(...f.imports);
  }
  const undone: string[] = [];
  for (const [why, list] of Object.entries(UNDOABLE_REASONS)) {
    if (!reasons.has(why)) continue;
    const shown = list.map((_, i) => `${why}#${i}`).filter((c) => causes.has(c));
    if (shown.length > 0 && shown.every((c) => !helperTop.has(c) && own.undoes.includes(c))) {
      reasons.delete(why);
      undone.push(why);
    }
  }
  return { reasons: [...reasons].sort(), undone: undone.sort() };
}

/**
 * The node test files that exist now (paths relative to the root), with the exclusions applied:
 * `*.test.ts(x)` under the node packages and `tools/`, without node_modules, `.git`, the slow
 * tests, the standby tests and the pending contract tests (the include and exclude of the node
 * projects, matched by hand: this runs whenever the configuration loads).
 */
export function nodeTestFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(join(root, dir), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink() || ['node_modules', '.git', 'dist', '.turbo'].includes(e.name))
        continue;
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (
        /\.test\.tsx?$/.test(e.name) &&
        !(skipSlow.length > 0 && /\.slow\.test\.tsx?$/.test(e.name)) &&
        !(skipReplica.length > 0 && /\.replica\.test\.tsx?$/.test(e.name)) &&
        !(skipPending.length > 0 && pending.some((p) => rel === p || rel.startsWith(`${p}/`)))
      ) {
        out.push(rel);
      }
    }
  };
  const node = new RegExp(`^(${nodePackages.map((n) => n.replace('*', '.*')).join('|')})$`);
  for (const e of readdirSync(join(root, 'packages'), { withFileTypes: true })) {
    if (e.isDirectory() && node.test(e.name)) walk(`packages/${e.name}`);
  }
  walk('tools');
  return out.sort();
}

/** A literal path as a pattern: every glob character in a class of its own (`[*]`). */
export const literalGlob = (file: string) => file.replace(/[*?[\]{}()]/g, '[$&]');

const globMatchers = new Map<string, (file: string) => boolean>();
/**
 * `matchesGlob(file, glob)` of node:path, with a pattern written by `literalGlob` compared as the
 * plain path it stands for (the same answer, without compiling hundreds of literal patterns for
 * every file; for the tests that check which project runs a file).
 */
export function globMatches(file: string, glob: string): boolean {
  let match = globMatchers.get(glob);
  if (!match) {
    const plain = glob.replace(/\[(.)\]/g, '$1');
    match = literalGlob(plain) === glob ? (f) => f === plain : (f) => matchesGlob(f, glob);
    globMatchers.set(glob, match);
  }
  return match(file);
}

/**
 * Node files that run alone, after every other file of the run (project `node-alone`: one worker,
 * a fresh module context, the same environment and setup; Vitest runs such a project as a group
 * of its own at the end). Only files measured near their 5 s limit even with nothing else
 * running, pure CPU cases that the load of a full run on GitHub's 4-vCPU runner pushes over it,
 * or a measurement of the product's speed whose target it meets alone and misses only under that
 * load; and a file that opens so many connections that the local server has none left for others,
 * or a file that needs so many connections at once that the others would get none.
 */
export const ALONE_FILES: Record<string, string> = {
  // A fresh connection per table, role and tenant database. Since 23 December 2026 in cases of
  // 20 tables, about 0.4 to 0.6 s each alone; before, one case held every table and passed 5 s
  // beside other files (TVSPS04 review, TVSPS05). Not measured beside the suite since the cut,
  // so it stays here.
  'packages/db/test/contract/sql-isolation.test.ts': 'opens a fresh connection per table and role',
  // Pure CPU, no database ("over 4,000 generated rules"): 2.2 to 3.2 s alone, 3.6 to 6.5 s
  // (median 4.57 s, 3 of 20 over 5 s) beside the whole suite (`under-load.mjs --runs 20`);
  // over 5 s in GitHub's verify on 21 December 2026 (runs 50761698730, 50805003179 and
  // 50808694272; docs/DECISIONS.md, "Chain C test repairs").
  'packages/records/test/scope-index-review/implies.test.ts':
    'pure CPU case pushed over its 5 s limit by a full run',
  // A measurement of the job path's speed (TK4: the second tenant's p95 wait from commit to
  // start at most 3 s; real commits, dispatcher and worker in one process): p95 1.26 to 1.29 s
  // (phase 1) and 1.33 to 1.70 s (phase 2) alone; 3,527 ms in GitHub's verify on 21 December
  // 2026 (run 50828318755). On two CPUs here 3,012 and 3,268 ms in 2 of 5 runs beside the whole
  // suite, 1.35 to 1.60 s in 5 of 5 alone (docs/DECISIONS.md, "Chain C test repairs 2"). The
  // file takes about 37 s alone.
  'packages/jobs/test/tenant-drain.test.ts':
    'a speed measurement pushed over its target by a full run',
  // A measurement of speed (Q40.614: deciding 100,000 import rows under 2 s of CPU time, best of
  // three runs), pure CPU: 1,448 to 1,727 ms alone, 1,422 ms in a full `pnpm verify` on four
  // CPUs. Alone for the room to its target, which a slower or busier machine would use up
  // (docs/DECISIONS.md, TIMPD1S04).
  'packages/server/test/intake/decide/speed.test.ts':
    'a speed measurement close to its target, kept from the load of a full run',
  // Fifty tenants on fifty connections at one moment (TADSS05b, attack case A8-1). The suite holds
  // 46 to 59 of the local server's 100 (97 for our roles), so beside it the limit is reached and
  // the driver waits and tries again in silence: this file and tests of other files then ran over
  // 5 s (one of three runs of `packages/db`). Alone the case takes 0.3 s, the file 8 s.
  'packages/db/test/ads-platform-state.test.ts': 'opens fifty connections at once',
  // Fifty connections at once, one for each tenant that claims the same route (attack case A1-1):
  // half of the 100 the server has. Beside `packages/db` alone 98 were open in 1 of 2 runs (ordinary
  // roles get 97); connections kept to the end of the file starved two other files of
  // theirs in 2 of 2 runs (23 December 2026, TADSS05c). The file takes about 7 s.
  'packages/db/test/ads-routes.test.ts': 'opens half of the connections the server has',
};
const aloneGlobs = Object.keys(ALONE_FILES).map(literalGlob);

const isolatedFiles = nodeTestFiles().filter(
  (f) => !(f in ALONE_FILES) && nodeIsolationReasons(f).length > 0,
);
storeFacts();
const isolatedGlobs = [...ISOLATED_SUITES, ...isolatedFiles.map(literalGlob)];

/**
 * The order of the files: Vitest's (failed first, then the longest by the durations of earlier
 * runs; a file with no earlier duration first, larger files before smaller), but over all
 * projects at once instead of one project after another, so the slowest files of every project
 * start first and short files fill the end. The shared files go before the isolated ones, all
 * together (a shared worker is kept only while the next file in the queue is a shared one): they
 * then run while the run's own tenants are still few, which tests that walk every active tenant
 * of the shared database need (`upgrades.candidates` in upgrades.test.ts timed out late in the
 * run). A command line
 * that asks for a shuffled order (`--sequence.shuffle`, `--sequence.shuffle.files`) gets Vitest's
 * own random sequencer instead (`--sequence.seed`).
 */
export class SlowFirstSequencer implements TestSequencer {
  constructor(private readonly ctx: Vitest) {}

  /**
   * Vitest's own sharding (`--shard`), loaded only when asked for. GitHub runs every shard on a
   * machine of its own, and each works out the split by itself: it must depend only on the list of
   * files and their paths, as Vitest's does (a hash of the path). Never on anything that can differ
   * between machines, such as the durations of earlier runs (`sort` may use those: it orders one
   * machine's files): a file could then fall between the shards and run nowhere.
   */
  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { BaseSequencer } = await import('vitest/node');
    return new BaseSequencer(this.ctx).shard(files);
  }

  async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const cache = this.ctx.cache;
    // A file without a result in its project takes its result in another one (a file that moved
    // between the node projects keeps its place).
    const resultOf = (f: TestSpecification) =>
      cache.getTestSpecificationResult(f) ??
      this.ctx.projects
        .filter((p) => p !== f.project)
        .map((p) => cache.getTestSpecificationResult(p.createSpecification(f.moduleId)))
        .find((r) => r !== undefined);
    const known = new Map(files.map((f) => [f, resultOf(f)]));
    const sizes = new Map<TestSpecification, number>();
    for (const f of files) {
      if (!known.get(f)) {
        try {
          sizes.set(f, statSync(f.moduleId).size);
        } catch {
          sizes.set(f, 0);
        }
      }
    }
    return [...files].sort((a, b) => {
      const order = a.project.config.sequence.groupOrder - b.project.config.sequence.groupOrder;
      if (order !== 0) return order;
      const isolated = Number(a.project.config.isolate) - Number(b.project.config.isolate);
      if (isolated !== 0) return isolated;
      const ra = known.get(a);
      const rb = known.get(b);
      if (!ra || !rb) {
        if (!ra && rb) return -1;
        if (ra && !rb) return 1;
        return (sizes.get(b) ?? 0) - (sizes.get(a) ?? 0);
      }
      if (ra.failed !== rb.failed) return ra.failed ? -1 : 1;
      return rb.duration - ra.duration;
    });
  }
}

/**
 * The test workers for a machine of `cpus` CPUs: one per CPU but one, which PostgreSQL (on the
 * same machine in `pnpm verify` and in CI) and Vitest's own process keep; at least one. With one
 * worker per CPU, GitHub's 4-vCPU runner failed a 5 s and a 10 s limit, and two CPUs ran a 5 s
 * case at 4.4 s (docs/DECISIONS.md, "TVSP close").
 */
export function workersFor(cpus: number): number {
  return Math.max(1, Math.floor(cpus) - 1);
}

export default defineConfig({
  test: {
    sequence: process.argv.some((a) => a.startsWith('--sequence.shuffle'))
      ? {}
      : { sequencer: SlowFirstSequencer },
    // One CPU is left to PostgreSQL, which runs on the same machine in verify and in CI
    // (`workersFor`; docs/DECISIONS.md, "TVSP close"). One worker per CPU passed here but failed
    // on GitHub's 4-vCPU runner (5 s and 10 s limits).
    maxWorkers: workersFor(availableParallelism()),
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: nodeInclude,
          exclude: [...exclude, ...isolatedGlobs, ...aloneGlobs],
          env,
          globalSetup,
          isolate: false,
        },
      },
      {
        test: {
          name: 'node-isolated',
          environment: 'node',
          include: isolatedGlobs,
          exclude: [...exclude, ...aloneGlobs],
          env,
          globalSetup,
        },
      },
      {
        test: {
          name: 'node-alone',
          environment: 'node',
          include: aloneGlobs,
          exclude,
          env,
          globalSetup,
          isolate: true,
          maxWorkers: 1,
        },
      },
      {
        test: {
          name: 'browser',
          environment: 'happy-dom',
          include: [`packages/*/${testFile}`, `apps/**/${testFile}`],
          exclude: [...exclude, ...nodePackages.map((n) => `packages/${n}/**`)],
          env,
        },
      },
    ],
  },
});
