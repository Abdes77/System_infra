// Verifies the hosting configuration (R54): apps/client/vercel.json and apps/admin/vercel.json
// parse, name region fra1, rewrite every other path to index.html, keep index.html and the
// service worker out of the cache, cache hashed assets as immutable, and send /api/* to the one
// function; each has exactly one cron entry, every minute on /api/internal/cron (the admin API's
// drains queue `staff` while no staff worker is alive, docs/design/part-02.md section 2.7). Fixtures pass a folder as the first argument.
import { existsSync } from 'node:fs';
import { finish, read, repoRoot } from './lib.mjs';

const root = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? repoRoot;
const errors = [];

for (const app of ['client', 'admin']) {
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
  if (!existsSync(`${root}/apps/${app}/api/index.ts`))
    errors.push(`apps/${app}/api/index.ts is missing`);
  const headers = Array.isArray(config.headers) ? config.headers : [];
  const value = (re) =>
    headers
      .filter((h) => re.test(h.source))
      .flatMap((h) => h.headers ?? [])
      .find((h) => String(h.key).toLowerCase() === 'cache-control')?.value ?? '';
  if (value(/index\.html/) !== 'no-cache')
    errors.push(`${file}: index.html is not Cache-Control: no-cache`);
  if (value(/sw\.js/) !== 'no-cache')
    errors.push(`${file}: the service worker is not Cache-Control: no-cache`);
  if (!/immutable/.test(value(/^\/assets\//)))
    errors.push(`${file}: hashed assets are not immutable`);
  const crons = Array.isArray(config.crons) ? config.crons : [];
  const hasCron = crons.some((c) => c.path === '/api/internal/cron' && c.schedule === '* * * * *');
  if (!hasCron) errors.push(`${file} has no every-minute cron for /api/internal/cron`);
  if (crons.length > 1) errors.push(`${file} must have only the every-minute cron entry`);
}

finish('deploy-config', errors, 'both vercel.json files are complete');
