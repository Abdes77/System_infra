// The deploy build of one hosting project (QDEP.1): writes the Build Output API v3 folder
// `apps/<app>/.vercel/output` that Vercel deploys as it is. The `buildCommand` of each
// `apps/<app>/vercel.json` runs `pnpm build && node ../../tools/build/functions.mjs <app>` (an
// API-only app: `node ../../tools/build/functions.mjs <app>`).
//
// - `functions/api/index.func/index.mjs`: `apps/<app>/server/hosted.ts` bundled with esbuild into
//   one ES module with every `@erp/*` package and every dependency inlined, so the function never
//   imports a `.ts` file or a workspace package at run time. Its default export is a Node
//   `(req, res)` listener; `.vc-config.json` names the Node launcher that calls it.
// - `static/`: the app's Vite build (`apps/<app>/dist`). An app without `vite.config.ts` is
//   API-only (the portal, until its screens are built): no `static/` and no `dist` is needed.
// - `config.json`: `version: 3`, the filesystem handle and the app's crons
//   (`apps/<app>/server/crons.json`), none with the build variable `CRON_MODE=external`.
//
// The headers, rewrites, regions and `git.deploymentEnabled` stay in vercel.json alone: `vercel
// build` merges the vercel.json routes and crons with this output itself (docs/DECISIONS.md,
// TDEPS01), so writing them here too would apply them twice. Plain Node, no tsx.
//
// A function that uses `safePicture` (TWS18S03c) also gets `picture-worker.mjs`, the thread of
// packages/server/src/images/safe.ts bundled beside `index.mjs`, and the `.wasm` files it reads:
// the hosted function has no node_modules to find them in.
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

export const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The function's folder inside the output; `/api/index` (the vercel.json rewrite) reaches it. */
export const FUNCTION_DIR = 'functions/api/index.func';
/** The hosted entry of each app, relative to `apps/<app>`. */
export const HOSTED_ENTRY = 'server/hosted.ts';
/** The crons of each app, relative to `apps/<app>`; an app without the file has no cron. */
export const CRONS_FILE = 'server/crons.json';
/** The values of the build variable `CRON_MODE`: empty (the app's crons) or `external`. */
export const CRON_MODES = Object.freeze(['', 'external']);

/**
 * Modules left out of the bundle. Empty: everything the hosted entries import bundles, so the
 * function needs no `node_modules` at run time. An entry added here needs its reason line in
 * docs/DECISIONS.md, and the deploy-build check (TDEPS02) reads this list.
 */
export const FUNCTION_EXTERNALS = Object.freeze([]);

// The module whose presence in a bundle means the function works on pictures, and its thread.
const PICTURE_MODULE = join(repoRoot, 'packages/server/src/images/safe.ts');
const PICTURE_WORKER = join(dirname(PICTURE_MODULE), 'picture-worker.mjs');

/** The compiled codecs the picture thread reads, as files of the `@jsquash` packages. */
export const PICTURE_WASM = Object.freeze([
  'png/codec/pkg/squoosh_png_bg.wasm',
  'jpeg/codec/dec/mozjpeg_dec.wasm',
  'webp/codec/dec/webp_dec.wasm',
  'webp/codec/enc/webp_enc_simd.wasm',
  'resize/lib/resize/pkg/squoosh_resize_bg.wasm',
]);

/**
 * `.vc-config.json` of the function: the shape `NodejsLambda` of @vercel/build-utils@15.11.0
 * (dist/nodejs-lambda.js) writes for @vercel/node, a default-exported `(req, res)` listener
 * (@vercel/node@39.0.0, dist/dev-server.mjs, `typeof listener === "function"`). Hono reads the
 * request body itself, so the launcher's helpers stay off.
 */
export const VC_CONFIG = Object.freeze({
  runtime: 'nodejs22.x',
  handler: 'index.mjs',
  launcherType: 'Nodejs',
  shouldAddHelpers: false,
  supportsResponseStreaming: true,
  maxDuration: 30,
});

// An ES module bundle has no `require`, `__dirname` or `__filename`; bundled CommonJS code reads
// them, so the banner defines them from the bundle's own URL.
const BANNER = [
  "import { createRequire as __erpCreateRequire } from 'node:module';",
  "import { fileURLToPath as __erpFileURLToPath } from 'node:url';",
  "import { dirname as __erpDirname } from 'node:path';",
  'const require = __erpCreateRequire(import.meta.url);',
  'const __filename = __erpFileURLToPath(import.meta.url);',
  'const __dirname = __erpDirname(__filename);',
].join('\n');

/** Every app with a vercel.json: the hosting projects, discovered on disk. */
export function hostedApps(root = repoRoot) {
  const base = join(root, 'apps');
  if (!existsSync(base)) return [];
  return readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(base, e.name, 'vercel.json')))
    .map((e) => e.name)
    .sort();
}

/** An app without `vite.config.ts` has no screens: its output is the function and `config.json`. */
export function isApiOnly(root, app) {
  return !existsSync(join(root, 'apps', app, 'vite.config.ts'));
}

/** `CRON_MODE` checked: empty or `external`; anything else is refused. */
export function resolveCronMode(value = process.env.CRON_MODE) {
  const mode = String(value ?? '').trim();
  if (!CRON_MODES.includes(mode)) {
    throw new Error(`CRON_MODE must be empty or "external", not "${mode}"`);
  }
  return mode;
}

/** The crons the app declares in `apps/<app>/server/crons.json` (none when it has no file). */
export function appCrons(root, app) {
  const file = join(root, 'apps', app, CRONS_FILE);
  if (!existsSync(file)) return [];
  const crons = JSON.parse(readFileSync(file, 'utf8'));
  const valid =
    Array.isArray(crons) &&
    crons.every(
      (c) =>
        c &&
        typeof c.path === 'string' &&
        c.path.startsWith('/') &&
        typeof c.schedule === 'string' &&
        Object.keys(c).length === 2,
    );
  if (!valid) throw new Error(`apps/${app}/${CRONS_FILE} must be a list of { path, schedule }`);
  return crons;
}

/** The `config.json` of the app's output: the filesystem handle and the crons of the cron mode. */
export function outputConfig({ root = repoRoot, app, cronMode }) {
  const crons = resolveCronMode(cronMode) === 'external' ? [] : appCrons(root, app);
  return { version: 3, routes: [{ handle: 'filesystem' }], ...(crons.length ? { crons } : {}) };
}

const write = (file, text) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/**
 * Writes the picture thread and its `.wasm` files into the function folder, under the names the
 * thread looks for beside itself. The bundle leaves nothing external.
 */
async function writePictureThread(root, funcDir) {
  const worker = join(funcDir, 'picture-worker.mjs');
  const { warnings } = await build({
    absWorkingDir: root,
    entryPoints: [PICTURE_WORKER],
    outfile: worker,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    ignoreAnnotations: true,
    banner: { js: BANNER },
    logLevel: 'silent',
  });
  // The packages are dependencies of @erp/server: resolved from where the thread is written.
  const { resolve: find } = createRequire(PICTURE_WORKER);
  const wasm = PICTURE_WASM.map((path) => {
    const to = join(funcDir, basename(path));
    copyFileSync(find(`@jsquash/${path}`), to);
    return to;
  });
  return { worker, wasm, warnings };
}

/**
 * Builds the output of `apps/<app>`. With `functionsOnly` only the function is written (the
 * deploy-build check starts it); otherwise `static/` and `config.json` too, from the Vite `dist`
 * the app's `pnpm build` made (an API-only app: `config.json` alone). Returns the paths written, the esbuild metafile and its warnings.
 */
export async function buildFunctions({
  app,
  root = repoRoot,
  outDir = join(root, 'apps', app ?? '', '.vercel', 'output'),
  functionsOnly = false,
  cronMode = process.env.CRON_MODE,
}) {
  if (!app || !hostedApps(root).includes(app)) {
    throw new Error(`no hosting project apps/${app ?? ''} (an app folder with a vercel.json)`);
  }
  const appDir = join(root, 'apps', app);
  const entry = join(appDir, HOSTED_ENTRY);
  if (!existsSync(entry)) throw new Error(`apps/${app}/${HOSTED_ENTRY} is missing`);
  const mode = resolveCronMode(cronMode);
  const dist = join(appDir, 'dist');
  const apiOnly = isApiOnly(root, app);
  if (!functionsOnly && !apiOnly && !existsSync(join(dist, 'index.html'))) {
    throw new Error(`apps/${app}/dist/index.html is missing: run the app's \`pnpm build\` first`);
  }

  // Only the parts this build owns are replaced: `vercel build` may share the folder.
  const funcDir = join(outDir, FUNCTION_DIR);
  rmSync(funcDir, { recursive: true, force: true });
  if (!functionsOnly) {
    rmSync(join(outDir, 'static'), { recursive: true, force: true });
    rmSync(join(outDir, 'config.json'), { force: true });
  }

  const outfile = join(funcDir, 'index.mjs');
  const result = await build({
    absWorkingDir: root,
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'esm',
    metafile: true,
    // Inline every module, even those a package marks `sideEffects: false` without being so.
    ignoreAnnotations: true,
    external: [...FUNCTION_EXTERNALS],
    banner: { js: BANNER },
    logLevel: 'silent',
  });
  const vcConfig = join(funcDir, '.vc-config.json');
  write(vcConfig, `${JSON.stringify(VC_CONFIG, null, 2)}\n`);

  const files = { function: outfile, vcConfig };
  // Inputs are named relative to `absWorkingDir`.
  if (Object.keys(result.metafile.inputs).some((i) => resolve(root, i) === PICTURE_MODULE)) {
    const thread = await writePictureThread(root, funcDir);
    files.pictureWorker = thread.worker;
    files.pictureWasm = thread.wasm;
    result.warnings.push(...thread.warnings);
  }
  if (!functionsOnly) {
    if (!apiOnly) {
      const staticDir = join(outDir, 'static');
      cpSync(dist, staticDir, { recursive: true });
      files.static = staticDir;
    }
    const config = join(outDir, 'config.json');
    write(config, `${JSON.stringify(outputConfig({ root, app, cronMode: mode }), null, 2)}\n`);
    files.config = config;
  }
  return {
    app,
    outDir,
    cronMode: mode,
    files,
    metafile: result.metafile,
    warnings: result.warnings,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const app = args.find((a) => !a.startsWith('--'));
  try {
    const out = await buildFunctions({ app, functionsOnly: args.includes('--functions-only') });
    const size = (readFileSync(out.files.function).length / 1024 / 1024).toFixed(1);
    for (const w of out.warnings) console.warn(`functions: warning: ${w.text}`);
    console.log(
      `functions: apps/${app} -> ${relative(process.cwd(), out.outDir) || '.'} (function ${size} MB, ` +
        `${out.warnings.length} warning(s), cron mode ${out.cronMode || 'default'})`,
    );
  } catch (error) {
    console.error(`functions: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
