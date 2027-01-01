// The deploy build (tools/build/functions.mjs, QDEP.1). On a temporary app with a fake Vite `dist`
// it writes the Build Output API v3 folder: static files, config.json, the bundled function and
// its `.vc-config.json`; the bundle starts with plain node and answers as a `(req, res)` listener.
// For each real hosting project (every apps/<name>/vercel.json) the effective result of a deploy
// (vercel.json merged with config.json the way `vercel build` merges them, with Vercel's own
// @vercel/routing-utils) carries every header entry and the region exactly once, and the cron once
// in the default build and not at all with CRON_MODE=external. The real client is not bundled here.
// The websites (apps/site) have a case of their own: everything goes to the function, which sends
// its headers itself, and a function that serves websites has their script and fonts beside it.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { getTransformedRoutes, mergeRoutes } from '@vercel/routing-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SITE_ASSET_FILES } from '../../../packages/server/src/sites/assets.ts';
import {
  appCrons,
  buildFunctions,
  CRONS_FILE,
  FUNCTION_DIR,
  FUNCTION_EXTERNALS,
  FUNCTION_FILES,
  HOSTED_ENTRY,
  hostedApps,
  isApiOnly,
  outputConfig,
  repoRoot,
  resolveCronMode,
  VC_CONFIG,
} from '../functions.mjs';
import { buildSiteScripts } from '../site-script.mjs';

type Route = {
  src?: string;
  dest?: string;
  handle?: string;
  headers?: Record<string, string>;
  continue?: boolean;
};
type Cron = { path: string; schedule: string };
type VercelJson = {
  regions?: string[];
  headers?: { source: string; headers: { key: string; value: string }[] }[];
  rewrites?: { source: string; destination: string }[];
  crons?: Cron[];
  functions?: unknown;
  buildCommand?: string;
};

const CRON = { path: '/api/internal/cron', schedule: '* * * * *' };
let root: string;

const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};

/**
 * A hosting project `apps/demo`: vercel.json, a hosted entry importing a second `.ts` file, a
 * `vite.config.ts` (an app with screens; `vite: false` makes it API-only).
 */
function demoApp({ cron = true, dist = true, vite = true } = {}) {
  put('apps/demo/vercel.json', JSON.stringify({ regions: ['fra1'] }));
  if (vite) put('apps/demo/vite.config.ts', 'export default {};\n');
  put(
    'apps/demo/server/answer.ts',
    "export const answer = (path: string): string => 'ok ' + path;\n",
  );
  put(
    `apps/demo/${HOSTED_ENTRY}`,
    [
      "import type { IncomingMessage, ServerResponse } from 'node:http';",
      "import { answer } from './answer.ts';",
      'export default (req: IncomingMessage, res: ServerResponse): void => {',
      "  res.end(answer(req.url ?? ''));",
      '};',
      '',
    ].join('\n'),
  );
  if (cron) put(`apps/demo/${CRONS_FILE}`, JSON.stringify([CRON]));
  if (dist) {
    put('apps/demo/dist/index.html', '<!doctype html><title>demo</title>');
    put('apps/demo/dist/assets/app-abc.js', 'console.log(1);');
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'functions-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('buildFunctions on a temporary app', () => {
  it('writes static/, config.json, the function and its .vc-config.json', async () => {
    demoApp();
    const out = await buildFunctions({ app: 'demo', root, cronMode: '' });
    const o = join(root, 'apps/demo/.vercel/output');
    expect(out.outDir).toBe(o);
    expect(out.files).toEqual({
      function: join(o, FUNCTION_DIR, 'index.mjs'),
      vcConfig: join(o, FUNCTION_DIR, '.vc-config.json'),
      static: join(o, 'static'),
      config: join(o, 'config.json'),
    });
    for (const rel of [
      'static/index.html',
      'static/assets/app-abc.js',
      'config.json',
      `${FUNCTION_DIR}/index.mjs`,
      `${FUNCTION_DIR}/.vc-config.json`,
    ]) {
      expect(existsSync(join(o, rel)), rel).toBe(true);
    }
    expect(JSON.parse(readFileSync(join(o, 'config.json'), 'utf8'))).toEqual({
      version: 3,
      routes: [{ handle: 'filesystem' }],
      crons: [CRON],
    });
    expect(JSON.parse(readFileSync(out.files.vcConfig, 'utf8'))).toEqual({
      runtime: 'nodejs22.x',
      handler: 'index.mjs',
      launcherType: 'Nodejs',
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      maxDuration: 30,
    });
    // The metafile names both sources; the warnings are returned for the deploy-build check.
    expect(Object.keys(out.metafile.inputs)).toEqual(
      expect.arrayContaining(['apps/demo/server/hosted.ts', 'apps/demo/server/answer.ts']),
    );
    expect(out.warnings).toEqual([]);
    expect(FUNCTION_EXTERNALS).toEqual([]);
  });

  it('the bundle starts with plain node, imports no .ts file and answers as a listener', async () => {
    demoApp();
    const out = await buildFunctions({ app: 'demo', root, functionsOnly: true, cronMode: '' });
    expect(readFileSync(out.files.function, 'utf8')).not.toMatch(/from ['"][^'"]+\.ts['"]/);
    const script = [
      "import { createServer } from 'node:http';",
      `const { default: listener } = await import(${JSON.stringify(out.files.function)});`,
      'const server = createServer(listener);',
      "await new Promise((r) => server.listen(0, '127.0.0.1', r));",
      "const res = await fetch('http://127.0.0.1:' + server.address().port + '/api/health');",
      'console.log(res.status, await res.text());',
      'server.close();',
    ].join('\n');
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH ?? '' },
      timeout: 30_000,
    });
    expect(run.stderr).toBe('');
    expect(run.stdout.trim()).toBe('200 ok /api/health');
  });

  it('with functionsOnly writes only the function and needs no dist', async () => {
    demoApp({ dist: false });
    const out = await buildFunctions({ app: 'demo', root, functionsOnly: true, cronMode: '' });
    expect(Object.keys(out.files).sort()).toEqual(['function', 'vcConfig']);
    expect(existsSync(join(out.outDir, 'config.json'))).toBe(false);
    expect(existsSync(join(out.outDir, 'static'))).toBe(false);
  });

  it('leaves the cron out with CRON_MODE=external, from the argument or the environment', async () => {
    demoApp();
    const out = await buildFunctions({ app: 'demo', root, cronMode: 'external' });
    expect(JSON.parse(readFileSync(out.files.config as string, 'utf8'))).toEqual({
      version: 3,
      routes: [{ handle: 'filesystem' }],
    });
    vi.stubEnv('CRON_MODE', 'external');
    const fromEnv = await buildFunctions({ app: 'demo', root });
    expect(fromEnv.cronMode).toBe('external');
    expect(JSON.parse(readFileSync(fromEnv.files.config as string, 'utf8')).crons).toBeUndefined();
    vi.stubEnv('CRON_MODE', '');
    const plain = await buildFunctions({ app: 'demo', root });
    expect(JSON.parse(readFileSync(plain.files.config as string, 'utf8')).crons).toEqual([CRON]);
  });

  it('an app without vite.config.ts is API-only: the function and config.json, no static/ and no dist needed', async () => {
    demoApp({ cron: false, dist: false, vite: false });
    const out = await buildFunctions({ app: 'demo', root, cronMode: '' });
    const o = join(root, 'apps/demo/.vercel/output');
    expect(isApiOnly(root, 'demo')).toBe(true);
    expect(Object.keys(out.files).sort()).toEqual(['config', 'function', 'vcConfig']);
    expect(existsSync(join(o, 'static'))).toBe(false);
    expect(existsSync(join(o, FUNCTION_DIR, 'index.mjs'))).toBe(true);
    expect(JSON.parse(readFileSync(join(o, 'config.json'), 'utf8'))).toEqual({
      version: 3,
      routes: [{ handle: 'filesystem' }],
    });
    // A static/ folder left by an earlier build with screens is removed.
    put('apps/demo/.vercel/output/static/old.html', 'old');
    await buildFunctions({ app: 'demo', root, cronMode: '' });
    expect(existsSync(join(o, 'static'))).toBe(false);
    put('apps/demo/vite.config.ts', 'export default {};\n');
    expect(isApiOnly(root, 'demo')).toBe(false);
    await expect(buildFunctions({ app: 'demo', root, cronMode: '' })).rejects.toThrow(
      'apps/demo/dist/index.html is missing',
    );
  });

  it('an app without a crons file has no cron', async () => {
    demoApp({ cron: false });
    const out = await buildFunctions({ app: 'demo', root, cronMode: '' });
    expect(JSON.parse(readFileSync(out.files.config as string, 'utf8')).crons).toBeUndefined();
  });

  it('refuses an unknown CRON_MODE, a missing dist, a missing entry and a folder without vercel.json', async () => {
    demoApp({ dist: false });
    expect(() => resolveCronMode('hourly')).toThrow('CRON_MODE must be empty or "external"');
    await expect(buildFunctions({ app: 'demo', root, cronMode: 'hourly' })).rejects.toThrow(
      'CRON_MODE must be empty or "external"',
    );
    await expect(buildFunctions({ app: 'demo', root, cronMode: '' })).rejects.toThrow(
      'apps/demo/dist/index.html is missing',
    );
    put('apps/bare/package.json', '{}');
    await expect(buildFunctions({ app: 'bare', root, cronMode: '' })).rejects.toThrow(
      'no hosting project apps/bare',
    );
    put('apps/noentry/vercel.json', '{}');
    await expect(
      buildFunctions({ app: 'noentry', root, functionsOnly: true, cronMode: '' }),
    ).rejects.toThrow(`apps/noentry/${HOSTED_ENTRY} is missing`);
    put(`apps/demo/${CRONS_FILE}`, JSON.stringify([{ path: 'no-slash', schedule: '* * * * *' }]));
    expect(() => appCrons(root, 'demo')).toThrow('must be a list of { path, schedule }');
  });
});

describe('the files of the websites', () => {
  const FILES = ['fonts/alexandria-arabic-wght.woff2', 'fonts/manrope-wght.woff2', 'site.js'];

  it('are beside the bundle of an app that serves them: the script built, the fonts copied', async () => {
    demoApp({ vite: false, cron: false });
    const assets = JSON.stringify(join(repoRoot, 'packages/server/src/sites/assets.ts'));
    put(
      `apps/demo/${HOSTED_ENTRY}`,
      [
        `import { siteAssets } from ${assets};`,
        'export default (_req: unknown, res: { end(text: string): void }): void => {',
        '  const { script, fonts, missing } = siteAssets();',
        '  res.end(JSON.stringify({ script: script?.hash, fonts: [...fonts.keys()], missing }));',
        '};',
        '',
      ].join('\n'),
    );
    const out = await buildFunctions({ app: 'demo', root, functionsOnly: true, cronMode: '' });
    const site = join(out.outDir, FUNCTION_DIR, 'site');
    expect(Object.keys(out.files).sort()).toEqual(['function', 'site', 'vcConfig']);
    expect([...(out.files.site ?? [])].sort()).toEqual(FILES.map((file) => join(site, file)));
    expect(existsSync(join(out.outDir, FUNCTION_DIR, 'wasm'))).toBe(false);
    const [script] = await buildSiteScripts({ root: repoRoot, write: false });
    expect(readFileSync(join(site, 'site.js'))).toEqual(script?.contents);
    for (const { file, source } of SITE_ASSET_FILES.filter((one) => one.file !== 'site.js')) {
      expect(readFileSync(join(site, file)), file).toEqual(readFileSync(join(repoRoot, source)));
    }
  });

  it('are the ones the server asks for, and an app without websites gets none', async () => {
    const listed = FUNCTION_FILES.flatMap((entry) => ('site' in entry ? (entry.site ?? []) : []));
    expect(listed.map(({ file }) => file).sort()).toEqual(FILES);
    expect(SITE_ASSET_FILES.map(({ file }) => file).sort()).toEqual(FILES);
    for (const { file, source } of listed.filter((one) => one.source !== undefined)) {
      expect(SITE_ASSET_FILES).toContainEqual({ file, source });
    }
    demoApp({ vite: false, cron: false });
    const out = await buildFunctions({ app: 'demo', root, functionsOnly: true, cronMode: '' });
    expect(out.files.site).toBeUndefined();
  });
});

/** What a deploy of `apps/<app>` applies: vercel.json and config.json, merged as `vercel build` does. */
function effective(app: string, cronMode: string) {
  const vercel = JSON.parse(
    readFileSync(join(repoRoot, 'apps', app, 'vercel.json'), 'utf8'),
  ) as VercelJson;
  const config = outputConfig({ app, cronMode }) as {
    routes: Route[];
    crons?: Cron[];
    regions?: string[];
  };
  const user = getTransformedRoutes(vercel);
  expect(user.error).toBeNull();
  const routes = mergeRoutes({
    userRoutes: user.routes,
    builds: [{ use: '@vercel/static-build', entrypoint: 'package.json', routes: config.routes }],
  }) as Route[];
  const vc = VC_CONFIG as { regions?: string[] };
  return {
    vercel,
    routes,
    // `mergeCrons` of `vercel build`: vercel.json crons, then those of the build output.
    crons: [...(vercel.crons ?? []), ...(config.crons ?? [])],
    regions: [...(vercel.regions ?? []), ...(config.regions ?? []), ...(vc.regions ?? [])],
  };
}

describe('the real hosting projects', () => {
  const apps = hostedApps(repoRoot);

  it('are found on disk and include the client, the admin and the portal', () => {
    expect(apps).toEqual(expect.arrayContaining(['client', 'admin', 'portal']));
  });

  describe('apps/site', () => {
    it('sends every address as it is to the function, after the filesystem', () => {
      const { vercel, routes } = effective('site', '');
      expect(vercel.rewrites).toEqual([{ source: '/(.*)', destination: '/api/index' }]);
      const [filesystem, all, ...rest] = routes;
      expect(filesystem).toEqual({ handle: 'filesystem' });
      expect(rest).toEqual([]);
      // Without a query: one that is added here would make every file of a page a 404.
      expect(all?.dest).toBe('/api/index');
      expect(`functions${all?.dest}.func`).toBe(FUNCTION_DIR);
      for (const path of ['/', '/sv/legal', '/robots.txt', '/_s/i/x/480.webp', '/api/health']) {
        expect(path, path).toMatch(new RegExp(all?.src ?? '-'));
      }
      expect(vercel.functions).toBeUndefined();
      expect(vercel.buildCommand).toBe('node ../../tools/build/functions.mjs site');
      expect(apps).toContain('site');
      expect(isApiOnly(repoRoot, 'site')).toBe(true);
      expect(existsSync(join(repoRoot, 'apps/site/api'))).toBe(false);
    });

    it('has the region fra1 once, no header rule, and no cron in either mode', () => {
      const { vercel, routes, regions } = effective('site', '');
      expect(regions).toEqual(['fra1']);
      expect(vercel.headers).toBeUndefined();
      expect(routes.filter(({ headers }) => headers !== undefined)).toEqual([]);
      for (const mode of ['', 'external']) expect(effective('site', mode).crons).toEqual([]);
    });
  });

  for (const app of hostedApps(repoRoot).filter((name) => name !== 'site')) {
    describe(`apps/${app}`, () => {
      it('applies every headers entry and the region fra1 exactly once', () => {
        const { vercel, routes, regions } = effective(app, '');
        expect(vercel.headers?.length).toBeGreaterThan(0);
        for (const entry of vercel.headers ?? []) {
          const [src] = (getTransformedRoutes({ headers: [entry] }).routes ?? []) as Route[];
          for (const { key, value } of entry.headers) {
            const hits = routes.filter((r) => r.src === src?.src && r.headers?.[key] === value);
            expect(hits, `${entry.source} ${key}`).toHaveLength(1);
          }
        }
        expect(regions.filter((r) => r === 'fra1')).toHaveLength(1);
        expect(regions).toEqual(['fra1']);
      });

      it('sends /api/* once to the function the build writes, after the filesystem', () => {
        const { vercel, routes } = effective(app, '');
        expect(routes.filter((r) => r.handle === 'filesystem')).toHaveLength(1);
        const api = routes.filter((r) => r.dest?.startsWith('/api/index'));
        expect(api).toHaveLength(1);
        expect(`functions${api[0]?.dest?.split('?')[0]}.func`).toBe(FUNCTION_DIR);
        expect(routes.findIndex((r) => r.handle === 'filesystem')).toBeLessThan(
          routes.indexOf(api[0] as Route),
        );
        expect(vercel.functions).toBeUndefined();
        // An app without vite.config.ts has no `pnpm build`; the portal has one since TUI23S01.
        expect(vercel.buildCommand).toBe(
          `${existsSync(join(repoRoot, 'apps', app, 'vite.config.ts')) ? 'pnpm build && ' : ''}node ../../tools/build/functions.mjs ${app}`,
        );
        expect(existsSync(join(repoRoot, 'apps', app, 'api'))).toBe(false);
      });

      const hasCron = appCrons(repoRoot, app).length > 0;
      it(`has ${hasCron ? 'the cron once in the default build and' : 'no cron,'} none with CRON_MODE=external`, () => {
        const plain = effective(app, '');
        const external = effective(app, 'external');
        expect(plain.vercel.crons).toBeUndefined();
        expect(external.crons).toEqual([]);
        if (hasCron) expect(plain.crons).toEqual([CRON]);
        else expect(plain.crons).toEqual([]);
      });
    });
  }

  // Q45.908: the token of a pay address is in its path. The rules of `headers` become routes that go
  // on (`continue`), in the order of the file, and of one header the last value stays.
  it('the client sends no address of a pay page on, and every other path keeps its referrer rule', () => {
    const { routes } = effective('client', '');
    const referrerOf = (path: string) => {
      const values: string[] = [];
      for (const route of routes) {
        if (route.handle !== undefined) break;
        if (route.src === undefined || !new RegExp(route.src).test(path)) continue;
        const value = route.headers?.['Referrer-Policy'];
        if (value !== undefined) values.push(value);
        if (route.continue !== true) break;
      }
      return values.at(-1);
    };
    expect(referrerOf(`/api/pay/${'aZ09_-'.repeat(8).slice(0, 43)}`)).toBe('no-referrer');
    for (const path of [
      ...['/', '/index.html', '/orders/7', '/sw.js', '/assets/app.js'],
      ...['/api/health', '/api/rpc/me/get', '/api/pay', '/api/payments/x', '/x/api/pay/y'],
    ]) {
      expect(referrerOf(path), path).toBe('strict-origin-when-cross-origin');
    }
  });

  it('the client and the admin both have the every-minute cron by default', () => {
    for (const app of ['client', 'admin']) {
      expect(effective(app, '').crons.filter((c) => c.path === CRON.path)).toEqual([CRON]);
    }
  });
});
