// Verifies the hosting configuration (R54, QDEP.1): apps/client/vercel.json and
// apps/admin/vercel.json (and apps/portal/vercel.json, below) parse, name region fra1, rewrite every other path to index.html, keep
// index.html and the service worker out of the cache, cache hashed assets as immutable, and send
// /api/* to the one function. That function is `server/hosted.ts`, bundled by the buildCommand
// (`tools/build/functions.mjs`, Build Output API v3); no `api/` folder and no `functions` key may
// remain, or Vercel would build the old function too. The crons live in `server/crons.json`, which
// the build writes into config.json (vercel.json crons would be merged by `vercel build` itself
// and escape `CRON_MODE=external`): the default build of each has exactly one cron, every minute
// on /api/internal/cron (the admin API's drains queue `staff` while no staff worker is alive,
// docs/design/part-02.md section 2.7). The portal (T20AS05, docs/design/part-20.md 2.2 and 4.7) is
// a hosting project with its own rules: its buildCommand is exactly `pnpm build` and the function
// build when `apps/portal/vite.config.ts` is there (TUI23S01), and the function build alone when it
// is not (an API-only portal), it has no cron at all (neither a `crons` key nor a
// `server/crons.json`), and every answer carries `X-Robots-Tag: noindex, nofollow` and
// `Referrer-Policy: no-referrer`. The staff workspace (apps/workspace, docs/design/part-19.md 2.35
// and 4.5) is held like the client, but has no cron and no service worker, and every answer carries
// the same `X-Robots-Tag`. The client alone may ask for the camera (Q48.1004) and the microphone,
// for its own pages only, and play a sound made in the page (Q46.78); the location is closed
// everywhere. The websites (`site`, TWS1S08b) are the other way round: every path goes to the
// function, which sends each header itself, so a second set here could only contradict it. That file
// holds exactly what `SITE` says and nothing else, no `index.html`, no header rule and no cron.
// Fixtures pass a folder as the first argument.
import { existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { CRONS_FILE, HOSTED_ENTRY, isApiOnly, outputConfig } from '../build/functions.mjs';
import { finish, read, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;
const errors = [];

const header = (config, source, name) =>
  (Array.isArray(config.headers) ? config.headers : [])
    .filter((h) => h.source === source)
    .flatMap((h) => h.headers ?? [])
    .find((h) => String(h.key).toLowerCase() === name.toLowerCase())?.value;

/** The parts of the policy header `name`; a problem when it is not sent by exactly one rule. */
function policy(file, config, name, separator) {
  const sent = (Array.isArray(config.headers) ? config.headers : []).flatMap((h) =>
    (h.headers ?? [])
      .filter((x) => String(x.key).toLowerCase() === name.toLowerCase())
      .map((x) => ({ ...h, value: String(x.value) })),
  );
  // A second rule for the same header would win on the paths it names; a rule with a condition
  // would leave the header out of some answers.
  if (sent.length !== 1 || sent[0].source !== '/(.*)' || sent[0].has || sent[0].missing)
    errors.push(`${file}: ${name} must be sent by one rule, the one for /(.*)`);
  return sent.flatMap((h) => h.value.split(separator)).map((part) => part.trim());
}

/** Who may use the camera, the microphone and the location, and what a page may play. */
function checkDevices(app, file, config) {
  const permissions = policy(file, config, 'Permissions-Policy', ',');
  const own = app === 'client' ? '(self)' : '()';
  const allowed = { camera: own, microphone: own, geolocation: '()' };
  for (const [device, who] of Object.entries(allowed)) {
    const found = permissions.filter((p) => p.split(/[\s=]/, 1)[0].toLowerCase() === device);
    if (found.join() !== `${device}=${who}`)
      errors.push(`${file}: /(.*) does not send ${device}=${who} in Permissions-Policy`);
  }
  const media = policy(file, config, 'Content-Security-Policy', ';')
    .filter((p) => /^media-src(\s|$)/i.test(p))
    .join();
  if (app === 'client' && media !== "media-src 'self' blob:")
    errors.push(`${file}: /(.*) does not send media-src 'self' blob: in Content-Security-Policy`);
  if (app !== 'client' && media !== '')
    errors.push(`${file}: /(.*) must have no media-src in Content-Security-Policy`);
}

for (const app of ['client', 'admin', 'portal', 'workspace']) {
  const portal = app === 'portal';
  // What the portal and the staff workspace have in common, by the name the messages use.
  const closed = { portal: 'the portal', workspace: 'the staff workspace' }[app];
  const file = `apps/${app}/vercel.json`;
  if (!existsSync(`${root}/${file}`)) {
    errors.push(`${file} is missing`);
    continue;
  }
  let config;
  try {
    config = JSON.parse(read(root, file));
  } catch (error) {
    errors.push(`${file} does not parse: ${error.message}`);
    continue;
  }
  if (!Array.isArray(config.regions) || !config.regions.includes('fra1')) {
    errors.push(`${file} does not name region fra1`);
  }
  if (config.git?.deploymentEnabled?.main !== false) {
    errors.push(`${file} must set git.deploymentEnabled.main to false (CI deploys main)`);
  }
  const rewrites = Array.isArray(config.rewrites) ? config.rewrites : [];
  if (!rewrites.some((r) => r.destination === '/index.html')) {
    errors.push(`${file} has no rewrite to /index.html`);
  }
  if (
    !rewrites.some((r) => String(r.source).startsWith('/api/') && /^\/api\//.test(r.destination))
  ) {
    errors.push(`${file} has no rewrite of /api/* to the function`);
  }
  if (!existsSync(`${root}/apps/${app}/${HOSTED_ENTRY}`))
    errors.push(`apps/${app}/${HOSTED_ENTRY} is missing`);
  if (existsSync(`${root}/apps/${app}/api`))
    errors.push(`apps/${app}/api/ must not exist: Vercel would build it as a second function`);
  if (config.functions !== undefined)
    errors.push(`${file} must have no functions key (the build writes the function's settings)`);
  const buildCommand = String(config.buildCommand ?? '');
  if (portal) {
    const functions = `node ../../tools/build/functions.mjs ${app}`;
    const apiOnly = isApiOnly(root, app);
    if (buildCommand !== (apiOnly ? functions : `pnpm build && ${functions}`))
      errors.push(
        apiOnly
          ? `${file}: buildCommand must be exactly ${functions} (no pnpm build)`
          : `${file}: buildCommand must be exactly pnpm build && ${functions}`,
      );
  } else if (!buildCommand.includes(`node ../../tools/build/functions.mjs ${app}`))
    errors.push(`${file}: buildCommand does not run node ../../tools/build/functions.mjs ${app}`);
  const headers = Array.isArray(config.headers) ? config.headers : [];
  const value = (re) =>
    headers
      .filter((h) => re.test(h.source))
      .flatMap((h) => h.headers ?? [])
      .find((h) => String(h.key).toLowerCase() === 'cache-control')?.value ?? '';
  if (value(/index\.html/) !== 'no-cache')
    errors.push(`${file}: index.html is not Cache-Control: no-cache`);
  if (!closed && value(/sw\.js/) !== 'no-cache')
    errors.push(`${file}: the service worker is not Cache-Control: no-cache`);
  if (closed) {
    if (header(config, '/(.*)', 'X-Robots-Tag') !== 'noindex, nofollow')
      errors.push(`${file}: /(.*) does not send X-Robots-Tag: noindex, nofollow`);
    if (headers.some((h) => /sw\.js/.test(h.source)))
      errors.push(`${file}: ${closed} has no service worker, so no sw.js header rule`);
  }
  if (portal && header(config, '/(.*)', 'Referrer-Policy') !== 'no-referrer')
    errors.push(`${file}: /(.*) does not send Referrer-Policy: no-referrer`);
  checkDevices(app, file, config);
  if (!/immutable/.test(value(/^\/assets\//)))
    errors.push(`${file}: hashed assets are not immutable`);
  if (config.crons !== undefined)
    errors.push(`${file} must have no crons: they belong in apps/${app}/${CRONS_FILE}`);
  if (closed) {
    if (existsSync(`${root}/apps/${app}/${CRONS_FILE}`))
      errors.push(`apps/${app}/${CRONS_FILE} must not exist: ${closed} has no cron`);
    continue;
  }
  let crons = [];
  try {
    crons = outputConfig({ root, app, cronMode: '' }).crons ?? [];
  } catch (error) {
    errors.push(`apps/${app}/${CRONS_FILE}: ${error.message}`);
  }
  const hasCron = crons.some((c) => c.path === '/api/internal/cron' && c.schedule === '* * * * *');
  if (!hasCron)
    errors.push(`apps/${app}: the default build has no every-minute cron for /api/internal/cron`);
  if (crons.length > 1)
    errors.push(`apps/${app}: the default build must have only the every-minute cron entry`);
}

/** All of `apps/site/vercel.json`. */
const SITE = {
  $schema: 'https://openapi.vercel.sh/vercel.json',
  framework: null,
  installCommand: 'cd ../.. && pnpm install --frozen-lockfile',
  buildCommand: 'node ../../tools/build/functions.mjs site',
  outputDirectory: 'dist',
  regions: ['fra1'],
  git: { deploymentEnabled: { main: false } },
  // The group has no name: a name would be added to the address as a query, and the address of a
  // file with a query is a 404 (packages/server/src/sites/routes.ts).
  rewrites: [{ source: '/(.*)', destination: '/api/index' }],
};

function checkSite() {
  const file = 'apps/site/vercel.json';
  if (!existsSync(`${root}/${file}`)) {
    errors.push(`${file} is missing`);
    return;
  }
  let config;
  try {
    config = JSON.parse(read(root, file));
  } catch (error) {
    errors.push(`${file} does not parse: ${error.message}`);
    return;
  }
  for (const [key, value] of Object.entries(SITE)) {
    if (!isDeepStrictEqual(config[key], value))
      errors.push(`${file}: ${key} must be exactly ${JSON.stringify(value)}`);
  }
  for (const key of Object.keys(config)) {
    if (!Object.hasOwn(SITE, key)) errors.push(`${file} must have no ${key}`);
  }
  if (!existsSync(`${root}/apps/site/${HOSTED_ENTRY}`))
    errors.push(`apps/site/${HOSTED_ENTRY} is missing`);
  if (existsSync(`${root}/apps/site/${CRONS_FILE}`))
    errors.push(`apps/site/${CRONS_FILE} must not exist: the websites have no cron`);
  if (existsSync(`${root}/apps/site/api`))
    errors.push('apps/site/api/ must not exist: Vercel would build it as a second function');
  for (const page of ['index.html', 'vite.config.ts', 'public']) {
    if (existsSync(`${root}/apps/site/${page}`))
      errors.push(`apps/site/${page} must not exist: a file would be served before the function`);
  }
}
checkSite();

finish('deploy-config', errors, 'the five vercel.json files and their builds are complete');
