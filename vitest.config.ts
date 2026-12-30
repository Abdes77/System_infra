import { createHash } from 'node:crypto';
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
import { readDurations, splitShards } from './tools/test/shard-split.mjs';

// The `node` side takes these packages and `tools/`; the `browser` side takes every other package
// (including ones added later) and the apps. The projects of a side have the same environment and
// setup; they differ in what a file shares with the files before it (TVSP2S06, docs/DECISIONS.md):
// - `node`: the worker's modules and connections (`isolate: false`: a file's imports are loaded once
//   per worker instead of once per file);
// - `node-fresh`: the worker and the packages it loaded; every file starts and ends with fresh
//   modules of its own (`FRESH_MODULE_REASONS`);
// - `node-isolated`: nothing, the files that need a process of their own (`nodeIsolationReasons`);
// - `node-alone`: nothing, and no other file runs beside them, at the end (`ALONE_FILES`);
// - `browser`: the worker's modules and page; `browser-isolated`: nothing, the files that use the
//   page or need modules of their own (`browserIsolationReasons`).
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
const root = dirname(new URL(import.meta.url).pathname);
const env = {
  ...parseEnv(readFileSync(split ? '.env.test.split' : '.env.test', 'utf8')),
  // Node keeps what V8 compiled of a package for the next process: a run starts 600 workers and
  // hundreds of children, most of which load the whole server. An entry is taken only for the same
  // text, version of Node and flags (docs/DECISIONS.md, "TVSP2, local time").
  NODE_COMPILE_CACHE:
    process.env.NODE_COMPILE_CACHE ?? join(root, 'node_modules', '.cache', 'erp-compile'),
};
const globalSetup = ['tools/db/global-setup.mjs'];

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
  // Clients, sign-in instances and gates the product makes once per process, on first use, from
  // these variables: the module keeps the values after the environment is put back.
  // Second half: a file that stubs by a computed name (`for (const [name, value] of …)`) and lists
  // one of them, as a key or an item.
  'stubs what a module keeps':
    /\bvi\s*\.\s*stubEnv\s*\(\s*['"](?:STRIPE_MOCK_URL|STRIPE_SECRET_KEY|AUTH_SECRET|APP_DOMAIN|SIGNIN_METHODS|EGRESS_BLOCKED_HOSTS)['"]|^(?=[\s\S]*?\bvi\s*\.\s*stubEnv\s*\(\s*[^'"\s)])[\s\S]*?(?<![.\w$])(?:STRIPE_MOCK_URL|STRIPE_SECRET_KEY|AUTH_SECRET|APP_DOMAIN|SIGNIN_METHODS|EGRESS_BLOCKED_HOSTS)['"]?\s*[:,\]]/,
  'writes process.env':
    /process\.env(\.[\w$]+|\[[^\]]+\])\s*(=(?!=)|\?\?=|\|\|=|&&=)|delete\s+process\.env|Object\.assign\(\s*process\.env|process\.env\s*=(?!=)/,
  'changes the working directory': /process\.(chdir|umask)\s*\(/,
  'writes a global':
    /\b(globalThis|global)(\.[\w$]+|\[[^\]]+\])\s*=(?!=)|\(\s*(globalThis|global)\s+as\b[^)]*\)(\.[\w$]+|\[[^\]]+\])\s*=(?!=)|\bdefineProperty\(\s*(?:(?:globalThis|global|process|window|document|navigator)\b|[\w.]*\bproto(?:type)?\b)/,
  'fakes timers': /\bvi\s*\.\s*useFakeTimers\b/,
  // `newId()` never goes back: after a clock set ahead every later id of its module carries that time.
  'moves the clock':
    /\bvi\s*\.\s*(?:setSystemTime|advanceTimers\w*|runAllTimers\w*|runOnlyPendingTimers\w*)\b|\bspyOn\s*\(\s*(?:globalThis\s*\.\s*)?Date\b|\bDate\s*\.\s*now\s*=(?!=)|\bstubGlobal\s*\(\s*['"]Date['"]/,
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
  // Pure CPU. Isolated 1.2 to 1.7 s a case on GitHub (four runs of main), in a worker that had run
  // hundreds of other files 1.4, 2.6 and 4.1 s: what V8 compiled for others does not fit it.
  'tools/kpi/test/posts.test.ts': 'pure CPU cases that a shared worker makes much slower',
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

const calls = (name: string) => new RegExp(`\\b${name}\\b`);
const callsNull = (name: string) => new RegExp(`\\b${name}\\s*\\(\\s*null\\s*\\)`);
const EMPTY_JOBS = [calls('resetJobs')];
// These also set the scrubber, the error reporter and the after-run hook, which `resetJobs` leaves.
const EMPTY_JOBS_AND_OPTIONS = [...EMPTY_JOBS, /\bconfigureJobs\s*\(\s*\{\s*\}\s*\)/];
/**
 * What the seams of 'changes module state' do, by name, each read in its source (TVSP2S06):
 * - `resets`: the call itself puts a cache, a counter or a registry back to what the module starts
 *   with, so it leaves nothing for a later file;
 * - `no state`: the name matches the pattern, but the call changes no module state (it writes rows,
 *   calls the API, or fills an object the test made itself);
 * - patterns: the calls that undo it. The seam is undone when a top-level `afterEach` / `afterAll`
 *   hook of the test file itself makes every one of them, as for `UNDOABLE_REASONS`.
 * A name that is not listed has no undo: its file keeps a fresh module context.
 */
export const MODULE_STATE_SEAMS: Record<string, 'resets' | 'no state' | RegExp[]> = {
  resetGuardLimits: 'resets',
  resetIndexPlanCounts: 'resets',
  resetIndexPlanLimits: 'resets',
  resetJobs: 'resets',
  resetLoaderCaches: 'resets',
  resetLogFlagCache: 'resets',
  resetEInvoiceFixture: 'resets',
  resetReportThrottle: 'resets',
  resetSigninWarnings: 'resets',
  resetSplitStatements: 'resets',
  resetWorkflowCheckCache: 'resets',
  clearPeopleCache: 'resets',
  clearReferenceRateCache: 'resets',
  clearStaffRoleCache: 'resets',
  clearTestStepRunners: 'resets',

  // packages/server/test/billing/support.ts: finishes a sign-up (rows only)
  provisionForTest: 'no state',
  // packages/server-admin/test/credits/support.ts: deletes rows
  clearMonths: 'no state',
  // packages/server-admin/src/credits/store.ts: writes a row
  setManualUptime: 'no state',
  // `Object.defineProperty` on an object of the test itself; on a global or a prototype, which
  // outlive the file, it is 'writes a global'
  defineProperty: 'no state',
  // packages/server/test/auth: a passkey of a signed-in test user, through the API
  registerOptions: 'no state',
  registerPasskey: 'no state',
  // packages/server/src/adapters/einvoice.ts: a method of the adapter, called on a fixture
  registerSender: 'no state',
  // packages/settings-registry/src/define.ts: they answer a declaration; registering it is
  // `registerModuleSettings`
  defineModule: 'no state',
  defineSetting: 'no state',
  // packages/ai-evals/src/grade/rubric.ts, packages/blocks/src/contract.ts,
  // packages/print/src/walk.ts: they check a definition and answer it
  defineRubric: 'no state',
  defineBlock: 'no state',
  definePrint: 'no state',
  // packages/ads-signals/test/cases-run.ts: test cases, as REGISTERS_TESTS
  registerCaseFiles: 'no state',
  registerFile: 'no state',
  // packages/blocks/src/standard.ts, packages/print/src/blocks/index.ts: they fill the registry
  // they are given
  registerStandardBlocks: 'no state',
  registerPrintBlocks: 'no state',
  registerReportBlocks: 'no state',

  defineJob: EMPTY_JOBS,
  defineSchedule: EMPTY_JOBS,
  registerOutboxHandlers: EMPTY_JOBS,
  registerRecordJobs: EMPTY_JOBS,
  registerInboxJobs: EMPTY_JOBS,
  registerFileJobs: EMPTY_JOBS,
  registerRecordsImportJob: EMPTY_JOBS,
  registerRecordIndexFillJob: EMPTY_JOBS,
  registerFormulaReconcileJob: EMPTY_JOBS,
  registerFormulaRecalcJob: EMPTY_JOBS,
  registerFormulaRecomputeJob: EMPTY_JOBS,
  registerTenantRestoreJob: EMPTY_JOBS,
  configureJobs: EMPTY_JOBS_AND_OPTIONS,
  registerServerJobs: EMPTY_JOBS_AND_OPTIONS,
  registerStaffJobs: EMPTY_JOBS_AND_OPTIONS,

  setTestStepRunner: [calls('clearTestStepRunners')],
  registerModuleSettings: [calls('unregisterModuleSettings')],
  unregisterModuleSettings: 'resets',
  setClock: [callsNull('setClock')],
  setEgressForTests: [callsNull('setEgressForTests')],
  setHookRuntime: [callsNull('setHookRuntime')],
  setIsolationCheckForTests: [callsNull('setIsolationCheckForTests')],
  setLogFlagClock: [callsNull('setLogFlagClock')],
  setMailSocketForTests: [callsNull('setMailSocketForTests')],
  setMailTransportForTests: [callsNull('setMailTransportForTests')],
  setModelStepListenerForTests: [callsNull('setModelStepListenerForTests')],
  setModelTurnListenerForTests: [callsNull('setModelTurnListenerForTests')],
  setStepRuntime: [callsNull('setStepRuntime')],
  setStoreSeam: [callsNull('setStoreSeam')],
  setTotalsMemoryForTests: [callsNull('setTotalsMemoryForTests')],
  setTriggerRuntime: [callsNull('setTriggerRuntime')],
  setDbRole: [/\bsetDbRole\s*\(\s*'client'\s*\)/],
  setMockDomains: [/\bsetMockDomains\s*\(\s*\{\s*\}\s*\)/],
};
/** `registerSplitTests(…)`: a helper that writes the cases of a file run in two environments. */
const REGISTERS_TESTS = /^register\w*(?:Tests|Cases)$/;
const MODULE_STATE = 'changes module state';

/**
 * A helper (a test file another one imports, too) with cases or hooks at its top level. They are
 * registered when it loads, which a shared worker does once: the second file that imports it would
 * run without them, and nothing would fail.
 */
const HELPER_CASES = 'a helper registers cases or hooks when it loads';
const REGISTERS_AT_LOAD =
  /(?<![\w$.])(?:describe|it|test|bench|beforeAll|beforeEach|afterAll|afterEach|onTestFinished)\s*(?:\.\s*\w+\s*)*(?:\([^()]*\)\s*)?\(/g;

/**
 * The reasons a file undoes by fresh modules: what its cases change lives in modules (a mock and
 * the modules that took it, a registry, a seam), or modules may have kept what they read from it
 * (the environment). Such a file, at its own top level, both
 * - starts with `vi.hoisted(() => vi.resetModules())`, which runs before its imports: every
 *   module is evaluated anew for it, helpers included, whatever earlier files left; and
 * - calls `vi.resetModules()` in an `afterEach` / `afterAll` hook: no later file meets its modules.
 * It then pays the evaluation of the modules again (0.26 s for the whole server), and not a new
 * process that loads and compiles every package again (2.0 s; TVSP2S06). A file that writes
 * `process.env` takes a copy of it in the same `vi.hoisted` (`envBefore`) and also calls
 * `restoreProcessEnv(envBefore)` (`@erp/db/testing`) in the hook. What a file changes outside modules
 * and the environment (globals, listeners, the working directory) still keeps it isolated.
 */
export const FRESH_MODULE_REASONS = [
  'mocks modules',
  MODULE_STATE,
  HELPER_CASES,
  'stubs what a module keeps',
  'moves the clock',
  'writes process.env',
];
const FRESH_START =
  /\bvi\s*\.\s*hoisted\s*\(\s*\(\s*\)\s*=>\s*(?:\{\s*)?vi\s*\.\s*resetModules\s*\(\s*\)/g;
const ENV_COPY =
  /\bconst envBefore = vi\s*\.\s*hoisted\s*\(\s*\(\s*\)\s*=>\s*\{\s*vi\s*\.\s*resetModules\s*\(\s*\);\s*return \{ \.\.\.process\.env \};\s*\}\s*\)/g;
const FRESH_END = /\bvi\s*\.\s*resetModules\s*\(\s*\)/;
const ENV_BACK = /\brestoreProcessEnv\s*\(\s*envBefore\s*\)/;
/** Which of FRESH_MODULE_REASONS a file's text undoes by fresh modules. */
function freshReasons(scan: TopLevel | null): string[] {
  if (!scan) return [];
  const atTop = (re: RegExp) => [...scan.code.matchAll(re)].some((m) => scan.depth[m.index] === 0);
  const inHook = (re: RegExp) => scan.afterHooks.some((hook) => re.test(hook));
  if (!atTop(FRESH_START) || !inHook(FRESH_END)) return [];
  return FRESH_MODULE_REASONS.filter(
    (why) => why !== 'writes process.env' || (atTop(ENV_COPY) && inHook(ENV_BACK)),
  );
}
const seamName = (call: string) => call.replace(/\s*\($/, '');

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

/** 1 for each character code of `[\w$]`. */
const WORD = new Uint8Array(128);
for (let i = 0; i < 128; i++) WORD[i] = Number(/[\w$]/.test(String.fromCharCode(i)));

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
    const char = text.charCodeAt(i);
    if (WORD[char] === 1) {
      if (i === 0 || WORD[text.charCodeAt(i - 1)] !== 1) {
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
    if (char > 32 ? char < 128 || !/\s/.test(c) : !/\s/.test(c)) {
      prev = c;
      word = '';
    }
    i++;
  }
  if (stack.length > 0 || template) return null;
  return { depth, code: code.join(''), afterHooks };
}

/**
 * The causes of UNDOABLE_REASONS (`<reason>#<index>`) and MODULE_STATE_SEAMS (`<reason>#<name>`)
 * a file's text shows, and where.
 */
function causesOf(
  text: string,
): Pick<FileFacts, 'causes' | 'topCauses' | 'undoes' | 'fresh' | 'registers'> {
  const scan = scanTopLevel(text);
  const causes: string[] = [];
  const topCauses: string[] = [];
  const undoes: string[] = [];
  // a cause outside every bracket is top-level code, unless it is the text of a comment or a
  // string; one whose place cannot be read counts so
  const topLevel = (at: number) => !scan || (scan.depth[at] === 0 && scan.code[at] !== ' ');
  for (const [why, list] of Object.entries(UNDOABLE_REASONS)) {
    list.forEach(({ cause, undo }, index) => {
      const key = `${why}#${index}`;
      // the undo counts in the hooks of a file that does not show the cause (a helper may)
      if (scan?.afterHooks.some((hook) => undo.test(hook))) undoes.push(key);
      const at = [...text.matchAll(new RegExp(cause.source, 'g'))].map((m) => m.index ?? 0);
      if (at.length === 0) return;
      causes.push(key);
      if (at.some(topLevel)) topCauses.push(key);
    });
  }
  // Module state: one cause per seam; a seam that is not listed is a cause nothing undoes.
  for (const m of text.matchAll(
    new RegExp((ISOLATION_PATTERNS[MODULE_STATE] as RegExp).source, 'g'),
  )) {
    const name = seamName(m[0]);
    const seam = Object.hasOwn(MODULE_STATE_SEAMS, name) ? MODULE_STATE_SEAMS[name] : undefined;
    if (typeof seam === 'string' || REGISTERS_TESTS.test(name)) continue;
    const key = `${MODULE_STATE}#${name}`;
    if (!causes.includes(key)) causes.push(key);
    if (topLevel(m.index ?? 0) && !topCauses.includes(key)) topCauses.push(key);
  }
  for (const [name, seam] of Object.entries(MODULE_STATE_SEAMS)) {
    if (typeof seam === 'string') continue;
    const hooks = scan?.afterHooks ?? [];
    if (seam.every((undo) => hooks.some((hook) => undo.test(hook)))) {
      undoes.push(`${MODULE_STATE}#${name}`);
    }
  }
  const registers = scan
    ? [...scan.code.matchAll(REGISTERS_AT_LOAD)].some((m) => scan.depth[m.index] === 0)
    : text.search(REGISTERS_AT_LOAD) >= 0;
  return { causes, topCauses, undoes, fresh: freshReasons(scan), registers };
}

const IMPORT =
  /(?:import|export)\s[^'"]*?from\s*['"](\.[^'"]+)['"]|import\s*\(\s*['"](\.[^'"]+)['"]\s*\)|import\s+['"](\.[^'"]+)['"]/g;

function resolveLocal(from: string, spec: string): string | null {
  const base = resolve(dirname(from), spec);
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`];
  if (/\.js$/.test(base)) candidates.push(base.replace(/\.js$/, '.ts'));
  candidates.push(join(base, 'index.ts'), join(base, 'index.tsx'));
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

/**
 * What makes a browser file keep a page and modules of its own, besides the reasons of the node
 * side: it, or a helper it imports, uses the page (one document and one window per worker, which
 * no hook gives back whole).
 */
const PAGE_IMPORT =
  /\bfrom\s+['"](?:@testing-library\/|react-dom\/(?:client|test-utils)|happy-dom)/;
const PAGE_PATTERN = new RegExp(
  [
    '\\b(?:localStorage|sessionStorage|indexedDB|customElements|matchMedia|EventSource|BroadcastChannel)\\b',
    '\\b(?:HTML\\w*Element|(?:Mutation|Resize|Intersection)Observer|requestAnimationFrame)\\b',
    '\\bnavigator\\s*[.?[]|\\bwindow\\s*(?:\\[|as\\b)',
    '\\bdocument\\s*\\.\\s*(?:body|head|documentElement|activeElement|cookie|title|hidden|visibilityState|create\\w+|query\\w+|getElement\\w+|\\w+EventListener|dispatchEvent|write)\\b',
    '\\bwindow\\s*\\.\\s*(?:location|history|navigator|document|open|close|print|scroll\\w*|inner\\w+|\\w+EventListener|dispatchEvent|getComputedStyle)\\b',
  ].join('|'),
);
/** Looks at code only: a comment or a text that names the page does not use it. */
const usesPage = (text: string) =>
  PAGE_IMPORT.test(text) || PAGE_PATTERN.test(scanTopLevel(text)?.code ?? text);
/** A file that asks for the environment `node` has no page to share. */
const NO_PAGE = /@vitest-environment\s+node\b/;

/** Product code: not searched (its tests under it are, as test files). */
const PRODUCT_CODE = /^(packages\/[^/]+\/src|apps\/[^/]+\/(src|server))\//;

interface FileFacts {
  /** The reasons of ISOLATION_PATTERNS this file's own text shows. */
  shared: string[];
  /**
   * The causes of UNDOABLE_REASONS ( it shows (`<reason>#<index>`), anywhere in its text. */
  causes: string[];
  /** Those of them it shows at its top level (or anywhere, when its text cannot be read). */
  topCauses: string[];
  /** The causes its own top-level `afterEach` / `afterAll` hooks undo. */
  undoes: string[];
  /** Its text uses the page (PAGE_PATTERN). */
  page: boolean;
  /** It asks for the environment `node` itself (NO_PAGE). */
  noPage: boolean;
  /** It registers cases or hooks at its top level (HELPER_CASES, when another file imports it). */
  registers: boolean;
  /** The reasons it undoes by fresh modules (FRESH_MODULE_REASONS). */
  fresh: string[];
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
// The key is the text of this file. Not that of its functions as they run: vitest, tsx and a test
// that imports this file compile it each in their own way, and each would throw away what the other
// has stored (11 s on 3,250 files, at each change between them).
const FACTS_KEY = createHash('sha256')
  .update(readFileSync(join(root, 'vitest.config.ts')))
  .digest('hex');
type StoredFacts = {
  stamp: string;
  shared: string[];
  own: string[];
  imports: string[];
  causes: string[];
  topCauses: string[];
  undoes: string[];
  fresh: string[];
  registers: boolean;
  page: boolean;
  noPage: boolean;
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
    f = {
      shared: [],
      own: [],
      imports: [],
      causes: [],
      topCauses: [],
      undoes: [],
      fresh: [],
      registers: false,
      page: false,
      noPage: false,
    };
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
      fresh: saved.fresh,
      registers: saved.registers,
      page: saved.page,
      noPage: saved.noPage,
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
  const missing: number[] = [];
  for (const m of text.matchAll(IMPORT)) {
    const target = resolveLocal(abs, (m[1] ?? m[2] ?? m[3]) as string);
    if (!target) {
      missing.push(m.index);
      continue;
    }
    const to = relOf(target);
    if (to.startsWith('..') || to.includes('node_modules/') || PRODUCT_CODE.test(to)) continue;
    imports.push(target);
  }
  f = {
    shared: hits(ISOLATION_PATTERNS),
    own: hits(OWN_FILE_PATTERNS),
    imports,
    page: usesPage(text),
    noPage: NO_PAGE.test(text),
    ...causesOf(text),
  };
  facts.set(abs, f);
  // A relative import that leads nowhere yet is a helper somebody is about to write: the facts of
  // this file would not change with it, so they are found again until it is there. One that stands
  // in a string or a comment (the tests of the import checks) is no import.
  const code = missing.length > 0 ? scanTopLevel(text)?.code : undefined;
  if (missing.some((at) => code?.[at] !== ' ')) {
    if (saved) {
      delete stored[rel];
      storedChanged = true;
    }
    return f;
  }
  stored[rel] = {
    stamp,
    shared: f.shared,
    own: f.own,
    imports: imports.map(relOf),
    causes: f.causes,
    topCauses: f.topCauses,
    undoes: f.undoes,
    fresh: f.fresh,
    registers: f.registers,
    page: f.page,
    noPage: f.noPage,
  };
  storedChanged = true;
  return f;
}

/** Whether the next load takes what this file (relative to the root) shows from this one. */
export function factsKept(file: string): boolean {
  factsOf(join(root, file));
  return Object.hasOwn(stored, file);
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

/** Whether a node test file starts and ends with fresh modules (FRESH_MODULE_REASONS). */
export function startsFresh(file: string): boolean {
  return factsOf(join(root, file)).fresh.length > 0;
}

/**
 * The reasons (of UNDOABLE_REASONS, MODULE_STATE_SEAMS and FRESH_MODULE_REASONS) a node test file
 * (path relative to the root) shows and undoes itself; they are not among its `nodeIsolationReasons`.
 */
export function nodeUndoneReasons(file: string): string[] {
  return isolationOf(file).undone;
}

function isolationOf(file: string): {
  reasons: string[];
  undone: string[];
  browserReasons: string[];
} {
  const reasons = new Set<string>();
  if (ISOLATED_DIRS.some((dir) => file.startsWith(`${dir}/`))) {
    reasons.add('isolation or permission suite');
  }
  const state = MODULE_STATE_FILES[file];
  if (state) reasons.add(state);
  const keep = KEEP_ISOLATED_FILES[file];
  if (keep) reasons.add(keep);
  const start = join(root, file);
  if (!existsSync(start)) {
    const own = [...reasons].sort();
    return { reasons: own, undone: [], browserReasons: own };
  }
  const own = factsOf(start);
  for (const why of own.own) reasons.add(why);
  const causes = new Set<string>();
  const helperTop = new Set<string>();
  const seen = new Set<string>();
  const stack = [start];
  let page = false;
  while (stack.length > 0) {
    const abs = stack.pop() as string;
    if (seen.has(abs)) continue;
    seen.add(abs);
    const f = factsOf(abs);
    for (const why of f.shared) reasons.add(why);
    page ||= f.page && !own.noPage;
    if (abs !== start && f.registers) reasons.add(HELPER_CASES);
    for (const c of f.causes) causes.add(c);
    // With fresh modules a helper's top level runs for every file.
    if (abs !== start && own.fresh.length === 0) for (const c of f.topCauses) helperTop.add(c);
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
  // Everything the file loads is evaluated for it alone, so the place in a helper does not matter.
  for (const why of own.fresh) {
    if (reasons.delete(why)) undone.push(why);
  }
  if (reasons.has(MODULE_STATE)) {
    // No cause left means every call the pattern found resets state or changes none.
    const shown = [...causes].filter((c) => c.startsWith(`${MODULE_STATE}#`));
    if (shown.every((c) => !helperTop.has(c) && own.undoes.includes(c))) {
      reasons.delete(MODULE_STATE);
      undone.push(MODULE_STATE);
    }
  }
  return {
    reasons: [...reasons].sort(),
    undone: undone.sort(),
    browserReasons: [...reasons, ...(page ? ['uses the page'] : [])].sort(),
  };
}

/**
 * The node test files that exist now (paths relative to the root), with the exclusions applied:
 * `*.test.ts(x)` under the node packages and `tools/`, without node_modules, `.git`, the slow
 * tests, the standby tests and the pending contract tests (the include and exclude of the node
 * projects, matched by hand: this runs whenever the configuration loads).
 */
export function nodeTestFiles(): string[] {
  const dirs = packageNames().filter((name) => NODE_PACKAGE.test(name));
  return testFilesIn([...dirs.map((name) => `packages/${name}`), 'tools']);
}

/** The test files of the browser side: every other package and the apps, as `nodeTestFiles`. */
export function browserTestFiles(): string[] {
  const dirs = packageNames().filter((name) => !NODE_PACKAGE.test(name));
  return testFilesIn([...dirs.map((name) => `packages/${name}`), 'apps']);
}

const NODE_PACKAGE = new RegExp(`^(${nodePackages.map((n) => n.replace('*', '.*')).join('|')})$`);
const packageNames = () =>
  readdirSync(join(root, 'packages'), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name);

function testFilesIn(dirs: string[]): string[] {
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
  for (const dir of dirs) walk(dir);
  return out.sort();
}

/**
 * The reasons a browser test file (path relative to the root) keeps a fresh page and module
 * context; empty when it may share its worker's with other files.
 */
export function browserIsolationReasons(file: string): string[] {
  return isolationOf(file).browserReasons;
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
  // Eight pictures of up to 40 million pixels, each in a process of its own whose memory (at most
  // 512 MB) and time (under 10 s) are measured (TWS18S03): 2.7 to 6.0 s a test alone, the slowest
  // ("progressive JPEG, turned") 9.0 to 9.6 s beside the whole suite, 0 of 5 under 5 s
  // (`under-load.mjs --runs 5`). One picture at a time: about 40 s alone.
  'packages/server/test/images/memory.test.ts':
    'measures time and memory, over 5 s a test in a full run',
  // 500 hostile files, 70 of them in a process of its own each, four at a time, whose memory and
  // time (under 10 s) are measured (TWS18S03b): 27 to 31 s alone, 120 to 125 s beside the whole
  // suite, green but 0 of 5 under 5 s (`under-load.mjs --runs 5`).
  'packages/server/test/images/hostile.test.ts':
    'measures time and memory with four processes at once, over 5 s a test',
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
const isolatedGlobs = [...ISOLATED_SUITES, ...isolatedFiles.map(literalGlob)];
const freshFiles = nodeTestFiles().filter(
  (f) => !(f in ALONE_FILES) && nodeIsolationReasons(f).length === 0 && startsFresh(f),
);
const freshGlobs = freshFiles.map(literalGlob);
const isolatedBrowserGlobs = browserTestFiles()
  .filter((f) => browserIsolationReasons(f).length > 0)
  .map(literalGlob);
storeFacts();

/**
 * The kinds of shared files, in their order: those of `node`, of `node-fresh`, then those of
 * `browser` without and with a page. A worker serves one kind.
 */
const sharedKind = (f: TestSpecification) =>
  f.project.name === 'browser'
    ? factsOf(f.moduleId).noPage
      ? 2
      : 3
    : f.project.name === 'node-fresh'
      ? 1
      : 0;

/**
 * The order of the files: Vitest's (failed first, then the longest by the durations of earlier
 * runs; a file with no earlier duration first, larger files before smaller), but over all
 * projects at once instead of one project after another, so the slowest files of every project
 * start first and short files fill the end. The shared files go before the isolated ones, all
 * together and one kind of worker after another, `node` first (a shared worker is kept only while
 * the next file in the queue is a shared one of the same project and environment): they
 * then run while the run's own tenants are still few, which tests that walk every active tenant
 * of the shared database need (`upgrades.candidates` in upgrades.test.ts timed out late in the
 * run). A command line
 * that asks for a shuffled order (`--sequence.shuffle`, `--sequence.shuffle.files`) gets Vitest's
 * own random sequencer instead (`--sequence.seed`).
 */
export class SlowFirstSequencer implements TestSequencer {
  constructor(private readonly ctx: Vitest) {}

  /**
   * The files of one shard (`--shard <n>/<count>`), balanced by time: GitHub's gate waits for the
   * slowest shard, and Vitest's own split, by a hash of the path, gave shards of 624 to 1,125 s.
   * GitHub runs every shard on a machine of its own, and each works out the split by itself: it must
   * depend only on the list of files, their projects and the committed durations
   * (`tools/test/shard-split.mjs`, `shard-durations.json`). Never on anything that can differ
   * between machines, such as the durations of earlier runs (`sort` may use those: it orders one
   * machine's files): a file could then fall between the shards and run nowhere.
   */
  async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { shard } = this.ctx.config;
    if (!shard) return files;
    const specs = files.map((spec) => ({
      project: spec.project.name,
      path: relOf(spec.moduleId),
      spec,
    }));
    const mine = splitShards(specs, shard.count, readDurations())[shard.index - 1];
    return mine?.files.map(({ spec }) => spec) ?? [];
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
      if (!a.project.config.isolate) {
        const kind = sharedKind(a) - sharedKind(b);
        if (kind !== 0) return kind;
      }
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
 * The test workers for a machine of `cpus` CPUs; at least one. On GitHub half of them:
 * the other half stays with PostgreSQL (on the same machine in `pnpm verify` and in CI), which works
 * in several processes for one worker, and with Vitest's own process. With one worker per CPU, and
 * later with one CPU left free, cases on GitHub's 4-vCPU runner went over their 5 s limit that stay
 * under it in a run with less beside them. On a session's own machine all but one: one shard of
 * GitHub's is an eighth of the files, a session runs them all (docs/DECISIONS.md, "TVSP close",
 * "Half of the CPUs" and "All but one CPU on a session's machine").
 */
export function workersFor(
  cpus: number,
  // Not `CI`: the gates of autobuild/ab.mjs set that one on a session's machine too.
  github = process.env.GITHUB_ACTIONS === 'true',
): number {
  return Math.max(1, github ? Math.floor(cpus / 2) : Math.floor(cpus) - 1);
}

export default defineConfig({
  test: {
    sequence: process.argv.some((a) => a.startsWith('--sequence.shuffle'))
      ? {}
      : { sequencer: SlowFirstSequencer },
    // The CPUs left free are PostgreSQL's, which runs on the same machine (`workersFor`).
    maxWorkers: workersFor(availableParallelism()),
    projects: [
      {
        test: {
          name: 'node',
          environment: 'node',
          include: nodeInclude,
          exclude: [...exclude, ...isolatedGlobs, ...aloneGlobs, ...freshGlobs],
          env,
          globalSetup,
          isolate: false,
        },
      },
      {
        test: {
          name: 'node-fresh',
          environment: 'node',
          include: freshGlobs,
          exclude,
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
          exclude: [
            ...exclude,
            ...nodePackages.map((n) => `packages/${n}/**`),
            ...isolatedBrowserGlobs,
          ],
          env,
          isolate: false,
        },
      },
      {
        test: {
          name: 'browser-isolated',
          environment: 'happy-dom',
          include: isolatedBrowserGlobs,
          exclude,
          env,
        },
      },
    ],
  },
});
