// tools/config/storage.ts (T04S07): the command line, and the moves and the check on one tenant
// (`--tenant`; without it the commands take every active tenant of the target, which in the
// test database are the tenants of every other test as well).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { purgeTenants } from '../../../packages/config/test/contract/helpers.ts';
import {
  buildStorage1,
  convertFixture,
  publishConvertTemplates,
  readsOf,
  storedOf,
} from '../../../packages/config/test/server/convert-support.ts';
import { parseArgs, runStorage } from '../storage.ts';

beforeAll(() => publishConvertTemplates());
afterAll(() => purgeTenants());

describe('tools/config/storage.ts', () => {
  it('reads its command line and refuses anything else', () => {
    expect(parseArgs(['--to-documents'])).toEqual({
      mode: 'to-documents',
      tenantId: null,
      target: undefined,
    });
    expect(parseArgs(['--to-rows', '--tenant', 'abc', '--target', 'dev'])).toEqual({
      mode: 'to-rows',
      tenantId: 'abc',
      target: 'dev',
    });
    expect(parseArgs(['--check', 'rows'])).toEqual({
      mode: 'check',
      tenantId: null,
      target: undefined,
    });
    expect(parseArgs(['--to-patches', '--tenant', 'abc'])).toEqual({
      mode: 'to-patches',
      tenantId: 'abc',
      target: undefined,
    });
    expect(parseArgs(['--check', 'patches', '--target', 'rehearsal'])).toEqual({
      mode: 'check-patches',
      tenantId: null,
      target: 'rehearsal',
    });
    for (const argv of [
      [],
      ['--to-rows', '--to-documents'],
      ['--to-patches', '--check', 'patches'],
      ['--check'],
      ['--check', 'documents'],
      ['--to-rows', '--tenant'],
      ['--to-rows', '--tenant', '--target=dev'],
    ]) {
      expect(() => parseArgs(argv), argv.join(' ')).toThrow(/usage/);
    }
  });

  it('moves a tenant there and back, one line per tenant, and checks it', async () => {
    const t = await buildStorage1(convertFixture('open-draft'));
    const before = await readsOf(t);
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    const check = { mode: 'check', tenantId: t.tenantId, target: undefined } as const;

    expect(await runStorage(check, log)).toBe(1);
    expect(lines.at(-1)).toBe(
      `config storage: 1 tenant(s) not in storage 2: ${t.tenantId} (storage 1)`,
    );
    const toRows = { mode: 'to-rows', tenantId: t.tenantId, target: undefined } as const;
    expect(await runStorage(toRows, log)).toBe(0);
    expect(lines.at(-1)).toBe(
      `${t.tenantId}: moved to storage 2 (2 version(s) read back equal, ${(await storedOf(t)).revs.length} row(s) inserted)`,
    );
    expect(await runStorage(check, log)).toBe(0);
    expect(await runStorage(toRows, log)).toBe(0);
    expect(lines.at(-1)).toBe(`${t.tenantId}: left alone, already in storage 2`);
    expect(await readsOf(t)).toEqual(before);

    const back = { mode: 'to-documents', tenantId: t.tenantId, target: undefined } as const;
    expect(await runStorage(back, log)).toBe(0);
    expect(lines.at(-1)).toBe(
      `${t.tenantId}: moved to storage 1 (version 3 holds the full document)`,
    );
    expect((await storedOf(t)).state).toMatchObject({ storage: 1, published_version: 3 });
    expect(await runStorage(check, log)).toBe(1);
  });

  it('names a tenant it cannot move and exits 1; the tenant is rolled back', async () => {
    const fx = convertFixture('v1-tenant-empty');
    fx.versions.push({
      pins: fx.versions[0]?.pins ?? [],
      source: 'publish',
      doc: { schemaVersion: 1, objects: [{ id: 'x' }] } as never,
    });
    const t = await buildStorage1(fx);
    const before = await storedOf(t);
    const lines: string[] = [];
    const code = await runStorage(
      { mode: 'to-rows', tenantId: t.tenantId, target: undefined },
      (line) => lines.push(line),
    );
    expect(code).toBe(1);
    expect(lines).toEqual([
      expect.stringMatching(
        new RegExp(`^${t.tenantId}: FAILED, rolled back: config version 2 cannot be read`),
      ),
    ]);
    expect(await storedOf(t)).toEqual(before);
  });
});
