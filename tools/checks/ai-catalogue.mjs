// The block catalogue the server hands to the model (design part 13, 2.31) is generated:
// `pnpm ai:catalogue` writes packages/server/src/ai/block-catalogue.json from the block registry.
// This check fails when the committed file differs from a fresh run, so a block type added or
// changed without regenerating fails `pnpm check`. The fresh run is the one function
// `catalogueText` of tools/ai/block-catalogue.ts. A root without `packages/blocks` (a selftest
// fixture) gives the fresh text in `current/block-catalogue.json`.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tsImport } from 'tsx/esm/api';
import { finish, repoRoot, rootFromArgs } from './lib.mjs';

const root = rootFromArgs();
const FILE = 'packages/server/src/ai/block-catalogue.json';
const COMMAND = 'pnpm ai:catalogue';
const errors = [];

let fresh = null;
if (existsSync(join(root, 'packages/blocks'))) {
  const generator = join(repoRoot, 'tools/ai/block-catalogue.ts');
  const mod = await tsImport(pathToFileURL(generator).href, import.meta.url);
  fresh = mod.catalogueText();
} else if (existsSync(join(root, 'current/block-catalogue.json'))) {
  fresh = readFileSync(join(root, 'current/block-catalogue.json'), 'utf8');
} else {
  errors.push('current/block-catalogue.json is missing (a root without packages/blocks needs it)');
}

const parse = (text) => {
  try {
    const list = JSON.parse(text);
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
};

if (fresh !== null) {
  if (!existsSync(join(root, FILE))) {
    errors.push(`${FILE} is missing; run \`${COMMAND}\` and commit the file`);
  } else {
    const committed = readFileSync(join(root, FILE), 'utf8');
    if (committed !== fresh) {
      const a = parse(committed);
      const b = parse(fresh);
      let where = 'the file text differs';
      if (a === null) where = 'the file is not a JSON array';
      else if (b !== null) {
        const byType = new Map(a.map((e) => [e?.type, e]));
        const freshTypes = new Set(b.map((e) => e.type));
        const changed = b.find(
          (e) => !byType.has(e.type) || JSON.stringify(byType.get(e.type)) !== JSON.stringify(e),
        );
        const gone = a.find((e) => !freshTypes.has(e?.type));
        if (changed) {
          where = byType.has(changed.type)
            ? `block type "${changed.type}" differs from a fresh run`
            : `block type "${changed.type}" is not in the file`;
        } else if (gone)
          where = `block type "${gone.type}" is in the file but no longer registered`;
        else where = 'the order or the formatting of the file differs';
      }
      errors.push(`${FILE} is out of date: ${where}; run \`${COMMAND}\` and commit the file`);
    }
  }
}

finish('ai-catalogue', errors, `${FILE} matches the block registry`);
