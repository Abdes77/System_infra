// pnpm ai:catalogue: writes packages/server/src/ai/block-catalogue.json, the block types the
// builder assistant may propose with their settings (design part 13, 2.31). The server may not
// import `@erp/blocks` (a layering rule, and React code), so it reads this generated file; the
// check `ai-catalogue` (tools/checks/ai-catalogue.mjs) fails when the file differs from a fresh
// run. `buildCatalogue` is the one generating function, used by the command and by the check.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRegistry, settingsJsonSchema } from '../../packages/blocks/src/registry.ts';
import { registerStandardBlocks } from '../../packages/blocks/src/standard.ts';
import { registerTemplateParts } from '../../packages/blocks/src/template-parts/index.ts';
import en from '../../packages/i18n/locales/en.json' with { type: 'json' };

export const CATALOGUE_FILE = 'packages/server/src/ai/block-catalogue.json';

export interface CatalogueEntry {
  type: string;
  feature: string;
  version: number;
  /** The English block name (`builder.pages.block.<type>`), else the type. */
  title: string;
  /** `settingsJsonSchema` of the block. */
  settings: Record<string, unknown>;
  /** The child lists of the block, present only when the definition declares slots. */
  slots?: 'children' | string[];
}

/** A dotted type names a flat text (`datasource.table`) or a nested one (`print.button`). */
function blockTitle(type: string): string {
  const names = (en as { builder?: { pages?: { block?: Record<string, unknown> } } }).builder?.pages
    ?.block;
  let name = names?.[type];
  if (name === undefined) {
    name = names;
    for (const part of type.split('.'))
      name = (name as Record<string, unknown> | undefined)?.[part];
  }
  return typeof name === 'string' && name !== '' ? name : type;
}

/** One entry per standard block type and inner print block, sorted by type. */
export function buildCatalogue(): CatalogueEntry[] {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  registerTemplateParts(registry);
  return registry.list().map((def) => {
    const entry: CatalogueEntry = {
      type: def.type,
      feature: def.feature,
      version: def.version,
      title: blockTitle(def.type),
      settings: settingsJsonSchema(def),
    };
    if (def.slots !== undefined) {
      entry.slots = typeof def.slots === 'string' ? def.slots : [...def.slots];
    }
    return entry;
  });
}

/** The exact text of the file: two-space JSON and a trailing newline. */
export function catalogueText(list: CatalogueEntry[] = buildCatalogue()): string {
  return `${JSON.stringify(list, null, 2)}\n`;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === process.argv[1]) {
  const target = fileURLToPath(new URL(`../../${CATALOGUE_FILE}`, import.meta.url));
  const list = buildCatalogue();
  writeFileSync(target, catalogueText(list));
  console.log(`ai:catalogue wrote ${CATALOGUE_FILE} (${list.length} block types)`);
}
