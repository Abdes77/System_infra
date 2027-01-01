// tools/config/storage.ts beside a move of its tenant to another database (TS6DS14): it writes as the
// migrator, whom the read-only window does not stop, so it keeps off a tenant whose rows are copied
// or compared. The databases are this file's own: a move in a working state in the shared ones makes
// the owner tools of other test files refuse.
import { afterAll, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { purgeTenants, type Tenant } from '../../../packages/config/test/contract/helpers.ts';
import {
  buildStorage1,
  convertFixture,
  publishConvertTemplates,
  storedOf,
} from '../../../packages/config/test/server/convert-support.ts';
import { platformRunner, toolLockKey } from '../../../packages/db/src/move-guard.ts';
import { endTenantPools } from '../../../packages/db/src/tenant-db.ts';
import { pollUntil } from '../../../packages/db/src/testing.ts';
import { addMove, scratchMulti } from '../../../packages/db/test/copy/kit.ts';
import { runStorage } from '../storage.ts';

const multi = scratchMulti('cfgstorage');
const MODES = ['to-rows', 'to-patches', 'to-documents'] as const;
type Mode = (typeof MODES)[number];
let lines: string[] = [];

beforeAll(async () => {
  for (const [name, value] of Object.entries(multi.env)) vi.stubEnv(name, value as string);
  await publishConvertTemplates();
});
beforeEach(() => {
  lines = [];
});
afterAll(async () => {
  await purgeTenants();
  await endTenantPools();
  vi.unstubAllEnvs();
});

const run = (mode: Mode, tenantId: string | null, lockMs?: number): Promise<number> =>
  runStorage({ mode, tenantId, target: undefined }, (line) => lines.push(line), multi.env, {
    lockMs,
  });
const tenant = (): Promise<Tenant> => buildStorage1(convertFixture('open-draft'));
const storageOf = async (t: Tenant) => (await storedOf(t)).state?.storage;

describe('tools/config/storage.ts and a move', () => {
  it.each(['copying', 'ready', 'read_only', 'verifying', 'switching'] as const)(
    'refuses a tenant whose move is %s, and writes nothing',
    async (state) => {
      const t = await tenant();
      const moveId = await addMove(multi.env, t.tenantId, state);
      const before = await storedOf(t);
      for (const mode of MODES) expect(await run(mode, t.tenantId), mode).toBe(1);
      expect(new Set(lines)).toEqual(
        new Set([
          `${t.tenantId}: refused: its move ${moveId} is in state ${state}; run this again when the move has ended`,
        ]),
      );
      expect(await storedOf(t)).toEqual(before);
    },
  );

  it.each(['scheduled', 'switched', 'done', 'aborted', 'failed'] as const)(
    'writes a tenant whose move is %s',
    async (state) => {
      const t = await tenant();
      await addMove(multi.env, t.tenantId, state);
      expect(await run('to-rows', t.tenantId), lines.join()).toBe(0);
      expect(await storageOf(t)).toBe(2);
    },
  );

  it('goes on with the others, and exits 1', async () => {
    const [moving, other] = [await tenant(), await tenant()];
    await addMove(multi.env, moving.tenantId, 'read_only');
    expect(await run('to-rows', null)).toBe(1);
    // The cases before left tenants in these databases, which are no concern of this one.
    const said = (t: Tenant) => lines.filter((line) => line.startsWith(t.tenantId));
    expect(said(moving)).toEqual([expect.stringContaining(': refused: its move ')]);
    expect(said(other)).toEqual([expect.stringContaining(': moved to storage 2')]);
    expect([await storageOf(moving), await storageOf(other)]).toEqual([1, 2]);
  });

  it('reads a tenant that moves all the same', async () => {
    const t = await tenant();
    await addMove(multi.env, t.tenantId, 'read_only');
    const check = { mode: 'check', tenantId: t.tenantId, target: undefined } as const;
    expect(await runStorage(check, (line) => lines.push(line), multi.env)).toBe(1);
    expect(lines).toEqual([expect.stringContaining('not in storage 2')]);
  });

  /** Holds the lock a move takes while it stores its next state, until the answer is called. */
  async function moveBegins(tenantId: string): Promise<() => Promise<unknown>> {
    const move = platformRunner(multi.platform.connect());
    await move.query(`select pg_advisory_lock(${toolLockKey('$1::text')})`, [tenantId]);
    return () => move.query(`select pg_advisory_unlock(${toolLockKey('$1::text')})`, [tenantId]);
  }

  it('leaves a tenant alone whose move is just beginning', async () => {
    const t = await tenant();
    const release = await moveBegins(t.tenantId);
    expect(await run('to-rows', t.tenantId, 200)).toBe(1);
    await release();
    expect(lines).toEqual([
      `${t.tenantId}: refused: a move of it is beginning; run this again when the move has ended`,
    ]);
    expect(await storageOf(t)).toBe(1);
  });

  it('writes where the tenant lives when it has the lock, not where it lived before', async () => {
    const t = await tenant();
    const livesIn = (id: string) =>
      multi.platform.psql(
        `update platform.tenants set database_id = '${id}' where id = '${t.tenantId}'`,
      );
    const release = await moveBegins(t.tenantId);
    onTestFinished(() => void livesIn('main'));
    const running = run('to-rows', t.tenantId, 30_000);
    const waiting = () =>
      multi.platform.psql(
        `select count(*) from pg_stat_activity where datname = current_database()
          and query like '%pg_try_advisory_lock_shared%' and pid <> pg_backend_pid()`,
      );
    await pollUntil(async () => waiting() !== '0');
    livesIn('b');
    await release();
    expect(await running, lines.join()).toBe(0);
    // `b` holds nothing of it, and the old copy is as it was.
    expect(lines).toEqual([`${t.tenantId}: left alone, no configuration`]);
    livesIn('main');
    expect(await storageOf(t)).toBe(1);
  });
});
