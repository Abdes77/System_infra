// Which classes of the packages an app draws with are missing from the stylesheet the app builds
// (TUI01S05b). What the app draws with is found here in its imports, not in its `package.json`,
// where the style build (`packages/ui/tailwind.ts`) finds it: the two have to agree. Used by
// `apps/client/test/style-sources.test.ts` and the same file of `apps/admin` and `apps/workspace`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compileFor } from '../../packages/ui/tailwind';

const packagesDir = join(import.meta.dirname, '..', '..', 'packages');
const appsDir = join(packagesDir, '..', 'apps');
/** The sources of `@erp/<name>`: of the package, else of the app of that name (`@erp/client`). */
const srcOf = (name: string): string =>
  join(existsSync(join(packagesDir, name)) ? packagesDir : appsDir, name, 'src');
export const stylesPath = join(packagesDir, 'ui', 'src', 'styles.css');
export const styles = readFileSync(stylesPath, 'utf8');

function codeFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return codeFiles(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

/** `import … from '@erp/x'`, `export … from '@erp/x'`, `import '@erp/x'`, `import('@erp/x')`. */
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"]@erp\/([a-z0-9-]+)/g;
/** Imports and exports of types alone: they are gone from the built code. */
const TYPES_ONLY = /\b(?:import|export)\s+type\s[^;'"]*['"][^'"]*['"]/g;

/** The packages the code in `src` imports, also through another package, by name. */
function imported(src: string, found = new Set<string>()): Set<string> {
  for (const file of codeFiles(src)) {
    const code = readFileSync(file, 'utf8').replace(TYPES_ONLY, '');
    for (const [, name] of code.matchAll(IMPORT)) {
      if (!name || found.has(name)) continue;
      found.add(name);
      imported(srcOf(name), found);
    }
  }
  return found;
}

/** The packages with a `className` in a component that the browser code in `src` reaches. */
export function drawingPackages(src: string): string[] {
  return [...imported(src)]
    .filter((name) =>
      codeFiles(srcOf(name)).some(
        (file) => file.endsWith('.tsx') && /\bclassName\b/.test(readFileSync(file, 'utf8')),
      ),
    )
    .sort();
}

/** The class names a compiled stylesheet has a rule for. */
function classesOf(css: string): Set<string> {
  const names = [...css.matchAll(/^\s*\.((?:\\.|[^\s{:,>])+)/gm)].map(([, name = '']) => name);
  return new Set(names.map((name) => name.replace(/\\(.)/g, '$1')));
}

/** The classes the sources of the package `name` use that the stylesheet `built` does not have. */
export async function missingClasses(name: string, built: string): Promise<string[]> {
  const own = classesOf(await compileFor(styles, stylesPath, [srcOf(name)]));
  if (own.size === 0) throw new Error(`no class of @erp/${name} was found`);
  const has = classesOf(built);
  return [...own].filter((cls) => !has.has(cls)).sort();
}
