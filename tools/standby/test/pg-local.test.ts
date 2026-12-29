// findBinDir without starting anything: no candidate holding PostgreSQL 16 server binaries is a
// failure naming PG_BINDIR, `pg_config --bindir` and the default folder (never a skip); a folder
// of binaries of another major version is passed over; the first folder of version 16 wins.
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { DEFAULT_BINDIR, findBinDir, waitFor } from '../pg-local.mjs';

const base = mkdtempSync(join(tmpdir(), 'pg-local-'));
afterAll(() => rmSync(base, { recursive: true, force: true }));

/** A folder of stand-in initdb, pg_ctl and postgres, the last printing `version`. */
function fakeBinDir(name: string, version: string): string {
  const dir = join(base, name);
  mkdirSync(dir);
  for (const bin of ['initdb', 'pg_ctl']) {
    writeFileSync(join(dir, bin), '#!/bin/sh\nexit 0\n');
    chmodSync(join(dir, bin), 0o755);
  }
  writeFileSync(join(dir, 'postgres'), `#!/bin/sh\necho "postgres (PostgreSQL) ${version}"\n`);
  chmodSync(join(dir, 'postgres'), 0o755);
  return dir;
}

describe('findBinDir', () => {
  it('fails naming PG_BINDIR, pg_config --bindir and the default folder when none fits', () => {
    const empty = join(base, 'empty');
    mkdirSync(empty);
    const missingDefault = join(base, 'no-such-folder');
    let message = '';
    try {
      findBinDir(
        { PG_BINDIR: empty },
        { pgConfigBindir: () => undefined, defaultDir: missingDefault },
      );
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('PG_BINDIR');
    expect(message).toContain('pg_config --bindir');
    expect(message).toContain(`the default folder ${missingDefault}`);
    expect(message).toContain(empty);
  });

  it('defaults to the folder of the PostgreSQL 16 packages', () => {
    expect(DEFAULT_BINDIR).toBe('/usr/lib/postgresql/16/bin');
  });

  it('passes over binaries of another major version and takes the first of version 16', () => {
    const old = fakeBinDir('v15', '15.8');
    const current = fakeBinDir('v16', '16.4 (Ubuntu 16.4-1)');
    const none = { pgConfigBindir: () => undefined, defaultDir: join(base, 'absent') };
    expect(findBinDir({ PG_BINDIR: current }, none)).toBe(current);
    expect(findBinDir({ PG_BINDIR: old }, { ...none, pgConfigBindir: () => current })).toBe(
      current,
    );
    expect(() => findBinDir({ PG_BINDIR: old }, none)).toThrow(/major version 15, not 16/);
    expect(() => findBinDir({}, none)).toThrow(/PG_BINDIR: not set/);
  });
});

describe('waitFor', () => {
  it('returns the first truthy value and counts a throw as not yet', async () => {
    let calls = 0;
    const value = await waitFor(
      () => {
        calls += 1;
        if (calls === 1) throw new Error('not reachable yet');
        return calls >= 3 ? 'ready' : false;
      },
      { timeoutMs: 2_000, intervalMs: 5, label: 'three calls' },
    );
    expect(value).toBe('ready');
    expect(calls).toBe(3);
  });

  it('throws naming the label and the last error after the deadline', async () => {
    await expect(
      waitFor(
        () => {
          throw new Error('connection refused');
        },
        { timeoutMs: 30, intervalMs: 5, label: 'the standby to catch up' },
      ),
    ).rejects.toThrow(/the standby to catch up.*connection refused/);
  });
});
