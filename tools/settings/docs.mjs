// pnpm settings:docs (design part 37, autobuild/SPEC.md Q37.124): writes docs/SETTINGS.md, the
// documentation of every declared module setting, from the declarations. tools/checks/
// settings-docs.mjs compares the file with `renderedSettingsDocs()`, so `pnpm check` fails when a
// declaration changed and the file did not. TypeScript is loaded through tsx, as the checks do.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const here = import.meta.url;

let english;
function catalog() {
  english ??= JSON.parse(readFileSync(join(repoRoot, 'packages/i18n/locales/en.json'), 'utf8'));
  return english;
}

/** English text of a catalog key `<namespace>:<dotted.path>`, or undefined when it is not there. */
export function enLabel(catalogKey) {
  const colon = catalogKey.indexOf(':');
  if (colon <= 0) return undefined;
  let node = catalog()[catalogKey.slice(0, colon)];
  for (const part of catalogKey.slice(colon + 1).split('.')) {
    if (node === null || typeof node !== 'object' || !Object.hasOwn(node, part)) return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

const load = (rel) => tsImport(pathToFileURL(join(repoRoot, rel)).href, here);

/** The documentation of a registry and of the modules that keep their settings themselves. */
export async function renderSettingsDocsWith(registry, bound = []) {
  const { renderSettingsDocs } = await load('packages/settings-registry/src/index.ts');
  return renderSettingsDocs(registry, enLabel, bound);
}

/** The documentation of the server's registry of module settings and of every bound module. */
export async function renderedSettingsDocs() {
  const { moduleSettingsRegistry } = await load('packages/server/src/settings-module/registry.ts');
  const { BOUND_SETTINGS } = await load('packages/module-registry/src/settings/index.ts');
  return renderSettingsDocsWith(moduleSettingsRegistry(), BOUND_SETTINGS);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === here) {
  writeFileSync(join(repoRoot, 'docs/SETTINGS.md'), await renderedSettingsDocs());
  console.log('settings:docs: wrote docs/SETTINGS.md');
}
