// What `callers.test.ts` cannot see (independent review, step TIMPCOS05; docs/contracts/records.md
// §6.17): it looks for the name `setRecordOwner` and leaves out folders named `test` in the apps and
// files named `*.test.*`. A shipped file that holds the whole of `@erp/records` as one value could
// call the function without ever naming it (`records[name]`), and a shipped file may stand in such a
// folder. So no shipped file takes the whole package, none of the files left out uses the function,
// and the package gives it away under one name.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as records from '@erp/records';
import { describe, expect, it } from 'vitest';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const BUILT = ['node_modules', 'dist', '.next', '.turbo', '.vercel'];
const SOURCE = /\.([cm]?[jt]s|[jt]sx)$/;
/** What a deployment can hold: everything of an app but its own `test` folder, and each `src`. */
const SHIPPED = /^(apps\/[^/]+\/(?!test\/)|packages\/[^/]+\/src\/|templates\/)/;

/** What `callers.test.ts` leaves out: files named like tests, and test folders outside a package's `src`. */
const leftOut = (file: string): boolean =>
  /\.(test|spec)\.[a-z]+$/.test(file) ||
  (!/^packages\/[^/]+\/src\//.test(file) && /\/(test|tests|__tests__|fixtures)\//.test(file));

function filesBelow(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = posix.join(dir, entry.name);
    if (entry.isDirectory()) return BUILT.includes(entry.name) ? [] : filesBelow(path);
    return SOURCE.test(entry.name) && SHIPPED.test(path) ? [path] : [];
  });
}
const shipped = ['apps', 'packages', 'templates'].flatMap(filesBelow);
const textOf = (file: string): string => readFileSync(join(root, file), 'utf8');

const PACKAGE = String.raw`['"\`](?:@erp\/records|[^'"\`\s]*records\/src(?:\/index(?:\.[jt]s)?)?)['"\`]`;
/** `import * as x from`, `export * from` and `export * as x from`; a type alone holds no value. */
const STAR = new RegExp(
  String.raw`\b(?:import|export)\s+(?:\w+\s*,\s*)?\*[^;'"\`]*?from\s*${PACKAGE}`,
);
/** A dynamic import and a `require`, unless the names wanted are taken out of it at once. */
const LOADED = new RegExp(String.raw`\b(?:import|require)\s*\(\s*${PACKAGE}`, 'g');
const TAKEN_OUT = /\{[^{}.]*\}\s*=\s*(?:await\s+)?$/;

function takesTheWhole(text: string): boolean {
  if (STAR.test(text)) return true;
  return [...text.matchAll(LOADED)].some((m) => !TAKEN_OUT.test(text.slice(0, m.index)));
}

describe('the ways round the list of callers (records.md §6.17)', () => {
  it.each([
    [`import * as r from '@erp/records';`, true],
    [`import def, * as r from "@erp/records";`, true],
    [`export * from '@erp/records';`, true],
    [`export * as r from '@erp/records';`, true],
    [`import * as r from '../../records/src/index.ts';`, true],
    [`const r = await import('@erp/records');`, true],
    [`const { ...r } = await import('@erp/records');`, true],
    [`const r = require('@erp/records');`, true],
    [`import('@erp/records').then((r) => r[name]());`, true],
    [`const { createRecordStore } = await import('@erp/records');`, false],
    [`import { createRecordStore } from '@erp/records';`, false],
    [`import * as m from '@erp/records/model';`, false],
    [`import type * as R from '@erp/records';`, false],
    [`import * as z from 'zod';\nimport { get } from '@erp/records';`, false],
  ])('the scan reads %s', (text, expected) => {
    expect(takesTheWhole(text)).toBe(expected);
  });

  it('no shipped file holds the whole of @erp/records as a value', () => {
    for (const start of ['apps/client/src/', 'apps/worker/src/', 'packages/server/src/']) {
      expect(
        shipped.some((file) => file.startsWith(start)),
        start,
      ).toBe(true);
    }
    expect(shipped.filter((file) => takesTheWhole(textOf(file)))).toEqual([]);
  });

  it('no shipped file that the list of callers leaves out uses the function', () => {
    // `callers.test.ts` reads the others against the one list of callers
    // (`test/contract/owner-callers.allow.json`): a caller that has its line there is no failure here.
    const uses = (text: string): boolean => /\bsetRecordOwner\b|\/owner(\.ts)?['"`]/.test(text);
    expect(
      [
        'apps/client/src/fixtures/x.ts',
        'apps/client/src/test/x.tsx',
        'apps/client/src/x.test.ts',
        'packages/server/src/test/x.spec.ts',
      ].filter(leftOut),
    ).toHaveLength(4);
    expect(
      ['apps/client/src/x.ts', 'packages/server/src/test/x.ts', 'packages/server/src/x.ts'].filter(
        leftOut,
      ),
    ).toEqual([]);
    const read = shipped.filter(leftOut);
    expect(read.length).toBeGreaterThan(0);
    expect(read.filter((file) => uses(textOf(file)))).toEqual([]);
  });

  it('the package gives the function away once, and nothing that locks a row for it', () => {
    const { setRecordOwner } = records;
    const names = Object.entries(records).flatMap(([name, value]) =>
      (value as unknown) === setRecordOwner ? [name] : [],
    );
    expect(names).toEqual(['setRecordOwner']);
    expect(Object.keys(records)).not.toContain('locked');
  });
});
