// logTables (T11AS03, design part-11 2.3 and 4.1): the tables a save writes come from the flag
// `logs` of `lifecycle.settings`, read inside the transaction and kept 30 seconds per process and
// database. The shared test database's flag is never changed: a changed flag is simulated by a
// wrapper of a real transaction that answers the flag's select itself (the cache key still comes
// from the real transaction), and the 30 seconds are proven with the injected clock, never slept.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Row, TenantReadTx, TestTenant } from '../../src/contract.ts';
import { getTenantDb, LOG_FLAG_CACHE_MS, logTables, resetLogFlagCache } from '../../src/index.ts';
import {
  createTestTenant,
  purgeTenant,
  setLogFlagClock,
  testLogFlag,
  useTestLogFlag,
} from '../../src/testing.ts';

const FLAG = `select value from lifecycle.settings where key = 'logs'`;
const LEGACY = { audit: 'tenant.audit_log', outbox: 'tenant.outbox' };
const V2 = { audit: 'tenant.audit_log_v2', outbox: 'tenant.outbox_v2' };
const tablesOf = (flag: string) => (flag === 'v2' ? V2 : LEGACY);

let now = 1_000_000;
afterEach(() => {
  // A simulated flag must not outlive the case: other files share this worker.
  resetLogFlagCache();
  setLogFlagClock(null);
  useTestLogFlag(null);
});

/**
 * A wrapper of a real transaction that records the statements it is given and, with `answer`,
 * answers the flag's select itself (a database whose flag is `answer`).
 */
function wrap(tx: TenantReadTx, seen: string[], answer?: string | null) {
  return {
    tenantId: tx.tenantId,
    query: async <R extends Row = Row>(text: string, params: readonly unknown[] = []) => {
      seen.push(text);
      if (answer !== undefined && text === FLAG) {
        return (answer === null ? [] : [{ value: answer }]) as unknown as R[];
      }
      return tx.query<R>(text, params);
    },
  };
}

describe('logTables', () => {
  let tenant: TestTenant;
  let other: TestTenant;
  beforeAll(async () => {
    tenant = await createTestTenant();
    other = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
    await purgeTenant(other.tenantId);
  });
  const read = <T>(t: TestTenant, fn: (tx: TenantReadTx) => Promise<T>) =>
    getTenantDb(t.tenantId).read(fn);

  it("names the tables of the database's flag, read once inside the transaction and then kept", async () => {
    setLogFlagClock(() => now);
    const seen: string[] = [];
    const first = await read(tenant, (tx) => logTables(wrap(tx, seen)));
    expect(first).toEqual(tablesOf(testLogFlag()));
    expect(seen).toEqual([FLAG]);
    // The next transaction of the same database within 30 s reads no flag.
    now += LOG_FLAG_CACHE_MS - 1;
    const again = await read(tenant, (tx) => logTables(wrap(tx, seen)));
    expect(again).toEqual(first);
    expect(seen).toEqual([FLAG]);
  });

  it('keeps the flag per database, not per tenant', async () => {
    expect(other.target).toBe(tenant.target);
    setLogFlagClock(() => now);
    const seen: string[] = [];
    await read(tenant, (tx) => logTables(wrap(tx, seen)));
    await read(other, (tx) => logTables(wrap(tx, seen)));
    expect(seen).toEqual([FLAG]);
  });

  it('sees a changed flag 30 s after it read the flag, and at once after resetLogFlagCache', async () => {
    setLogFlagClock(() => now);
    const start = now;
    const seen: string[] = [];
    // The database said `legacy`; then the flag becomes `v2`.
    expect(await read(tenant, (tx) => logTables(wrap(tx, seen, 'legacy')))).toEqual(LEGACY);
    now = start + LOG_FLAG_CACHE_MS - 1;
    expect(await read(tenant, (tx) => logTables(wrap(tx, seen, 'v2')))).toEqual(LEGACY);
    expect(seen).toHaveLength(1);
    now = start + LOG_FLAG_CACHE_MS;
    expect(await read(tenant, (tx) => logTables(wrap(tx, seen, 'v2')))).toEqual(V2);
    expect(seen).toHaveLength(2);
    // And back: the change is seen at once after a reset.
    expect(await read(tenant, (tx) => logTables(wrap(tx, seen, 'legacy')))).toEqual(V2);
    resetLogFlagCache();
    expect(await read(tenant, (tx) => logTables(wrap(tx, seen, 'legacy')))).toEqual(LEGACY);
    expect(seen).toHaveLength(3);
  });

  it('reads again when the clock went back', async () => {
    setLogFlagClock(() => now);
    const seen: string[] = [];
    await read(tenant, (tx) => logTables(wrap(tx, seen, 'legacy')));
    now -= 1;
    expect(await read(tenant, (tx) => logTables(wrap(tx, seen, 'v2')))).toEqual(V2);
    expect(seen).toHaveLength(2);
  });

  it('counts a missing row as legacy and refuses an unknown value', async () => {
    const seen: string[] = [];
    expect(await read(tenant, (tx) => logTables(wrap(tx, seen, null)))).toEqual(LEGACY);
    resetLogFlagCache();
    await expect(read(tenant, (tx) => logTables(wrap(tx, seen, 'v3')))).rejects.toThrow(
      'unknown logs flag "v3"',
    );
  });

  it('reads the flag every time for a stand-in that is no tenant transaction', async () => {
    const seen: string[] = [];
    const standIn = {
      tenantId: tenant.tenantId,
      query: async <R extends Row = Row>(text: string) => {
        seen.push(text);
        return [{ value: 'v2' }] as unknown as R[];
      },
    };
    expect(await logTables(standIn)).toEqual(V2);
    expect(await logTables(standIn)).toEqual(V2);
    expect(seen).toEqual([FLAG, FLAG]);
  });

  it('answers the per-process seam without reading or changing the database flag', async () => {
    for (const flag of ['v2', 'legacy'] as const) {
      useTestLogFlag(flag);
      const seen: string[] = [];
      expect(await read(tenant, (tx) => logTables(wrap(tx, seen)))).toEqual(tablesOf(flag));
      expect(seen).toEqual([]);
    }
    useTestLogFlag(null);
    const seen: string[] = [];
    expect(await read(tenant, (tx) => logTables(wrap(tx, seen)))).toEqual(tablesOf(testLogFlag()));
    // The database's own flag is the run's flag: the seam changed nothing there.
    const stored = await read(tenant, (tx) => tx.query<{ value: string }>(FLAG));
    expect(stored[0]?.value).toBe(testLogFlag());
    expect(() => useTestLogFlag('v3' as never)).toThrow(TypeError);
  });
});
