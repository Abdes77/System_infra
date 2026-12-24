// `pnpm db:migrate` refuses to run while a standby is configured (docs/design/part-31.md 2.4):
// logical replication does not copy changes of structure, so `pnpm standby:migrate` migrates the
// standby first. A set STANDBY_URLS refuses before any connection, with a message that names no
// value; an empty one (an unset CI secret) changes nothing.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STANDBY_REFUSAL, standbyRefusal } from '../../src/migrate.ts';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const MESSAGE = 'a standby is configured: run pnpm standby:migrate, which migrates it first';

describe('db:migrate while a standby is configured', () => {
  it('refuses with a set STANDBY_URLS', () => {
    expect(STANDBY_REFUSAL).toBe(MESSAGE);
    expect(standbyRefusal({ STANDBY_URLS: 'main=postgres://u:p@127.0.0.1:1/d' })).toBe(MESSAGE);
    expect(standbyRefusal({ STANDBY_URLS: '  main=x  ' })).toBe(MESSAGE);
  });

  it('does not refuse with an empty or unset STANDBY_URLS', () => {
    expect(standbyRefusal({})).toBeUndefined();
    expect(standbyRefusal({ STANDBY_URLS: undefined })).toBeUndefined();
    expect(standbyRefusal({ STANDBY_URLS: '' })).toBeUndefined();
    expect(standbyRefusal({ STANDBY_URLS: '  ' })).toBeUndefined();
    // Only STANDBY_URLS configures a standby; the other maps alone do not.
    expect(standbyRefusal({ STANDBY_REPLICATOR_URLS: 'main=postgres://u:p@h/d' })).toBeUndefined();
  });

  it('the command exits 1 with the message before any connection, without the URL', () => {
    const r = spawnSync('pnpm', ['exec', 'tsx', 'packages/db/src/migrate.ts', '--target', 'test'], {
      cwd: repo,
      env: { ...process.env, STANDBY_URLS: 'main=postgres://u:p@127.0.0.1:1/d' },
      encoding: 'utf8',
      timeout: 60_000,
    });
    const out = `${r.stdout}${r.stderr}`;
    expect(r.status).toBe(1);
    expect(r.stderr).toContain(`migrate: ${MESSAGE}`);
    expect(out).not.toContain('u:p@');
    expect(out).not.toContain('postgres://');
    // Nothing was migrated: migrate() prints "migrate: ok" or "migrate: applied" when it runs.
    expect(out).not.toMatch(/migrate: (ok|applied)/);
  });
});
