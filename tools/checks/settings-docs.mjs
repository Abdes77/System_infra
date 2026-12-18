// docs/SETTINGS.md must equal the documentation generated from the declared module settings
// (autobuild/SPEC.md Q37.124). Fix: run `pnpm settings:docs`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderedSettingsDocs } from '../settings/docs.mjs';
import { finish, rootFromArgs } from './lib.mjs';

const root = rootFromArgs();
const errors = [];
const file = join(root, 'docs/SETTINGS.md');
if (!existsSync(file)) errors.push('docs/SETTINGS.md is missing');
else if (readFileSync(file, 'utf8') !== (await renderedSettingsDocs())) {
  errors.push('docs/SETTINGS.md is stale: run pnpm settings:docs');
}
finish('settings-docs', errors, 'docs/SETTINGS.md matches the declared settings');
