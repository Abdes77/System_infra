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
// a file's imports are loaded once per worker instead of once per file).
const nodePackages = [
  'db',
  'jobs',
  'records',
  'permissions',
  'config',
  'api-contract*',
  'server*',
  'egress',
];
const testFile = '**/*.test.{ts,tsx}';

// Frozen contract tests that are not implemented yet are skipped by `pnpm test`;
// `pnpm test:contract` (ERP_CONTRACT=1) runs everything.
const pending: string[] = JSON.parse(readFileSync('tools/contract-pending.json', 'utf8'));
const skipPending = process.env.ERP_CONTRACT === '1' ? [] : pending.flatMap((p) => [p, `${p}/**`]);
// Slow tests (`*.slow.test.ts`, minutes each) stay out of `pnpm test` and `pnpm verify`;
// ERP_SLOW_TESTS=1 collects them.
const skipSlow = process.env.ERP_SLOW_TESTS === '1' ? [] : ['**/*.slow.test.{ts,tsx}'];
const exclude = [...configDefaults.exclude, ...skipPending, ...skipSlow];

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
    /\b(?:(?:register|unregister|configure|install)[A-Z]\w*|define(?!Config\b|Project\b|Workspace\b)[A-Z]\w*|(?:reset|clear)(?!Timeout\b|Interval\b|Immediate\b)[A-Z]\w*|set(?:Mock)?\w*?(?:ForTests?|Runtime|Seam|DbRole|Clock|Uptime|LimitMs|Runner|Domains)|\w+ForTests?)\s*\(/,
};

/**
 * Files that read module state another file changes, found by running the shared files
 * together (TVSPS04): they keep a fresh module context.
 */
export const MODULE_STATE_FILES: Record<string, string> = {
  // the sweep of expired verification rows runs at most once per process
  'packages/server/test/auth/adapter-functions.test.ts': 'reads module state',
};
const OWN_FILE_PATTERNS: Record<string, RegExp> = {
  'adds process listeners':
    /process\.(on|once|addListener|prependListener|setMaxListeners|removeAllListeners)\s*\(|process\.exitCode\s*=/,
};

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
const FACTS_KEY = JSON.stringify(
  [ISOLATION_PATTERNS, OWN_FILE_PATTERNS, IMPORT].map((p) =>
    p instanceof RegExp ? p.source : Object.entries(p).map(([why, re]) => [why, re.source]),
  ),
);
type StoredFacts = { stamp: string; shared: string[]; own: string[]; imports: string[] };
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
    f = { shared: [], own: [], imports: [] };
    facts.set(abs, f);
    return f;
  }
  const saved = stored[rel];
  if (saved?.stamp === stamp) {
    f = { shared: saved.shared, own: saved.own, imports: saved.imports.map((r) => join(root, r)) };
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
  f = { shared: hits(ISOLATION_PATTERNS), own: hits(OWN_FILE_PATTERNS), imports };
  facts.set(abs, f);
  stored[rel] = { stamp, shared: f.shared, own: f.own, imports: imports.map(relOf) };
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
  const reasons = new Set<string>();
  if (ISOLATED_DIRS.some((dir) => file.startsWith(`${dir}/`))) {
    reasons.add('isolation or permission suite');
  }
  const state = MODULE_STATE_FILES[file];
  if (state) reasons.add(state);
  const start = join(root, file);
  if (!existsSync(start)) return [...reasons].sort();
  for (const why of factsOf(start).own) reasons.add(why);
  const seen = new Set<string>();
  const stack = [start];
  while (stack.length > 0) {
    const abs = stack.pop() as string;
    if (seen.has(abs)) continue;
    seen.add(abs);
    const f = factsOf(abs);
    for (const why of f.shared) reasons.add(why);
    stack.push(...f.imports);
  }
  return [...reasons].sort();
}

/**
 * The node test files that exist now (paths relative to the root), with the exclusions applied:
 * `*.test.ts(x)` under the node packages and `tools/`, without node_modules, `.git`, the slow
 * tests and the pending contract tests (the include and exclude of the node projects, matched
 * by hand: this runs whenever the configuration loads).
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

const isolatedFiles = nodeTestFiles().filter((f) => nodeIsolationReasons(f).length > 0);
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

  /** Vitest's own sharding (`--shard`), loaded only when asked for. */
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

export default defineConfig({
  test: {
    sequence: process.argv.some((a) => a.startsWith('--sequence.shuffle'))
      ? {}
      : { sequencer: SlowFirstSequencer },
    // One worker per CPU (Vitest's default leaves one free): measured faster on 4 CPUs (TVSPS04).
    // `pnpm test:split` keeps Vitest's default: every database test there works on three
    // databases, and the contract suite that opens a connection per table and role
    // (sql-isolation.test.ts, about 3.4 s a test alone) went past its 5 s with four workers.
    maxWorkers: split ? Math.max(1, availableParallelism() - 1) : availableParallelism(),
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: nodeInclude,
          exclude: [...exclude, ...isolatedGlobs],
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
          exclude,
          env,
          globalSetup,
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
