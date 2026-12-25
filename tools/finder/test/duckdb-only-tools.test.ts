// DuckDB is a tool of the monthly import (TLFCS01, design part 39 section 1.4): nothing that is
// served or bundled may name it, neither code nor a manifest.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { read, repoRoot, sourceFiles } from '../../checks/lib.mjs';

const naming = (root: string): string[] =>
  sourceFiles(root).filter((file: string) => read(root, file).includes('@duckdb/'));

it('no file under packages/ or apps/ names @duckdb/', () => {
  expect(sourceFiles(repoRoot).length).toBeGreaterThan(1000);
  expect(naming(repoRoot)).toEqual([]);
});

it('finds a file that does', () => {
  const root = mkdtempSync(join(tmpdir(), 'duckdb-only-tools-'));
  try {
    mkdirSync(join(root, 'packages', 'server', 'src'), { recursive: true });
    mkdirSync(join(root, 'apps'));
    writeFileSync(join(root, 'packages', 'server', 'src', 'ok.ts'), 'export {};\n');
    writeFileSync(
      join(root, 'packages', 'server', 'package.json'),
      '{ "dependencies": { "@duckdb/node-api": "catalog:" } }\n',
    );
    expect(naming(root)).toEqual(['packages/server/package.json']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
