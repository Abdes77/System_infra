// `src/plan-terms/` is called by the websites, whose function may hold no file of `auth/`, `billing/` or
// `procedures/` and no payment library (TWS15S01). Two looks at what its index loads: the text of every
// file, where an import of a type counts too, and the bundle, which also follows the npm packages.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(import.meta.dirname, '../../../..');
const SRC = resolve(import.meta.dirname, '../../src');
const INDEX = join(SRC, 'plan-terms/index.ts');

/** `from 'x'`, `import 'x'` and `import('x')`, of values and of types. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\1/g;
const named = (code: string): string[] =>
  [...code.matchAll(SPECIFIER)].map(([, , name]) => name as string);

/** The file of an import; null: a package that is not ours. */
function fileOf(name: string, from: string): string | null {
  if (name.startsWith('.')) return resolve(dirname(from), name);
  const [, pkg, rest] = /^@erp\/([^/]+)(\/.+)?$/.exec(name) ?? [];
  if (!pkg) return null;
  const at = join(ROOT, 'packages', pkg);
  const { exports } = JSON.parse(readFileSync(join(at, 'package.json'), 'utf8'));
  const target = exports[`.${rest ?? ''}`];
  const file = typeof target === 'string' ? target : target?.default;
  if (typeof file !== 'string') throw new Error(`${from}: ${name} is not in the exports of ${pkg}`);
  return join(at, file);
}

/** Every file of ours that `entry` reaches, and every other package any of them names. */
function graph(entry: string): { files: string[]; packages: string[] } {
  const files = new Set([entry]);
  const packages = new Set<string>();
  for (const file of files) {
    if (!/\.[cm]?[jt]sx?$/.test(file)) continue;
    for (const name of named(readFileSync(file, 'utf8'))) {
      const next = fileOf(name, file);
      if (next === null) packages.add(name);
      else if (existsSync(next)) files.add(next);
      else throw new Error(`${relative(ROOT, file)}: no file for ${name}`);
    }
  }
  return { files: [...files].map((file) => relative(ROOT, file)), packages: [...packages] };
}

const memberOnly = (files: string[]) =>
  files.filter((file) => /packages\/server\/src\/(auth|billing|procedures)\//.test(file));
const payment = (names: string[]) => names.filter((name) => /stripe/i.test(name));

describe('what plan-terms/index.ts loads', () => {
  it('the reader sees types, re-exports and imports in an expression', () => {
    const code = `import type Stripe from 'stripe';
      export type { A } from "./a.ts";
      import {
        b,
      } from './b.ts';
      import './c.ts';
      type D = import('./d.ts').D;`;
    expect(named(code)).toEqual(['stripe', './a.ts', './b.ts', './c.ts', './d.ts']);
    // And finds what it looks for where it is.
    const billing = graph(join(SRC, 'billing/prices.ts'));
    expect(payment(billing.packages)).toContain('stripe');
    expect(memberOnly(billing.files)).toContain('packages/server/src/billing/stripe.ts');
  });

  it('no file of auth/, billing/ or procedures/ and no payment library, types included', () => {
    const { files, packages } = graph(INDEX);
    for (const name of ['offer', 'price', 'sale', 'terms']) {
      expect(files).toContain(`packages/server/src/plan-terms/${name}.ts`);
    }
    // It went through our packages too.
    expect(files).toContain('packages/server/src/middleware/allowance.ts');
    expect(files.some((file) => file.startsWith('packages/db/src/'))).toBe(true);
    expect(memberOnly(files)).toEqual([]);
    expect(payment(packages)).toEqual([]);
    expect(packages.filter((name) => name.includes('better-auth'))).toEqual([]);
  });

  it('nor does its bundle', async () => {
    const { metafile } = await build({
      entryPoints: [INDEX],
      // The names of the files are relative to it, and `memberOnly` reads them from the root.
      absWorkingDir: ROOT,
      bundle: true,
      write: false,
      metafile: true,
      outdir: 'out',
      platform: 'node',
      format: 'esm',
      packages: 'bundle',
      logLevel: 'silent',
    });
    const inputs = Object.keys(metafile.inputs).map((file) => file.replaceAll('\\', '/'));
    expect(inputs).toContain('packages/server/src/plan-terms/terms.ts');
    expect(memberOnly(inputs)).toEqual([]);
    expect(inputs.filter((file) => /node_modules\/.*(stripe|better-auth)/.test(file))).toEqual([]);
  }, 60_000);
});
