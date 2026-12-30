// @vitest-environment node
// The package is browser code on strangers' pages: its sources import each other, the texts and the
// client, and only `src/entry.ts` names a global of the page or a constant of the build.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = 'entry.ts';
const sources = Object.fromEntries(
  readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.ts'))
    .map((file) => [file, readFileSync(join(root, 'src', file), 'utf8')]),
);

const uncommented = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const ALLOWED = /^(\.\/[\w-]+\.ts|\.\.\/locales\/en\.json|@erp\/inbox-widget-client(\/browser)?)$/;

function importFaults(source: string): string[] {
  const found = uncommented(source).matchAll(
    /\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]|\brequire\s*\(\s*['"]([^'"]+)['"]/g,
  );
  return [...found].map((m) => m[1] ?? m[2] ?? '').filter((path) => !ALLOWED.test(path));
}

const GLOBALS = [
  ...['document', 'window', 'globalThis', 'self', 'navigator', 'location', 'console', 'fetch'],
  ...['localStorage', 'sessionStorage', 'setTimeout', 'setInterval', 'CSSStyleSheet'],
  ...['__CHAT_CSS__', '__CHAT_COLORS__'],
];

/**
 * The globals a source reads. esbuild replaces a defined name only where nothing in the file binds
 * it, so a parameter called `document` is none, and types are gone.
 */
async function globalFaults(source: string): Promise<string[]> {
  const define = Object.fromEntries(GLOBALS.map((name) => [name, `free_${name}`]));
  const { code } = await transform(source, { loader: 'ts', define });
  return GLOBALS.filter((name) => new RegExp(`\\bfree_${name}\\b`).test(code));
}

describe('the sources of packages/inbox-widget-chat', () => {
  it('import the client, the texts and each other, and nothing else', () => {
    expect(Object.keys(sources)).toContain(ENTRY);
    for (const [file, source] of Object.entries(sources)) {
      expect([file, importFaults(source)]).toEqual([file, []]);
    }
    const { dependencies, peerDependencies } = JSON.parse(
      readFileSync(join(root, 'package.json'), 'utf8'),
    );
    expect(dependencies).toEqual({ '@erp/inbox-widget-client': 'workspace:*' });
    expect(peerDependencies).toBeUndefined();
  });

  it('name a global or a constant of the build only in the entry', async () => {
    for (const [file, source] of Object.entries(sources)) {
      if (file !== ENTRY) expect([file, await globalFaults(source)]).toEqual([file, []]);
    }
    expect(await globalFaults(sources[ENTRY] ?? '')).toEqual([
      'document',
      'window',
      'console',
      '__CHAT_CSS__',
      '__CHAT_COLORS__',
    ]);
  });

  it.each([
    ["import { x } from '@erp/ui';", '@erp/ui'],
    ["import '@erp/inbox-widget-client/testing';", '@erp/inbox-widget-client/testing'],
    ["const x = await import('react');", 'react'],
    ["export * from '../../ui/src/index.ts';", '../../ui/src/index.ts'],
  ])('an import that is not allowed is found: %s', (source, path) => {
    expect(importFaults(source)).toEqual([path]);
  });

  it('a global is found, a name of the file itself is not', async () => {
    const source = `
      const o = { fetch: 1 }; o.fetch; o.document;
      export function f({ document }: { document: Document }, w: Window & typeof globalThis) {
        document.title; w.CSSStyleSheet; return __CHAT_CSS__ + navigator.language;
      }`;
    expect(await globalFaults(source)).toEqual(['navigator', '__CHAT_CSS__']);
  });
});
