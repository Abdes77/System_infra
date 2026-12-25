// The compile test (TDSNS02, QDSN.5): the UI stylesheet compiled the way `apps/client/tailwind.ts`
// compiles it. Every token of the design pack `default` reaches the output as `var(--<name>)`, so a
// pack can change it on the root element at run time; and each shadow utility, with its
// `--design-shadow-*` variable read as the pack's value, is exactly what a plain Tailwind build gives.
// `compileStyles` and `utilityRule` are exported for later steps (TDSNS05).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';
import { tailwind } from '../tailwind';

const repoRoot = join(import.meta.dirname, '..', '..', '..');
const uiDir = join(repoRoot, 'packages', 'ui');
export const stylesPath = join(uiDir, 'src', 'styles.css');

interface Pack {
  colors: { light: Record<string, string>; dark: Record<string, string> };
  shadows: Record<'xs' | 'sm' | 'md' | 'lg', string>;
}
export const defaultPack = JSON.parse(
  readFileSync(
    join(repoRoot, 'packages', 'config', 'src', 'design', 'packs', 'default.json'),
    'utf8',
  ),
) as Pack;

/** The stylesheet an `@import` names: a relative file or the CSS of a package (as tailwind.ts). */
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
 * Compiles a stylesheet with the compiler of `tailwindcss` for the given candidates, the way the
 * build plugin of `apps/client/tailwind.ts` does. `css` defaults to `packages/ui/src/styles.css`;
 * imports resolve from the directory of that stylesheet.
 */
export async function compileStyles(
  candidates: readonly string[],
  css: string = readFileSync(stylesPath, 'utf8'),
): Promise<string> {
  const compiler = await compile(css, {
    base: dirname(stylesPath),
    async loadStylesheet(name, base) {
      const path = locate(name, base);
      return { path, base: dirname(path), content: readFileSync(path, 'utf8') };
    },
    async loadModule() {
      throw new Error('JavaScript configuration files are not supported');
    },
  });
  return compiler.build([...candidates]);
}

/** The text from `open` (an index of `{`) to its matching `}`, both included. */
function balanced(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(open, i + 1);
  }
  throw new Error('unbalanced braces');
}

/** The `@layer utilities { … }` block of a compiled stylesheet. */
export function utilitiesLayer(css: string): string {
  const start = css.indexOf('@layer utilities {');
  if (start < 0) return '';
  return balanced(css, css.indexOf('{', start));
}

/** The rule of utility class `name` in the utilities layer (selector and body), or undefined. */
export function utilityRule(css: string, name: string): string | undefined {
  const layer = utilitiesLayer(css);
  const selector = `.${name.replace(/[^\w-]/g, '\\$&')} {`;
  const at = layer.indexOf(`\n  ${selector}`);
  if (at < 0) return undefined;
  const open = layer.indexOf('{', at + 3);
  return `${selector.slice(0, -2)} ${balanced(layer, open)}`;
}

/** Replaces each `var(<name>, X)` by `X` (X may hold nested parentheses). */
function readFallback(css: string, name: string): string {
  const head = `var(${name}, `;
  let out = css;
  for (let at = out.indexOf(head); at >= 0; at = out.indexOf(head)) {
    let depth = 1;
    let end = at + head.length;
    for (; end < out.length && depth > 0; end++) {
      if (out[end] === '(') depth++;
      else if (out[end] === ')') depth--;
    }
    out = out.slice(0, at) + out.slice(at + head.length, end - 1) + out.slice(end);
  }
  return out;
}

const shadowUtilities = {
  'shadow-xs': 'xs',
  'shadow-sm': 'sm',
  shadow: 'sm',
  'shadow-md': 'md',
  'shadow-lg': 'lg',
} as const;
const colourTokens = Object.keys(defaultPack.colors.light);
const fixedCandidates = [
  'bg-primary',
  'text-foreground',
  'text-destructive-foreground',
  'bg-overlay',
  'bg-sidebar',
  'p-4',
  'rounded-md',
  'font-mono',
  ...Object.keys(shadowUtilities),
  ...colourTokens.map((token) => `bg-${token}`),
];

/** Every word-like token of the sources the apps compile (the candidates of tailwind.ts). */
function sourceCandidates(): string[] {
  const appsDir = join(repoRoot, 'apps');
  const dirs = [
    join(uiDir, 'src'),
    join(repoRoot, 'packages', 'blocks', 'src'),
    join(repoRoot, 'packages', 'blocks-staff', 'src'),
    join(repoRoot, 'packages', 'runtime', 'src'),
    join(repoRoot, 'packages', 'builder', 'src'),
    // An app without `src` (the API-only portal, T20A) compiles no screen source.
    ...readdirSync(appsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => join(appsDir, entry.name, 'src'))
      .filter((dir) => existsSync(dir)),
  ];
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return files(path);
      return /\.(tsx?|html)$/.test(entry.name) ? [path] : [];
    });
  const found = new Set<string>();
  for (const file of dirs.flatMap(files)) {
    for (const token of readFileSync(file, 'utf8').match(/[^\s"'`<>{}=;,]+/g) ?? []) {
      found.add(token);
    }
  }
  return [...found];
}

describe('the default pack in the compiled stylesheet', async () => {
  const output = await compileStyles(fixedCandidates);
  const plain = await compileStyles(Object.keys(shadowUtilities), '@import "tailwindcss";');

  it('reaches every colour token through var()', () => {
    for (const token of colourTokens) {
      expect(utilityRule(output, `bg-${token}`), `bg-${token}`).toContain(
        `background-color: var(--${token});`,
      );
    }
    expect(utilityRule(output, 'text-foreground')).toContain('color: var(--foreground);');
    expect(utilityRule(output, 'text-destructive-foreground')).toContain(
      'color: var(--destructive-foreground);',
    );
    expect(utilityRule(output, 'bg-overlay')).toContain('background-color: var(--overlay);');
  });

  it('reads spacing, radius and the fonts from their variables', () => {
    expect(utilityRule(output, 'p-4')).toContain('padding: calc(var(--spacing) * 4);');
    expect(utilityRule(output, 'rounded-md')).toContain(
      'border-radius: calc(var(--radius) - 2px);',
    );
    expect(utilityRule(output, 'font-mono')).toContain('font-family: var(--font-mono);');
    expect(output).toContain('--default-font-family: var(--font-sans);');
    expect(output).toMatch(/html, :host \{[^}]*font-family: var\(--default-font-family, /);
  });

  it('draws the headings of the pack vanyre tighter and its numbers tabular, and no other pack', () => {
    expect(output).toMatch(
      /\[data-design="vanyre"\] \{\s*font-variant-numeric: tabular-nums;\s*\}/,
    );
    expect(output).toMatch(
      /\[data-design="vanyre"\] :is\(h1, h2, h3, h4\) \{\s*letter-spacing: -0\.02em;\s*\}/,
    );
    expect(output.match(/letter-spacing: -0\.02em/g)?.length).toBe(1);
  });

  it('serves the two fonts as WOFF2 files that exist', () => {
    const urls = [...output.matchAll(/url\("\.\/fonts\/([^"]+)"\) format\("([^"]+)"\)/g)];
    expect(urls.map((m) => [m[1], m[2]])).toEqual([
      ['manrope-wght.woff2', 'woff2'],
      ['alexandria-arabic-wght.woff2', 'woff2'],
    ]);
    for (const [, file] of urls) {
      expect(existsSync(join(uiDir, 'src', 'fonts', file ?? '')), file).toBe(true);
    }
  });

  it('reads each shadow utility from its --design-shadow variable', () => {
    for (const [utility, size] of Object.entries(shadowUtilities)) {
      expect(utilityRule(output, utility), utility).toContain(
        `--tw-shadow: var(--design-shadow-${size});`,
      );
    }
  });

  it('gives each shadow utility the value of a plain Tailwind build', () => {
    for (const utility of Object.keys(shadowUtilities)) {
      const ours = utilityRule(output, utility);
      const theirs = utilityRule(plain, utility);
      expect(ours, utility).toBeDefined();
      expect(theirs, `${utility} in the plain build`).toContain('var(--tw-shadow-color, ');
      let resolved = ours ?? '';
      for (const [size, value] of Object.entries(defaultPack.shadows)) {
        resolved = resolved.replaceAll(`var(--design-shadow-${size})`, value);
      }
      expect(resolved, utility).toBe(readFallback(theirs ?? '', '--tw-shadow-color'));
    }
  });
});

describe('the client build (apps/client/tailwind.ts)', () => {
  it('draws the classes that only the builder uses', async () => {
    const transform = tailwind().transform as (
      code: string,
      id: string,
    ) => Promise<{ code: string } | null>;
    const built = await transform(readFileSync(stylesPath, 'utf8'), stylesPath);
    for (const name of ['md:grid-cols-[14rem_1fr]', 'ps-5']) {
      // A variant such as `md:` puts its rule inside a media query, so only the selector is asked for.
      expect(utilitiesLayer(built?.code ?? ''), name).toContain(
        `.${name.replace(/[^\w-]/g, '\\$&')} {`,
      );
    }
  });
});

describe('shadow colour utilities', () => {
  it('are recognised by the check', async () => {
    const output = await compileStyles(['shadow-red-500', 'shadow-(--primary)', 'shadow-primary']);
    const layer = utilitiesLayer(output);
    expect(layer.match(/--tw-shadow-color:/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });

  it('recognises a shadow opacity modifier, which a --design-shadow variable ignores too', async () => {
    const output = await compileStyles(['shadow-sm/50']);
    const rule = utilityRule(output, 'shadow-sm/50');
    expect(rule).toContain('--tw-shadow-alpha: 50%;');
    expect(rule).toContain('--tw-shadow: var(--design-shadow-sm);');
  });

  it('occur nowhere in the sources the apps compile', async () => {
    // A shadow utility reading a whole --design-shadow variable ignores --tw-shadow-color and
    // --tw-shadow-alpha, so neither a shadow colour nor a shadow opacity modifier may be used.
    const output = await compileStyles(sourceCandidates());
    expect(utilitiesLayer(output)).not.toBe('');
    expect(utilitiesLayer(output)).not.toContain('--tw-shadow-color:');
    expect(utilitiesLayer(output)).not.toContain('--tw-shadow-alpha:');
  });
});
