// Tailwind CSS 4 for the builds of the apps: `@erp/ui/styles.css` imports `tailwindcss`, which has
// to be compiled against the class names the sources use. The official Vite plugin is not among the
// pinned packages, so this plugin calls the compiler of `tailwindcss` itself (an MIT package this
// package already depends on) and scans the sources of the app and of every package it draws with.
// Build code: an app's `tailwind.ts` imports it by its path; `@erp/ui` does not export it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { compile } from 'tailwindcss';

const uiDir = import.meta.dirname;
const packagesDir = join(uiDir, '..');
const appsDir = join(packagesDir, '..', 'apps');

/** The folder of the workspace package `@erp/<name>`: of `packages`, else the app of that name. */
function folderOf(name: string): string {
  const dir = join(packagesDir, name);
  return existsSync(dir) ? dir : join(appsDir, name);
}

/** The workspace packages the `package.json` in `dir` depends on at run time, as folders. */
function workspaceDependencies(dir: string): string[] {
  const { dependencies = {} } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
  };
  return Object.keys(dependencies)
    .filter((name) => name.startsWith('@erp/'))
    .map((name) => folderOf(name.slice('@erp/'.length)));
}

/**
 * The packages that run on the server. An app depends on them for its API, and draws nothing with
 * them or with what only they reach: `@erp/server` reaches `@erp/ui` through `@erp/site`, the pages
 * of the tenants' websites, which have a style sheet of their own.
 */
const SERVER_ONLY: ReadonlySet<string> = new Set(
  ['server', 'server-admin'].map((name) => join(packagesDir, name)),
);

/**
 * Every workspace package `dir` reaches through its dependencies, also through another package, but
 * never through one of the server.
 */
function reached(dir: string, found = new Set<string>()): Set<string> {
  for (const next of workspaceDependencies(dir)) {
    if (found.has(next) || SERVER_ONLY.has(next)) continue;
    found.add(next);
    reached(next, found);
  }
  return found;
}

/**
 * The source folders the stylesheet of an app is compiled against: the app, `@erp/ui`, and every
 * package the app reaches that itself reaches `@erp/ui`. The classes belong to the stylesheet of
 * `@erp/ui`, so a package that draws with them depends on it.
 */
export function styleSources(appDir: string): string[] {
  const drawing = [...reached(appDir)].filter((dir) => dir === uiDir || reached(dir).has(uiDir));
  return [...drawing.sort(), appDir]
    .map((dir) => join(dir, 'src'))
    .filter((dir) => existsSync(dir));
}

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
/**
 * The same, but brackets may hold brackets, three deep, and single quotes, as in
 * `[&_svg:not([class*='size-'])]:size-4`, which the pattern above cuts in two (TUI01S07). Both
 * patterns run: in code such as `['p-2','m-2']` only the first finds the classes.
 */
const NESTED_CANDIDATE =
  /(?:\[(?:[^\][\s"`]|\[(?:[^\][\s"`]|\[[^\][\s"`]*\])*\])*\]|[^\s"'`<>{}=;,[])+/g;

/**
 * Every token of the sources in `dirs`: the candidates the compiler keeps when they are classes.
 * `without` names one folder below them to leave out (an absolute path).
 */
export function candidates(dirs: readonly string[], without?: string): string[] {
  const found = new Set<string>();
  for (const file of dirs.flatMap(sourceFiles)) {
    if (without !== undefined && file.startsWith(join(without, sep))) continue;
    const code = readFileSync(file, 'utf8');
    for (const pattern of [CANDIDATE, NESTED_CANDIDATE]) {
      for (const token of code.match(pattern) ?? []) found.add(token);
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

/**
 * The stylesheet `code` of `file`, compiled against the class names in the sources in `dirs`, but for
 * the folder `without`.
 */
export async function compileFor(
  code: string,
  file: string,
  dirs: readonly string[],
  without?: string,
): Promise<string> {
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
  return compiler.build(candidates(dirs, without));
}

/** The Vite plugin that compiles the stylesheet of the app in `appDir`. */
export function tailwindFor(appDir: string) {
  return {
    name: 'erp-tailwind',
    enforce: 'pre' as const,
    async transform(code: string, id: string): Promise<{ code: string; map: null } | null> {
      const file = id.split('?')[0] ?? id;
      if (!file.endsWith('.css') || !code.includes('@import "tailwindcss"')) return null;
      return { code: await compileFor(code, file, styleSources(appDir)), map: null };
    },
  };
}
