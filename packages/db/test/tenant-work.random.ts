// T06CS03: the random run of the cap on database work (design part-06 2.9), shared by
// tenant-work.test.ts (a short run) and tenant-work.slow.test.ts (a long one). Many transactions
// of two tenants at once: commits, throws of `fn`, deadlines that pass, waits that time out, and
// nested transactions of the same and of the other tenant. Every outcome must be one of these, and
// afterwards the in-use count of each tenant is 0 again.
import type { TestTenant } from '../src/contract.ts';
import {
  getTenantDb,
  setTenantWorkLimit,
  setTransactionLimitMs,
  TenantBusyError,
  TransactionTimeoutError,
  tenantWorkInUse,
} from '../src/index.ts';
import { setTenantWorkWaitMs } from '../src/testing.ts';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** A small seeded generator (mulberry32), so a failing run can be repeated with its seed. */
function random(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

class OwnFailure extends Error {}

export interface RandomRunResult {
  outcomes: Record<'ok' | 'own' | 'timeout' | 'busy', number>;
  unexpected: unknown[];
  /** The largest in-use count seen inside a transaction, per tenant. */
  peak: { a: number; b: number };
}

const KINDS = ['commit', 'throw', 'timeout', 'hold', 'nestedSame', 'nestedOther'] as const;

/**
 * Runs `rounds` rounds of `perRound` random transactions at once. The caps are `a`: 2 and `b`: 1,
 * enforced; a wait lasts 40 ms and a transaction 250 ms. Restores the wait and the deadline.
 */
export async function randomRun(
  a: TestTenant,
  b: TestTenant,
  { rounds, perRound, seed }: { rounds: number; perRound: number; seed: number },
): Promise<RandomRunResult> {
  const next = random(seed);
  const result: RandomRunResult = {
    outcomes: { ok: 0, own: 0, timeout: 0, busy: 0 },
    unexpected: [],
    peak: { a: 0, b: 0 },
  };
  const tenants = { a, b };
  const see = () => {
    result.peak.a = Math.max(result.peak.a, tenantWorkInUse(a.tenantId));
    result.peak.b = Math.max(result.peak.b, tenantWorkInUse(b.tenantId));
  };
  const read = (t: TestTenant, fn: () => Promise<unknown>) =>
    getTenantDb(t.tenantId).read(async (tx) => {
      see();
      await tx.query('select 1');
      return fn();
    });
  const op = async (kind: (typeof KINDS)[number], own: TestTenant, other: TestTenant) => {
    switch (kind) {
      case 'commit':
        return read(own, async () => {});
      case 'throw':
        return read(own, async () => {
          throw new OwnFailure('own');
        });
      case 'timeout':
        return getTenantDb(own.tenantId).read((tx) => tx.query('select pg_sleep(2)'));
      case 'hold':
        return read(own, () => sleep(30 + Math.floor(next() * 60)));
      case 'nestedSame':
        return read(own, () => read(own, () => read(own, async () => {})));
      case 'nestedOther':
        return read(own, () => read(other, async () => {}));
    }
  };
  setTransactionLimitMs(250);
  setTenantWorkWaitMs(40);
  setTenantWorkLimit(a.tenantId, { max: 2, enforce: true });
  setTenantWorkLimit(b.tenantId, { max: 1, enforce: true });
  try {
    for (let round = 0; round < rounds; round += 1) {
      const runs = Array.from({ length: perRound }, () => {
        const kind = KINDS[Math.floor(next() * KINDS.length)] as (typeof KINDS)[number];
        const own = next() < 0.6 ? tenants.a : tenants.b;
        const other = own === tenants.a ? tenants.b : tenants.a;
        return op(kind, own, other).then(
          () => {
            result.outcomes.ok += 1;
          },
          (error: unknown) => {
            if (error instanceof OwnFailure) result.outcomes.own += 1;
            else if (error instanceof TransactionTimeoutError) result.outcomes.timeout += 1;
            else if (error instanceof TenantBusyError) result.outcomes.busy += 1;
            else result.unexpected.push(error);
          },
        );
      });
      await Promise.all(runs);
    }
  } finally {
    setTransactionLimitMs(5000);
    setTenantWorkWaitMs(null);
  }
  return result;
}
