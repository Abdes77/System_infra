// pnpm check:deploy-build [-- --kpi] (TDEPS02, KDEP1): proves that every hosted function would
// start on Vercel. For each app with a vercel.json it builds the function exactly as the
// buildCommand does (`buildFunctions` of tools/build/functions.mjs, TDEPS01), scans the esbuild
// metafile (no import left external outside the allowed list, no `.ts`/`.tsx`/`.mts`/`.cts`
// specifier, no `@erp/` import, no warning about code esbuild could not bundle), copies the
// function folder into a temporary folder outside the repository and serves it there with plain
// `node --no-experimental-strip-types` (no tsx, no loader) through `deploy-build-harness.mjs`,
// then calls it over real HTTP: `/api/health` 200 `{ ok: true }`, the cron route with the
// CRON_SECRET 200, the session route below 500; and for the admin once more with
// TENANT_SECRETS_KEYS set, `/api/health` 503. An app without crons (the portal, T20AS05) is
// asked for the cron route too and must not answer 200 (404). The portal's metafile inputs must
// hold no file of the sign-in library or of the member path (design part 20, 5.4), and neither may
// those of the websites (`site`, TWS1S08b), which has calls of its own (`checkSite`): a website put
// in the scratch database answers with its page, style, script and font, an unknown host is a 404
// also on the cron address, and a secret that does not belong there turns `/api/health` to 503. The
// staff workspace (apps/workspace, docs/design/part-19.md 2.35) is started with its two names:
// `/api/health` is 200 at its own host and 404 at any other, and its metafile inputs hold no file of
// the four staff packages. Fixtures pass a folder as the first argument.
// The functions reach a scratch database of their own (`erp_deploy_build_<pid>_<hex>`), created
// as the local superuser, migrated with the repository's migrator and dropped at the end of the
// run: the check never depends on the state of erp_test (docs/DECISIONS.md, TDEP closing).
// `--no-database` (the self-test) makes none: a fixture never reads a database, and creating and
// migrating one took nearly all the time of each. The repository itself refuses the flag.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { request } from 'node:http';
import { isBuiltin } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  appCrons,
  buildFunctions,
  FUNCTION_DIR,
  FUNCTION_EXTERNALS,
  hostedApps,
} from '../build/functions.mjs';
import { psql } from '../db/lib.mjs';
import { recordKdep1 } from '../kpi/kdep1.mjs';
import { finish, repoRoot } from './lib.mjs';

const NAME = 'deploy-build';
const args = process.argv.slice(2);
const root = resolve(args.find((a) => !a.startsWith('--')) ?? repoRoot);
const kpi = args.includes('--kpi');
const noDatabase = args.includes('--no-database');

/** Seconds a child may take to listen and answer every call before it is killed. */
const CHILD_TIMEOUT_MS = 30_000;
/** Modules a bundle may leave external besides Node's own and TDEPS01's FUNCTION_EXTERNALS. */
// pg-native: `pg` requires it inside `try` for `pg.native` only, which nothing uses; esbuild
// leaves it external (docs/DECISIONS.md, TDEPS02).
export const CHECK_EXTERNALS = Object.freeze(['pg-native']);
/** esbuild warnings that mean code was left out of the bundle; each fails the app. */
const BUNDLE_WARNING_IDS = new Set([
  'unsupported-dynamic-import',
  'unsupported-require-call',
  'require-resolve-not-external',
  'commonjs-variable-in-esm',
]);
const BUNDLE_WARNING_TEXT =
  /not be bundled|could not be resolved|cannot be resolved|__dirname|__filename|\brequire\b|dynamic import/i;
/** Warning texts allowed by a `- TDEPS02:` reason line in docs/DECISIONS.md. None so far. */
const ALLOWED_WARNINGS = Object.freeze([]);
/**
 * Files the functions of the portal (design part 20, 5.4) and of the websites must never bundle:
 * the sign-in library and the member API's sign-in, billing and procedure code. The metafile input paths are relative to the
 * repository root (`packages/...`) or to `node_modules`.
 */
export const PORTAL_FORBIDDEN_INPUT =
  /(^|\/)node_modules\/(\.pnpm\/[^/]*\/node_modules\/)?(better-auth(\/|$)|@better-auth\/)|(^|\/)packages\/server\/src\/(auth|billing|procedures)\//;
/**
 * Files the function of the staff workspace must never bundle (CLAUDE.md, the four staff packages):
 * it is the client API at an address of its own, and its blocks are browser code.
 */
export const WORKSPACE_FORBIDDEN_INPUT =
  /^(packages\/(blocks-staff|api-contract-admin|server-admin)|apps\/admin)\//;
/** What an app's bundle may not hold: the files, and what the finding calls them. */
const FORBIDDEN_INPUTS = Object.freeze({
  portal: [PORTAL_FORBIDDEN_INPUT, 'the sign-in library or the member path'],
  site: [PORTAL_FORBIDDEN_INPUT, 'the sign-in library or the member path'],
  workspace: [WORKSPACE_FORBIDDEN_INPUT, 'a staff package'],
});
const TS_SPECIFIER = /\.(ts|tsx|mts|cts)(\?.*)?$/;

// `<runtime>` is esbuild's own helper module, always inlined into the bundle.
const allowedExternal = (path) =>
  path === '<runtime>' ||
  isBuiltin(path) ||
  FUNCTION_EXTERNALS.includes(path) ||
  CHECK_EXTERNALS.includes(path);

/** The findings of one build's metafile and warnings. */
function scan(app, out) {
  const problems = [];
  const seen = new Set();
  const imports = [
    ...Object.entries(out.metafile.inputs).flatMap(([from, input]) =>
      input.imports.map((i) => ({ ...i, from })),
    ),
    ...Object.entries(out.metafile.outputs).flatMap(([from, output]) =>
      output.imports.map((i) => ({ ...i, from, external: true })),
    ),
  ];
  for (const i of imports) {
    const specs = [i.path, i.original].filter((s) => typeof s === 'string');
    const add = (message) => {
      if (!seen.has(message)) {
        seen.add(message);
        problems.push(`apps/${app}: ${message} (in ${i.from})`);
      }
    };
    if (specs.some((s) => s.startsWith('@erp/')) && i.external) {
      add(`@erp/ import left in the bundle: ${i.path}`);
    }
    if (i.external && specs.some((s) => TS_SPECIFIER.test(s))) {
      add(`.ts import left in the bundle: ${i.path}`);
    }
    if (i.external && !allowedExternal(i.path) && !i.path.startsWith('@erp/')) {
      add(`external outside the allowed list: ${i.path}`);
    }
  }
  const [forbidden, named] = FORBIDDEN_INPUTS[app] ?? [];
  if (forbidden) {
    // Reported once per file: the first is enough to name the import chain's entry.
    const file = Object.keys(out.metafile.inputs).find((f) => forbidden.test(f));
    if (file) problems.push(`apps/${app}: the bundle holds a file of ${named}: ${file}`);
  }
  for (const w of out.warnings) {
    const bundling = BUNDLE_WARNING_IDS.has(w.id) || BUNDLE_WARNING_TEXT.test(w.text);
    if (bundling && !ALLOWED_WARNINGS.some((a) => w.text.includes(a))) {
      const at = w.location ? ` (in ${w.location.file}:${w.location.line})` : '';
      problems.push(`apps/${app}: esbuild could not bundle: ${w.text}${at}`);
    }
  }
  return problems;
}

/** The esbuild errors of a failed build, the unresolved `@erp/` packages named as such. */
function buildErrors(app, error) {
  const list = Array.isArray(error?.errors) && error.errors.length ? error.errors : null;
  if (!list) return [`apps/${app}: the build failed: ${error?.message ?? String(error)}`];
  return list.map((e) => {
    const m = /Could not resolve "([^"]+)"/.exec(e.text);
    if (m?.[1].startsWith('@erp/')) return `apps/${app}: unresolved @erp/ module ${m[1]}`;
    const at = e.location ? ` (in ${e.location.file}:${e.location.line})` : '';
    return `apps/${app}: the build failed: ${e.text}${at}`;
  });
}

/** The variables of the repository's `.env.test` (KEY=VALUE lines, comments left out). */
function testEnv() {
  const file = join(repoRoot, '.env.test');
  const env = {};
  if (!existsSync(file)) return env;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    env[m[1]] = value;
  }
  return env;
}

/** The prefix of the scratch databases this check creates; no other tool uses it. */
const SCRATCH_PREFIX = 'erp_deploy_build_';
const isDbUrlName = (name) => /_DATABASE_URL(_[A-Z0-9_]+)?$/.test(name);

/** `url` with its database replaced by `database` (role, password, host and port kept). */
function withDatabase(url, database) {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

const pidAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
};

/** Drops scratch databases left by runs of this check whose process is gone (a killed run). */
function dropStaleScratch() {
  const names = psql(
    `select datname from pg_database where datname like '${SCRATCH_PREFIX}%'`,
  ).split('\n');
  for (const name of names) {
    const m = new RegExp(`^${SCRATCH_PREFIX}(\\d+)_[0-9a-f]+$`).exec(name);
    if (m && !pidAlive(Number(m[1]))) psql(`drop database if exists ${name} with (force)`);
  }
}

/**
 * Creates and migrates a fresh scratch database as `erp_migrator` (the owner, as `pnpm db:setup`
 * makes the local databases) and returns its name. Throws with the reason when it cannot.
 */
function createScratch(migratorUrl) {
  dropStaleScratch();
  const name = `${SCRATCH_PREFIX}${process.pid}_${randomBytes(4).toString('hex')}`;
  psql(`create database ${name} owner erp_migrator`);
  const url = withDatabase(migratorUrl, name);
  // The migrator reads its URLs from the environment; no other database URL may reach it.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !isDbUrlName(k)));
  const r = spawnSync(
    process.execPath,
    ['--import', 'tsx', join(repoRoot, 'packages', 'db', 'src', 'migrate.ts')],
    {
      cwd: repoRoot,
      env: { ...env, MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url },
      encoding: 'utf8',
    },
  );
  if (r.error || r.status !== 0) {
    dropScratch(name);
    const why = r.error
      ? r.error.message
      : `${r.stdout}${r.stderr}`.trim().split('\n').slice(-5).join(' | ');
    throw new Error(`the migrations failed on ${name}: ${why}`);
  }
  return name;
}

function dropScratch(name) {
  try {
    psql(`drop database if exists ${name} with (force)`);
  } catch (error) {
    console.error(`deploy-build: could not drop ${name}: ${error?.message ?? error}`);
  }
}

/** One HTTP call to the child: `{ status, body }`. */
function call(port, path, headers) {
  return new Promise((resolve, reject) => {
    const req = request(
      { host: '127.0.0.1', port, path, method: 'GET', headers, timeout: 15_000 },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
        res.on('error', reject);
      },
    );
    req.on('timeout', () => req.destroy(new Error(`no answer to GET ${path} within 15 s`)));
    req.on('error', reject);
    req.end();
  });
}

const firstErrorLine = (stderr) => {
  const lines = stderr.split('\n').map((l) => l.trim());
  // Node prints an uncaught exception as `<file>:<line>`, the source line, a `^` marker, then the
  // error itself: the line after the marker is the error (the source line may read `new Error`).
  const caret = lines.findIndex((l) => /^\^+$/.test(l));
  const afterCaret = caret >= 0 ? lines.slice(caret + 1).find((l) => l !== '') : undefined;
  return (
    afterCaret ??
    lines.find((l) => /\b(Error|error)\b|^[A-Z][A-Za-z]*Error/.test(l)) ??
    lines.find((l) => l !== '') ??
    'it exited without output'
  );
};

/**
 * Starts the copied function under plain node and runs `calls(port)` against it. Returns the
 * findings; the child is killed in every case.
 */
async function serve({ app, funcCopy, harness, cwd, env, calls }) {
  const child = spawn(process.execPath, ['--no-experimental-strip-types', harness, funcCopy], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  let timer;
  const exited = new Promise((resolve) =>
    child.on('exit', (code, signal) => resolve({ code, signal })),
  );
  const listening = new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      const m = /^listening (\d+)$/m.exec(stdout);
      if (m) resolve(Number(m[1]));
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    // `exited` only resolves; its end is told through `reject`.
    void exited.then(({ code, signal }) =>
      reject(
        new Error(
          `does not start under plain node: ${firstErrorLine(stderr)} (exit ${code ?? signal})`,
        ),
      ),
    );
  });
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`no answer within ${CHILD_TIMEOUT_MS / 1000} s, killed`)),
      CHILD_TIMEOUT_MS,
    );
  });
  try {
    const port = await Promise.race([listening, timeout]);
    return await Promise.race([calls(port, () => stderr), timeout]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const tail = stderr.trim() ? `\n    child stderr:\n${indent(stderr)}` : '';
    return [`apps/${app}: ${message}${message.startsWith('does not start') ? '' : tail}`];
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGTERM');
      const killer = setTimeout(() => child.kill('SIGKILL'), 3_000);
      await exited;
      clearTimeout(killer);
    }
  }
}

const indent = (text) =>
  text
    .trim()
    .split('\n')
    .slice(-30)
    .map((l) => `      ${l}`)
    .join('\n');

/** The findings of one call, with status, body and the child's stderr when it is not expected. */
function expectCall(app, label, result, ok, stderr) {
  if (ok(result)) return [];
  const hint = result.body.includes('database-unavailable')
    ? '\n    the database is not reachable: run `pg_ctlcluster 16 main start` (and `pnpm db:setup`)'
    : '';
  const err = stderr().trim() ? `\n    child stderr:\n${indent(stderr())}` : '';
  return [
    `apps/${app}: ${label} answered ${result.status}: ${result.body.slice(0, 500)}${hint}${err}`,
  ];
}

const isOkBody = (body) => {
  try {
    return JSON.parse(body)?.ok === true;
  } catch {
    return false;
  }
};

/** Puts one website online in the database of `env` with the helpers of the tests; its host. */
const SEED_SITE = `
  const { closeConnections } = await import('@erp/db/testing');
  const support = await import('./test/sites/serve-support.ts');
  process.env.SITES_DOMAIN = support.SITES;
  const { host } = await support.onlineSite(support.example('craftsman'));
  console.log('seeded ' + JSON.stringify({ host, domain: support.SITES }));
  await closeConnections();
`;
function seedSite(env) {
  const r = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '--eval', SEED_SITE],
    {
      cwd: join(repoRoot, 'packages', 'server'),
      env: { ...env, TSX_TSCONFIG_PATH: join(repoRoot, 'tools', 'dev', 'tsconfig.json') },
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  const seeded = /^seeded (.*)$/m.exec(r.stdout ?? '');
  if (r.status !== 0 || !seeded) {
    const why = r.error?.message ?? firstErrorLine(r.stderr ?? '');
    throw new Error(`the website for the check could not be made: ${why}`);
  }
  return JSON.parse(seeded[1]);
}

/** The websites (apps/site): the calls of a function every address of every host goes to. */
async function checkSite({ env: all, detail, ...run }) {
  const app = 'site';
  let seeded = null;
  try {
    if (!noDatabase) seeded = seedSite(all);
  } catch (error) {
    return [`apps/${app}: ${error instanceof Error ? error.message : String(error)}`];
  }
  // Every secret this project must not hold: its health answer says so and its log names each.
  const list = join(repoRoot, 'packages', 'server', 'src', 'sites', 'secrets.json');
  const foreign = Object.values(JSON.parse(readFileSync(list, 'utf8')).refused).flat();
  const env = { ...all };
  for (const name of Object.keys(env)) {
    if (foreign.includes(name) || isDbUrlName(name)) delete env[name];
  }
  Object.assign(env, {
    // The plain names, as on the hosted project (.env.example, "Database connections").
    PLATFORM_DATABASE_URL: all.CLIENT_PLATFORM_DATABASE_URL,
    TENANT_DATABASE_URL: all.CLIENT_TENANT_DATABASE_URL,
    SITES_DOMAIN: seeded?.domain ?? 'sites.example.test',
    SITES_SIGNING_KEY: randomBytes(32).toString('hex'),
  });
  const unknown = `nobody.${env.SITES_DOMAIN}`;
  const t0 = Date.now();
  const found = await serve({
    ...run,
    app,
    env,
    calls: async (port, stderr) => {
      const problems = [];
      const expectOf = async (path, host, what, ok) => {
        const answer = await call(port, path, { host });
        problems.push(...expectCall(app, `GET ${path} (${what})`, answer, ok, stderr));
        return answer;
      };
      const whole = (r) => {
        if (r.status !== 200 || !isOkBody(r.body)) return false;
        const { door, assets } = JSON.parse(r.body);
        return door === 'open' && assets.missing.length === 0;
      };
      await expectOf('/api/health', unknown, 'the door open, no file missing', whole);
      detail.msToAnswer = Date.now() - t0;
      const none = (r) => r.status === 404;
      await expectOf('/', unknown, 'an unknown host', none);
      await expectOf('/api/internal/cron', unknown, 'the app has no cron', none);
      if (seeded === null) return problems;
      const there = (r) => r.status === 200 && r.body.length > 0;
      const page = await expectOf('/', seeded.host, 'a website', there);
      /** The file the answer `from` at `path` names, asked for as a browser does. */
      const fileIn = async (from, path, ending) => {
        const named = new RegExp(`["'(]((?:/_s/|fonts/)[^"')]+\\${ending})["')]`).exec(from.body);
        if (named === null) {
          problems.push(`apps/${app}: ${path} of the website names no ${ending} file`);
          return null;
        }
        const at = new URL(named[1], `http://${seeded.host}${path}`).pathname;
        return { at, answer: await expectOf(at, seeded.host, 'a file of the website', there) };
      };
      await fileIn(page, '/', '.js');
      const style = await fileIn(page, '/', '.css');
      if (style !== null) await fileIn(style.answer, style.at, '.woff2');
      return problems;
    },
  });
  const refused = await serve({
    ...run,
    app,
    env: { ...env, STRIPE_SECRET_KEY: 'made-up' },
    calls: async (port, stderr) =>
      expectCall(
        app,
        'GET /api/health with STRIPE_SECRET_KEY set',
        await call(port, '/api/health', { host: unknown }),
        (r) =>
          r.status === 503 &&
          r.body.includes('"foreign_key"') &&
          stderr().includes('STRIPE_SECRET_KEY does not belong here') &&
          !/STRIPE_SECRET_KEY|made-up/.test(r.body),
        stderr,
      ),
  });
  return [...found, ...refused];
}

const errors = [];
if (noDatabase && realpathSync(root) === realpathSync(repoRoot)) {
  finish(NAME, ['--no-database is for the fixtures: the functions of the repository need one'], '');
}
const apps = hostedApps(root);
const details = {};
let passed = 0;
if (apps.length === 0) errors.push(`no apps/*/vercel.json under ${root}`);

const baseEnv = testEnv();
const domain = baseEnv.APP_DOMAIN ?? 'localhost';
const started = Date.now();
/**
 * The scratch database of this run, made before the first function is served; null until then.
 * With `--no-database` it has no name, so the URLs of the functions lead to no database.
 */
let scratch = noDatabase ? { name: null, error: null } : null;
let scratchMs = null;
/** The `.env.test` variables with every database URL pointed at the scratch database. */
function scratchEnv() {
  if (scratch === null) {
    const t = Date.now();
    scratch = { name: null, error: null };
    try {
      const migratorUrl = baseEnv.MIGRATOR_PLATFORM_DATABASE_URL;
      if (!migratorUrl) throw new Error('.env.test names no MIGRATOR_PLATFORM_DATABASE_URL');
      scratch.name = createScratch(migratorUrl);
    } catch (error) {
      scratch.error = error instanceof Error ? error.message : String(error);
      errors.push(
        `the scratch database could not be made: ${scratch.error}\n    ` +
          'run `pg_ctlcluster 16 main start`, then `pnpm db:setup`',
      );
    }
    scratchMs = Date.now() - t;
  }
  const env = { ...baseEnv };
  const database = scratch.name ?? `${SCRATCH_PREFIX}missing`;
  for (const key of Object.keys(env)) {
    if (isDbUrlName(key) && env[key]) env[key] = withDatabase(env[key], database);
  }
  return env;
}

try {
  for (const app of apps) {
    const appStart = Date.now();
    const before = errors.length;
    const detail = { bundleBytes: null, msToAnswer: null, result: 'failed' };
    details[app] = detail;
    const work = mkdtempSync(join(tmpdir(), `erp-deploy-build-${app}-`));
    try {
      let out;
      try {
        out = await buildFunctions({ app, root, functionsOnly: true, outDir: join(work, 'build') });
      } catch (error) {
        errors.push(...buildErrors(app, error));
        continue;
      }
      detail.bundleBytes = statSync(out.files.function).size;
      errors.push(...scan(app, out));

      // The copy that runs: only the function folder and the harness, outside the repository.
      const runDir = join(work, 'run');
      const funcCopy = join(runDir, FUNCTION_DIR);
      cpSync(join(out.outDir, FUNCTION_DIR), funcCopy, { recursive: true });
      const harness = join(runDir, 'harness.mjs');
      cpSync(join(repoRoot, 'tools', 'checks', 'deploy-build-harness.mjs'), harness);

      const cronSecret = randomBytes(24).toString('hex');
      const env = {
        ...scratchEnv(),
        PATH: process.env.PATH ?? '',
        HOME: process.env.HOME ?? '',
        APP_ENV: 'test',
        CRON_SECRET: cronSecret,
      };
      delete env.DISPATCH_TENANT_DATABASE_URL;
      if (app === 'site') {
        errors.push(...(await checkSite({ funcCopy, harness, cwd: runDir, env, detail })));
        continue;
      }
      if (app === 'admin') delete env.TENANT_SECRETS_KEYS;
      const host = `${{ admin: 'admin', workspace: 'work' }[app] ?? 'app'}.${domain}`;
      if (app === 'workspace') {
        env.WORKSPACE_HOST = host;
        env.WORKSPACE_TENANT_HOST = `acme.${env.TENANT_DOMAIN || domain}`;
      }

      const t0 = Date.now();
      errors.push(
        ...(await serve({
          app,
          funcCopy,
          harness,
          cwd: runDir,
          env,
          calls: async (port, stderr) => {
            const found = [];
            const health = await call(port, '/api/health', { host });
            detail.msToAnswer = Date.now() - t0;
            found.push(
              ...expectCall(
                app,
                'GET /api/health',
                health,
                (r) => r.status === 200 && isOkBody(r.body),
                stderr,
              ),
            );
            if (app === 'workspace') {
              // The workspace it stands for has its own address, and this function never answers there.
              for (const other of [env.WORKSPACE_TENANT_HOST, `app.${domain}`]) {
                found.push(
                  ...expectCall(
                    app,
                    `GET /api/health at another host (${other})`,
                    await call(port, '/api/health', { host: other }),
                    (r) => r.status === 404,
                    stderr,
                  ),
                );
              }
            }
            const cron = await call(port, '/api/internal/cron', {
              host,
              authorization: `Bearer ${cronSecret}`,
            });
            // An app without crons has no cron route: it answers 404, never 200.
            const hasCron = appCrons(root, app).length > 0;
            found.push(
              ...expectCall(
                app,
                hasCron ? 'GET /api/internal/cron' : 'GET /api/internal/cron (the app has no cron)',
                cron,
                (r) => (hasCron ? r.status === 200 : r.status === 404),
                stderr,
              ),
            );
            const session = await call(port, '/api/auth/get-session', { host });
            found.push(
              ...expectCall(
                app,
                'GET /api/auth/get-session',
                session,
                (r) => r.status < 500,
                stderr,
              ),
            );
            return found;
          },
        })),
      );

      if (app === 'admin' && baseEnv.TENANT_SECRETS_KEYS) {
        errors.push(
          ...(await serve({
            app,
            funcCopy,
            harness,
            cwd: runDir,
            env: { ...env, TENANT_SECRETS_KEYS: baseEnv.TENANT_SECRETS_KEYS },
            calls: async (port, stderr) =>
              expectCall(
                app,
                'GET /api/health with TENANT_SECRETS_KEYS set',
                await call(port, '/api/health', { host }),
                (r) => r.status === 503,
                stderr,
              ),
          })),
        );
      } else if (app === 'admin') {
        errors.push('apps/admin: .env.test names no TENANT_SECRETS_KEYS to prove the 503 with');
      }
    } finally {
      rmSync(work, { recursive: true, force: true });
      if (errors.length === before) {
        detail.result = 'passed';
        passed++;
      }
      detail.seconds = Number(((Date.now() - appStart) / 1000).toFixed(1));
    }
  }
} finally {
  if (scratch?.name) dropScratch(scratch.name);
}

if (kpi) {
  const entry = recordKdep1({ passed, apps, details });
  console.log(`deploy-build: KDEP1 ${entry.pass ? 'pass' : 'missed'} (${passed}/${apps.length})`);
}

const secs = ((Date.now() - started) / 1000).toFixed(1);
finish(
  NAME,
  errors,
  `${apps.length} function(s) built, scanned and served under plain node from a copy outside the ` +
    `repository (${apps.map((a) => `${a} ${(details[a].bundleBytes / 1024 / 1024).toFixed(1)} MB`).join(', ')}; ` +
    `scratch database made and migrated in ${((scratchMs ?? 0) / 1000).toFixed(1)} s; ${secs} s)`,
);
