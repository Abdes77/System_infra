// Tailwind CSS 4 for the build: `@erp/ui/styles.css` imports `tailwindcss`, which has to be
// compiled against the class names the sources use. The official Vite plugin is not among the
// pinned packages, so this plugin calls the compiler of `tailwindcss` itself (an MIT package the
// UI package already depends on) and scans the sources of the UI package, the blocks, the runtime,
// the builder and this app.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { compile } from 'tailwindcss';
import type { Plugin } from 'vite';

const uiDir = join(import.meta.dirname, '..', '..', 'packages', 'ui');
const packagesDir = join(import.meta.dirname, '..', '..', 'packages');
const sourceDirs = [
  join(uiDir, 'src'),
  join(packagesDir, 'blocks', 'src'),
  join(packagesDir, 'runtime', 'src'),
  join(packagesDir, 'builder', 'src'),
  join(import.meta.dirname, 'src'),
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(tsx?|html)$/.test(entry.name) ? [path] : [];
  });
}

/**
 * A word-like token of a source file. Parentheses belong to a token, so `w-(--sidebar-width)` stays
 * one class. So does a part in square brackets with all it holds: `data-[state=checked]:bg-primary`
 * and `[&>svg]:size-4` are one class each (`=`, `<`, `>`, `;` and `,` end a token only outside
 * brackets; before 19 December 2026 they ended it inside too, and such classes were never built).
 */
const CANDIDATE = /(?:\[[^\]\s"'`]*\]|[^\s"'`<>{}=;,[])+/g;

interface TailwindOptions {
  /** The folders to scan (absolute paths); by default those of the build. */
  dirs?: readonly string[];
  /** One folder below them to leave out (an absolute path). */
  without?: string;
}

/** Every token of the sources: the candidates the compiler keeps when they are classes. */
function candidates({ dirs = sourceDirs, without }: TailwindOptions): string[] {
  const found = new Set<string>();
  for (const file of dirs.flatMap(sourceFiles)) {
    if (without !== undefined && file.startsWith(join(without, sep))) continue;
    for (const token of readFileSync(file, 'utf8').match(CANDIDATE) ?? []) {
      found.add(token);
    }
  }
  return [...found];
}

/** The stylesheet an `@import` of `styles.css` names: a relative file or the CSS of a package. */
function locate(id: string, base: string): string {
  if (id.startsWith('.') || id.startsWith('/')) return resolve(base, id);
  const root = join(uiDir, 'node_modules', id);
  const main = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { main?: string })
    .main;
  return id === 'tailwindcss' || !main?.endsWith('.css')
    ? join(root, 'index.css')
    : join(root, main);
}

export function tailwind(options: TailwindOptions = {}): Plugin {
  return {
    name: 'erp-tailwind',
    enforce: 'pre',
    async transform(code, id) {
      const file = id.split('?')[0] ?? id;
      if (!file.endsWith('.css') || !code.includes('@import "tailwindcss"')) return null;
      const compiler = await compile(code, {
        base: dirname(file),
        async loadStylesheet(name, base) {
          const path = locate(name, base);
          return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
        },
        async loadModule() {
          throw new Error('JavaScript configuration files are not supported');
        },
      });
      return { code: compiler.build(candidates(options)), map: null };
    },
  };
}
