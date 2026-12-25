// The one extension of DuckDB that is fetched from the network (tools/finder/httpfs.mjs): only the
// known file is loaded. Without a network: the file is written by the test.
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';
import { afterAll, describe, expect, it } from 'vitest';
import { ENGINE, HTTPFS, loadHttpfs, NO_EXTENSIONS } from '../httpfs.mjs';

const dir = mkdtempSync(join(tmpdir(), 'finder-httpfs-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const path = join(dir, "it's.duckdb_extension");
writeFileSync(path, 'the known file');
const known = { linux_amd64: createHash('sha256').update('the known file').digest('hex') };

/** A database that has "fetched" the file of the test. */
function database(platform = 'linux_amd64') {
  const asked: string[] = [];
  const run = async (sql: string) => {
    asked.push(sql);
    if (sql === 'pragma platform') return [{ platform }];
    return sql.includes('install_path') ? [{ path }] : [];
  };
  return { asked, run };
}

describe('httpfs', () => {
  it('is fetched into the folder of the caller and loaded from there when it is the known file', async () => {
    const { asked, run } = database();
    await loadHttpfs(run, dir, known);
    expect(asked[1]).toBe(`set extension_directory = '${dir}'`);
    expect(asked[2]).toBe('install httpfs from core');
    expect(asked.at(-1)).toBe(`load '${path.replace("'", "''")}'`);
  });

  it('is not loaded when it is another file, or when nobody knows the platform', async () => {
    const other = database();
    await expect(loadHttpfs(other.run, dir)).rejects.toThrow('is not the known one');
    const unknown = database('plan9');
    await expect(loadHttpfs(unknown.run, dir, known)).rejects.toThrow('hash for plan9');
    for (const { asked } of [other, unknown])
      expect(asked.filter((sql) => /^load/.test(sql))).toEqual([]);
    expect(unknown.asked).toEqual(['pragma platform']);
  });

  it('has the hashes of the engine that is installed, for the platform of the workflow too', async () => {
    const db = await DuckDBInstance.create(':memory:', NO_EXTENSIONS);
    const connection = await db.connect();
    try {
      const [row] = (await connection.runAndReadAll('select version() as v')).getRowObjectsJS();
      // A new version of the package: read the new hashes, then change both (docs/RUNBOOK.md).
      expect(row?.v).toBe(ENGINE);
      expect(Object.keys(HTTPFS)).toContain('linux_amd64');
      for (const hash of Object.values(HTTPFS)) expect(hash).toMatch(/^[0-9a-f]{64}$/);
      // Nothing is fetched or loaded by a query that would need it.
      await expect(connection.run("select * from 'https://x.invalid/a.parquet'")).rejects.toThrow(
        /httpfs/,
      );
    } finally {
      connection.closeSync();
      db.closeSync();
    }
  });

  it('is loaded in no other way by the tools of the finder', () => {
    const tools = resolve(import.meta.dirname, '..');
    const files = readdirSync(tools).filter((name) => name.endsWith('.mjs'));
    const creating = files.filter((name) =>
      readFileSync(join(tools, name), 'utf8').includes('DuckDBInstance.create('),
    );
    expect(creating.sort()).toEqual(['measure.mjs', 'release.mjs']);
    for (const name of creating)
      expect(readFileSync(join(tools, name), 'utf8')).toContain('...NO_EXTENSIONS');
    for (const name of files.filter((file) => file !== 'httpfs.mjs'))
      expect(readFileSync(join(tools, name), 'utf8'), name).not.toMatch(
        /\b(install|load) \w+fs\b/i,
      );
  });
});
