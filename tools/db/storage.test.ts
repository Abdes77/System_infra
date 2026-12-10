// T02BS08: the command line of `pnpm db:storage`, the lines of `status`, and the exit codes of
// `revert` for a missing, a malformed and an unknown tenant (the last one against the test
// database of `.env.test`, which the command reads when no `--target` is given).
import { describe, expect, it } from 'vitest';
import { newId } from '../../packages/db/src/id.ts';
import { formatRevert, formatStatus, main, parseStorageArgs } from './storage.mjs';

const counts = (legacy: number, copying: number, split: number) => ({ legacy, copying, split });

async function run(argv: string[]): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    out: (l: string) => out.push(l),
    err: (l: string) => err.push(l),
  });
  return { code, out, err };
}

describe('db:storage status', () => {
  it('prints the default and the tenants per state of the one database', () => {
    expect(
      formatStatus([{ databaseId: 'main', default: 'legacy', counts: counts(3, 1, 2), unread: 0 }]),
    ).toEqual(['default legacy', 'legacy 3', 'copying 1', 'split 2']);
  });

  it('prints a block per database when there are several', () => {
    expect(
      formatStatus([
        { databaseId: 'main', default: 'split', counts: counts(0, 0, 5), unread: 0 },
        { databaseId: 'b', default: 'legacy', counts: counts(2, 1, 0), unread: 0 },
        { databaseId: 'c', default: null, counts: counts(0, 0, 0), unread: 4 },
      ]),
    ).toEqual([
      'database main: default split',
      'legacy 0',
      'copying 0',
      'split 5',
      'database b: default legacy',
      'legacy 2',
      'copying 1',
      'split 0',
      'database c: not reached by this target, 4 tenant(s) not read',
    ]);
  });

  it('keeps the one-database form when the other databases are not reached', () => {
    expect(
      formatStatus([
        { databaseId: 'main', default: 'split', counts: counts(1, 0, 2), unread: 0 },
        { databaseId: 'x', default: null, counts: counts(0, 0, 0), unread: 1 },
      ]),
    ).toEqual([
      'default split',
      'legacy 1',
      'copying 0',
      'split 2',
      'database x: not reached by this target, 1 tenant(s) not read',
    ]);
  });

  it('reads the command line', () => {
    const id = '0190f3a2-7c1e-7000-8000-000000000001';
    expect(parseStorageArgs(['status'])).toEqual({
      command: 'status',
      tenantId: undefined,
      target: undefined,
    });
    expect(parseStorageArgs(['status', '--target', 'dev'])).toMatchObject({ target: 'dev' });
    expect(parseStorageArgs(['revert', `--tenant=${id}`, '--target=test'])).toEqual({
      command: 'revert',
      tenantId: id,
      target: 'test',
    });
    expect(() => parseStorageArgs([])).toThrow(/usage/);
    expect(() => parseStorageArgs(['move'])).toThrow(/unknown command "move"/);
    expect(() => parseStorageArgs(['status', '--what'])).toThrow();
    expect(() => parseStorageArgs(['status', '--tenant', id])).toThrow(/no --tenant/);
  });

  it('prints what a revert did, and that the tenant stays legacy', () => {
    const tenantId = newId();
    expect(
      formatRevert({
        tenantId,
        previous: 'legacy',
        records: 0,
        removed: 0,
        indexRows: 0,
        lockMs: 0,
      }),
    ).toEqual([`tenant ${tenantId} is already legacy: nothing to revert`]);
    const lines = formatRevert({
      tenantId,
      previous: 'split',
      records: 4,
      removed: 1,
      indexRows: 7,
      lockMs: 12.4,
    });
    expect(lines[0]).toBe(
      `tenant ${tenantId}: reverted from split to legacy: 4 record row(s) written, 1 removed, 7 index row(s), lock held 12 ms`,
    );
    expect(lines[1]).toMatch(/stays legacy until the copy engine is run for it again/);
  });
});

describe('db:storage revert exit codes', () => {
  it('exits 1 with the reason for a missing tenant', async () => {
    const r = await run(['revert']);
    expect(r.code).toBe(1);
    expect(r.err).toEqual(['db:storage: revert needs --tenant <uuid>']);
    expect((await run(['revert', '--tenant', ''])).code).toBe(1);
  });

  it('exits 1 with the reason for a malformed tenant id', async () => {
    const r = await run(['revert', '--tenant', 'not-a-uuid']);
    expect(r.code).toBe(1);
    expect(r.err).toEqual(['db:storage: "not-a-uuid" is not a tenant id']);
    expect(r.out).toEqual([]);
  });

  it('exits 1 with the reason for an unknown tenant', async () => {
    const id = newId();
    const r = await run(['revert', '--tenant', id]);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([`db:storage: tenant ${id} not found`]);
  });

  it('exits 1 for an unknown target', async () => {
    const r = await run(['status', '--target', 'nowhere']);
    expect(r.code).toBe(1);
    expect(r.err[0]).toMatch(/unknown target "nowhere"/);
  });
});
