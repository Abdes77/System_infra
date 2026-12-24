// What an entry of the package reaches: its files through relative imports, and its packages.
import { readFileSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '../../src');

const IMPORT = /(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYNAMIC = /import\(\s*['"]([^'"]+)['"]\s*\)/g;
/** `import type … from`, which leaves nothing in the code that runs. */
const TYPE_ONLY = /(?:import|export)\s+type\s+[^'"]*?\s+from\s+['"][^'"]+['"]/g;

/**
 * Every file reached from `entry` (a path under `src`) through relative imports, and every package
 * specifier. With `types: false` only what is loaded when the entry runs.
 */
export function importGraph(
  entry: string,
  { types = true } = {},
): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const queue = [resolve(src, entry)];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    const code = readFileSync(file, 'utf8');
    const text = types ? code : code.replaceAll(TYPE_ONLY, '');
    for (const m of [...text.matchAll(IMPORT), ...text.matchAll(DYNAMIC)]) {
      const spec = m[1] as string;
      if (spec.startsWith('.')) queue.push(resolve(dirname(file), spec));
      else packages.add(spec);
    }
  }
  return {
    files: [...files].map((f) => relative(src, f).replaceAll('\\', '/')).sort(),
    packages: [...packages].sort(),
  };
}
