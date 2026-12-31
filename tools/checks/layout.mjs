// Fails when one of the fixed folders is missing or an extra app or package exists.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const expected = {
  apps: ['client', 'admin', 'portal', 'worker', 'workspace'],
  packages: [
    'ads-signals',
    'finder',
    'automations',
    'experiment-rules',
    'experiments',
    'ui',
    'i18n',
    'intake-docs',
    'db',
    'jobs',
    'records',
    'permissions',
    'purchasing',
    'config',
    'workflow',
    'blocks',
    'blocks-staff',
    'runtime',
    'builder',
    'print',
    'api-contract',
    'api-contract-admin',
    'server',
    'server-admin',
    'settings-registry',
    'module-registry',
    'egress',
    'formula',
    'money',
    'stock',
    'units',
    'intake-files',
    'tax',
    'country-packs',
    'industry-packs',
    'einvoice',
    'script-sdk',
    'script-sandbox',
    'ai-evals',
    'regions',
    'scheduling',
    'knowledge',
    'ledger',
    'linkedin-restli',
    'ads-text',
    'intake',
    'ads',
    'ads-wire-linkedin',
    'ads-wire-meta',
    'ads-wire-tiktok',
    'inbox-widget-chat',
    'inbox-widget-client',
    'posts',
    'posts-wire-meta',
    'posts-wire-linkedin',
    'site',
    'ads-wire-microsoft',
    'ads-wire-google',
    'posts-wire-google',
    'market',
    'preparation',
  ],
};

const errors = [];
for (const [dir, names] of Object.entries(expected)) {
  const base = join(root, dir);
  const found = existsSync(base)
    ? readdirSync(base).filter((n) => statSync(join(base, n)).isDirectory() && n !== 'node_modules')
    : [];
  for (const n of names) if (!found.includes(n)) errors.push(`missing ${dir}/${n}`);
  for (const n of found) if (!names.includes(n)) errors.push(`unexpected ${dir}/${n}`);
  for (const n of names) {
    if (found.includes(n) && !existsSync(join(base, n, 'package.json'))) {
      errors.push(`missing ${dir}/${n}/package.json`);
    }
  }
}
if (errors.length) {
  console.error(`layout check failed:\n${errors.map((e) => `  ${e}`).join('\n')}`);
  process.exit(1);
}
console.log(`layout ok: ${expected.apps.length} apps, ${expected.packages.length} packages`);
