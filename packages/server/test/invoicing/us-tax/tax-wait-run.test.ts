// The run over the due waits of a tenant (T15US04b, Q15.134), on the real database: the attempts
// here lock, end and postpone through the store in a `commitChange`, as T15US08's will. Every case
// makes its own tenant; the clock is given, so nothing sleeps.
import {
  commitChange,
  getTenantDb,
  TenantBusyError,
  type TenantDb,
  TenantNotFoundError,
  type TenantWriteTx,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../../db/test/contract/support.ts';
import {
  type DueWaitsRun,
  runDueWaits,
  type WaitOutcome,
} from '../../../src/invoicing/tax-wait-run.ts';
import {
  endWait,
  lockWait,
  type OpenWaitInput,
  openWait,
  postponeWait,
  type TaxWait,
} from '../../../src/invoicing/tax-waits.ts';

const SECOND = 1000;
const HOUR = 3600 * SECOND;
/** The time the waits are asked for; each is due 300 s later. */
const ASKED = new Date('2026-03-02T10:00:00.000Z');
const after = (ms: number, from = ASKED): Date => new Date(from.getTime() + ms);
/** The time the runs begin. */
const RUN = after(24 * HOUR);
const AGAIN = { again: { afterSeconds: 1 } };

const tenants: TestTenant[] = [];
afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

interface Fixture {
  t: TestTenant;
  db: TenantDb;
}
async function fresh(): Promise<Fixture> {
  const t = await createTestTenant();
  tenants.push(t);
  return { t, db: getTenantDb(t.tenantId) };
}

const change = <T>(db: TenantDb, fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange<T>(db, {
    actor: { userId: newId(), staffId: null, requestId: 'test.tax-wait-run' },
    action: 'test.tax_wait_run',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'test.tax_wait_run', payload: {} }],
  });

const open = (tx: TenantWriteTx, over: Partial<OpenWaitInput> = {}): Promise<TaxWait> =>
  openWait(tx, {
    documentId: newId(),
    legalEntityId: newId(),
    principal: { kind: 'user', userId: newId(), roleId: null },
    commandId: newId(),
    exchangeRate: null,
    expectedTotal: null,
    contentHash: 'a1'.repeat(32),
    issue: 'unavailable',
    now: ASKED,
    ...over,
  });

/** Opens `n` waits, each due a second after the one before; `companyOf` names their companies. */
const openMany = (
  f: Fixture,
  n: number,
  companyOf: (i: number) => string = () => newId(),
): Promise<TaxWait[]> =>
  change(f.db, async (tx) => {
    const waits: TaxWait[] = [];
    for (let i = 0; i < n; i++) {
      waits.push(await open(tx, { legalEntityId: companyOf(i), now: after(i * SECOND) }));
    }
    return waits;
  });

/** All rows of the tenant as stored, by id. */
const stored = async (f: Fixture): Promise<Map<string, Record<string, unknown>>> => {
  const rows = await inTenant('admin', f.t.target, f.t.tenantId, (c) =>
    c.query<Record<string, unknown>>(
      'select * from tenant.invoicing_tax_waits where tenant_id = $1::uuid',
      [f.t.tenantId],
    ),
  );
  return new Map(rows.map((row) => [String(row.id), row]));
};
const statesOf = async (f: Fixture, waits: readonly TaxWait[]): Promise<unknown[]> => {
  const rows = await stored(f);
  return waits.map((w) => rows.get(w.id)?.state);
};
const times = <T>(n: number, value: T): T[] => Array.from({ length: n }, () => value);
const idsOf = (waits: readonly TaxWait[]): string[] => waits.map((w) => w.id);

/** Ends the wait as posted; `left` when it is not the one that was read any more. */
const settle = async (f: Fixture, wait: TaxWait): Promise<WaitOutcome> => {
  const ended = await change(f.db, async (tx) => {
    if (!(await lockWait(tx, wait))) return false;
    return endWait(tx, wait.id, { state: 'done', issue: '', now: RUN });
  });
  return { kind: ended ? 'settled' : 'left' };
};
/** Postpones the wait as an attempt does whose provider does not answer. */
const unavailable = async (
  f: Fixture,
  wait: TaxWait,
  legalEntityIds: readonly string[] = [],
): Promise<WaitOutcome> => {
  await change(f.db, async (tx) => {
    if (await lockWait(tx, wait)) {
      await postponeWait(tx, wait.id, { issue: 'unavailable', now: RUN });
    }
  });
  return { kind: 'unavailable', legalEntityIds };
};
const left = async (): Promise<WaitOutcome> => ({ kind: 'left' });

/** One run at `RUN`; answers the waits it tried, in order, and how it ended. */
async function run(
  f: Fixture,
  attempt: (wait: TaxWait, n: number) => Promise<WaitOutcome>,
  over: Partial<Omit<DueWaitsRun, 'attempt'>> = {},
) {
  const tried: TaxWait[] = [];
  const ended = await runDueWaits(f.db, {
    clock: () => RUN,
    signal: new AbortController().signal,
    ...over,
    attempt: (wait) => attempt(wait, tried.push(wait)),
  }).then(
    (result) => ({ result }),
    (error: unknown) => ({ error }),
  );
  return { tried, ended };
}

describe('the order', () => {
  it('tries the due waits one at a time, the oldest due first, and ends', async () => {
    const f = await fresh();
    const [third, first, second, notDue] = await change(f.db, async (tx) => [
      await open(tx, { now: after(20 * SECOND) }),
      await open(tx),
      await open(tx, { now: after(10 * SECOND) }),
      await open(tx, { now: RUN }),
    ]);
    let running = 0;
    const { tried, ended } = await run(f, async (wait) => {
      running += 1;
      expect(running).toBe(1);
      const outcome = await settle(f, wait);
      running -= 1;
      return outcome;
    });
    expect(tried).toEqual([first, second, third]);
    expect(ended).toEqual({ result: undefined });
    expect((await stored(f)).get(notDue?.id as string)?.state).toBe('waiting');
  });

  it('answers nothing when no wait is due', async () => {
    const f = await fresh();
    expect(await run(f, left)).toEqual({ tried: [], ended: { result: undefined } });
  });

  it('judges due by the time the run began, whatever the clock says later', async () => {
    const f = await fresh();
    const [due, later] = await change(f.db, async (tx) => [
      await open(tx),
      await open(tx, { now: after(-299 * SECOND, RUN) }),
    ]);
    let now = RUN;
    const { tried, ended } = await run(
      f,
      async (wait) => {
        now = after(HOUR, RUN);
        return settle(f, wait);
      },
      { clock: () => now, budgetMs: 2 * HOUR },
    );
    expect(tried).toEqual([due]);
    expect(ended).toEqual({ result: undefined });
    expect((await stored(f)).get(later?.id as string)?.state).toBe('waiting');
  });

  it('reads each wait afresh: one renewed meanwhile as it is now, an ended one not at all', async () => {
    const f = await fresh();
    const waits = await openMany(f, 3);
    const [first, second, third] = waits as [TaxWait, TaxWait, TaxWait];
    let renewed: TaxWait | null = null;
    const { tried, ended } = await run(f, async (wait, n) => {
      if (n === 1) {
        renewed = await change(f.db, async (tx) => {
          await endWait(tx, second.id, { state: 'done', issue: 'deleted', now: RUN });
          return open(tx, { documentId: third.documentId, now: after(HOUR) });
        });
      }
      return settle(f, wait);
    });
    expect(tried).toEqual([first, renewed]);
    expect(tried[1]).toMatchObject({ id: third.id, requestedAt: after(HOUR) });
    expect(ended).toEqual({ result: undefined });
    expect(await statesOf(f, waits)).toEqual(times(3, 'done'));
  });
});

describe('the limits', () => {
  it('takes 250 due waits in runs of 100, 100 and 50, and the first two ask to run again', async () => {
    const f = await fresh();
    const waits = await openMany(f, 250);
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await run(f, (wait) => settle(f, wait)));
    expect(runs.map((r) => r.tried.length)).toEqual([100, 100, 50]);
    expect(runs.map((r) => r.ended)).toEqual([
      { result: AGAIN },
      { result: AGAIN },
      { result: undefined },
    ]);
    expect(runs.flatMap((r) => idsOf(r.tried))).toEqual(idsOf(waits));
    expect(await statesOf(f, waits)).toEqual(times(250, 'done'));
  }, 60_000);

  it('does not ask again when the limit was reached with nothing due left', async () => {
    const f = await fresh();
    await openMany(f, 3);
    const { tried, ended } = await run(f, (wait) => settle(f, wait), { limit: 3 });
    expect(tried).toHaveLength(3);
    expect(ended).toEqual({ result: undefined });
  });

  it('starts no attempt once 15 seconds have passed by the given clock', async () => {
    const f = await fresh();
    const waits = await openMany(f, 5);
    let now = RUN;
    const attempt = async (wait: TaxWait) => {
      now = after(5 * SECOND, now);
      return settle(f, wait);
    };
    const first = await run(f, attempt, { clock: () => now });
    expect(idsOf(first.tried)).toEqual(idsOf(waits.slice(0, 3)));
    expect(first.ended).toEqual({ result: AGAIN });
    const second = await run(f, attempt, { clock: () => now });
    expect(idsOf(second.tried)).toEqual(idsOf(waits.slice(3)));
    expect(second.ended).toEqual({ result: undefined });
  });

  it('takes the budget it is given, and never cuts off an attempt that runs past it', async () => {
    const f = await fresh();
    const waits = await openMany(f, 2);
    let now = RUN;
    const { tried, ended } = await run(
      f,
      async (wait) => {
        now = after(HOUR, RUN);
        return settle(f, wait);
      },
      { clock: () => now, budgetMs: 1 },
    );
    expect(tried).toHaveLength(1);
    expect(ended).toEqual({ result: AGAIN });
    expect(await statesOf(f, waits)).toEqual(['done', 'waiting']);
  });

  it('starts no further attempt once the signal is aborted, and asks for nothing', async () => {
    const f = await fresh();
    const waits = await openMany(f, 5);
    const stop = new AbortController();
    const { tried, ended } = await run(
      f,
      async (wait, n) => {
        if (n === 2) stop.abort();
        return settle(f, wait);
      },
      { signal: stop.signal },
    );
    expect(tried).toHaveLength(2);
    expect(ended).toEqual({ result: undefined });
    expect(await statesOf(f, waits)).toEqual(['done', 'done', ...times(3, 'waiting')]);
    expect(await run(f, left, { signal: stop.signal })).toEqual({
      tried: [],
      ended: { result: undefined },
    });
  });

  it('starts no attempt when the signal aborts while the next wait is read', async () => {
    const f = await fresh();
    await openMany(f, 1);
    const stop = new AbortController();
    const db: TenantDb = {
      tenantId: f.db.tenantId,
      read: async (fn) => {
        const answer = await f.db.read(fn);
        stop.abort();
        return answer;
      },
    };
    const { tried, ended } = await run({ ...f, db }, left, { signal: stop.signal });
    expect(stop.signal.aborted).toBe(true);
    expect(tried).toEqual([]);
    expect(ended).toEqual({ result: undefined });
  });
});

describe('a provider that does not answer', () => {
  it('costs one attempt for the 30 waits of its company; the other company is tried in full', async () => {
    const f = await fresh();
    const [down, up] = [newId(), newId()];
    // The company that is down has the oldest wait, and three of every four.
    const waits = await openMany(f, 40, (i) => (i % 4 === 3 ? up : down));
    const before = await stored(f);
    const { tried, ended } = await run(f, (wait) =>
      wait.legalEntityId === down ? unavailable(f, wait) : settle(f, wait),
    );
    const others = waits.filter((w) => w.legalEntityId === up);
    expect(others).toHaveLength(10);
    expect(idsOf(tried)).toEqual(idsOf([waits[0] as TaxWait, ...others]));
    expect(ended).toEqual({ result: undefined });

    const rows = await stored(f);
    expect(rows.get(waits[0]?.id as string)).toMatchObject({ state: 'waiting', attempts: 1 });
    for (const w of waits.slice(1)) {
      if (w.legalEntityId === down) expect(rows.get(w.id)).toEqual(before.get(w.id));
      else expect(rows.get(w.id)?.state).toBe('done');
    }
  });

  it('skips the companies it names too, and its own though it is not named', async () => {
    const f = await fresh();
    const [down, same, up] = [newId(), newId(), newId()] as const;
    const waits = await openMany(f, 9, (i) => [down, same, up][i % 3] as string);
    const { tried, ended } = await run(f, (wait) =>
      wait.legalEntityId === down ? unavailable(f, wait, [same]) : settle(f, wait),
    );
    expect(tried.map((w) => w.legalEntityId)).toEqual([down, up, up, up]);
    expect(ended).toEqual({ result: undefined });
    expect(await statesOf(f, waits)).toEqual(times(3, ['waiting', 'waiting', 'done']).flat());
  });

  it('does not ask again when only waits of skipped companies are due at the limit', async () => {
    const f = await fresh();
    const down = newId();
    await openMany(f, 3, () => down);
    const { tried, ended } = await run(f, (wait) => unavailable(f, wait), { limit: 1 });
    expect(tried).toHaveLength(1);
    expect(ended).toEqual({ result: undefined });
  });

  it('asks again when it was all that moved and another company is due at the limit', async () => {
    const f = await fresh();
    await openMany(f, 2);
    const { ended } = await run(f, (wait) => unavailable(f, wait), { limit: 1 });
    expect(ended).toEqual({ result: AGAIN });
  });
});

describe('a wait that is left as it is', () => {
  it('is tried once, stays as it was, and the others are settled', async () => {
    const f = await fresh();
    const waits = await openMany(f, 5);
    const kept = waits[1] as TaxWait;
    const before = (await stored(f)).get(kept.id);
    const { tried, ended } = await run(f, (wait) =>
      wait.id === kept.id ? left() : settle(f, wait),
    );
    expect(idsOf(tried)).toEqual(idsOf(waits));
    expect(ended).toEqual({ result: undefined });
    expect(await statesOf(f, waits)).toEqual(['done', 'waiting', ...times(3, 'done')]);
    expect((await stored(f)).get(kept.id)).toEqual(before);
    // It is still due for the next run.
    expect(idsOf((await run(f, left)).tried)).toEqual([kept.id]);
  });

  it('120 of them make one run of 100 attempts that does not ask again', async () => {
    const f = await fresh();
    const waits = await openMany(f, 120);
    const before = await stored(f);
    const { tried, ended } = await run(f, left);
    expect(idsOf(tried)).toEqual(idsOf(waits.slice(0, 100)));
    expect(ended).toEqual({ result: undefined });
    expect(await stored(f)).toEqual(before);
  }, 30_000);

  it('120 of which one is settled make a run that asks again', async () => {
    const f = await fresh();
    await openMany(f, 120);
    const { tried, ended } = await run(f, (wait, n) => (n === 50 ? settle(f, wait) : left()));
    expect(tried).toHaveLength(100);
    expect(ended).toEqual({ result: AGAIN });
  }, 30_000);

  it('an attempt that says settled and wrote nothing is made once, and the run ends', async () => {
    const f = await fresh();
    const waits = await openMany(f, 3);
    const { tried, ended } = await run(f, async () => ({ kind: 'settled' }));
    expect(idsOf(tried)).toEqual(idsOf(waits));
    expect(ended).toEqual({ result: undefined });
  });
});

describe('an attempt that throws', () => {
  /** Throws inside the `commitChange`, after it ended the wait: nothing of it is kept. */
  const fail = (f: Fixture, wait: TaxWait, error: Error): Promise<WaitOutcome> =>
    change(f.db, async (tx) => {
      await endWait(tx, wait.id, { state: 'done', issue: '', now: RUN });
      throw error;
    });

  it('does not stop the other four; its error is thrown at the end', async () => {
    const f = await fresh();
    const waits = await openMany(f, 5);
    const error = new Error('third');
    const { tried, ended } = await run(f, (wait, n) =>
      n === 3 ? fail(f, wait, error) : settle(f, wait),
    );
    expect(idsOf(tried)).toEqual(idsOf(waits));
    expect(ended).toEqual({ error });
    expect(await statesOf(f, waits)).toEqual(['done', 'done', 'waiting', 'done', 'done']);
  });

  it('two of them: the first error is thrown', async () => {
    const f = await fresh();
    const waits = await openMany(f, 5);
    const errors = [new Error('second'), new Error('fourth')] as const;
    const { tried, ended } = await run(f, (wait, n) => {
      if (n === 2) return fail(f, wait, errors[0]);
      return n === 4 ? fail(f, wait, errors[1]) : settle(f, wait);
    });
    expect(tried).toHaveLength(5);
    expect(ended).toEqual({ error: errors[0] });
    expect(await statesOf(f, waits)).toEqual(['done', 'waiting', 'done', 'waiting', 'done']);
  });

  it('its error comes in place of the wish to run again', async () => {
    const f = await fresh();
    await openMany(f, 4);
    const error = new Error('first');
    const { tried, ended } = await run(
      f,
      (wait, n) => (n === 1 ? fail(f, wait, error) : settle(f, wait)),
      { limit: 2 },
    );
    expect(tried).toHaveLength(2);
    expect(ended).toEqual({ error });
  });

  it.each([
    ['TenantBusyError', () => new TenantBusyError()],
    ['TenantNotFoundError', () => new TenantNotFoundError(newId())],
  ])('%s ends the run at once, also after another error', async (_name, make) => {
    const f = await fresh();
    const waits = await openMany(f, 5);
    const stop = make();
    const { tried, ended } = await run(f, (wait, n) => {
      if (n === 1) return fail(f, wait, new Error('first'));
      return n === 3 ? fail(f, wait, stop) : settle(f, wait);
    });
    expect(tried).toHaveLength(3);
    expect('error' in ended && ended.error).toBe(stop);
    expect(await statesOf(f, waits)).toEqual(['waiting', 'done', ...times(3, 'waiting')]);
  });

  it('any error once the signal is aborted ends the run at once', async () => {
    const f = await fresh();
    await openMany(f, 4);
    const stop = new AbortController();
    const late = new Error('late');
    const { tried, ended } = await run(
      f,
      (wait, n) => {
        if (n === 1) return fail(f, wait, new Error('first'));
        stop.abort();
        return fail(f, wait, late);
      },
      { signal: stop.signal },
    );
    expect(tried).toHaveLength(2);
    expect('error' in ended && ended.error).toBe(late);
  });

  it('its error is thrown also when an abort ends the run in a later attempt without an error', async () => {
    const f = await fresh();
    const waits = await openMany(f, 4);
    const stop = new AbortController();
    const error = new Error('first');
    const { tried, ended } = await run(
      f,
      (wait, n) => {
        if (n === 1) return fail(f, wait, error);
        stop.abort();
        return settle(f, wait);
      },
      { signal: stop.signal },
    );
    expect(tried).toHaveLength(2);
    expect('error' in ended && ended.error).toBe(error);
    expect(await statesOf(f, waits)).toEqual(['waiting', 'done', 'waiting', 'waiting']);
  });
});

describe('no lock and no transaction while an attempt runs', () => {
  it('another transaction locks and ends the wait of a running attempt without waiting', async () => {
    const f = await fresh();
    const [wait] = await openMany(f, 1);
    let reads = 0;
    // The run's own handle, counting the transactions it has open.
    const db: TenantDb = {
      tenantId: f.db.tenantId,
      read: async (fn) => {
        reads += 1;
        try {
          return await f.db.read(fn);
        } finally {
          reads -= 1;
        }
      },
    };
    let byOther = false;
    const outcomes: WaitOutcome[] = [];
    const { tried, ended } = await run({ ...f, db }, async (seen) => {
      expect(reads).toBe(0);
      byOther = await change(f.db, async (tx) => {
        await tx.query(`select set_config('lock_timeout', '250ms', true)`);
        expect(await lockWait(tx, seen)).toEqual(seen);
        return endWait(tx, seen.id, { state: 'done', issue: 'changed', now: RUN });
      });
      // The attempt itself then finds nothing to lock.
      outcomes.push(await settle(f, seen));
      return outcomes[0] as WaitOutcome;
    });
    expect(ended).toEqual({ result: undefined });
    expect(tried).toEqual([wait]);
    expect(byOther).toBe(true);
    expect(outcomes).toEqual([{ kind: 'left' }]);
    expect((await stored(f)).get(wait?.id as string)).toMatchObject({ last_issue: 'changed' });
  });

  it('two runs at once over the same waits settle each wait once', async () => {
    const f = await fresh();
    const waits = await openMany(f, 20);
    const settled: string[] = [];
    let arrived = 0;
    let bothHere: () => void = () => {};
    const both = new Promise<void>((resolve) => {
      bothHere = resolve;
    });
    // Neither run goes on before both have read the first wait, so at least that one is raced.
    const attempt = async (wait: TaxWait, n: number): Promise<WaitOutcome> => {
      if (n === 1) {
        arrived += 1;
        if (arrived === 2) bothHere();
        await both;
      }
      const outcome = await settle(f, wait);
      if (outcome.kind === 'settled') settled.push(wait.id);
      return outcome;
    };
    const runs = await Promise.all([run(f, attempt), run(f, attempt)]);
    expect(runs.map((r) => r.tried[0]?.id)).toEqual([waits[0]?.id, waits[0]?.id]);
    expect(runs.map((r) => r.ended)).toEqual(times(2, { result: undefined }));
    expect(settled.sort()).toEqual(idsOf(waits).sort());
    expect(await statesOf(f, waits)).toEqual(times(20, 'done'));
  });
});

describe('two tenants with due waits', () => {
  it('the run of one neither tries nor changes the waits of the other', async () => {
    const [a, b] = [await fresh(), await fresh()];
    const legalEntityId = newId();
    const documentId = newId();
    const both = { legalEntityId, documentId };
    const [ofA, ofB] = [
      await change(a.db, (tx) => open(tx, both)),
      await change(b.db, (tx) => open(tx, both)),
    ];
    const rowsOfB = await stored(b);
    const first = await run(a, (wait) => settle(a, wait));
    expect(first).toEqual({ tried: [ofA], ended: { result: undefined } });
    expect(await stored(b)).toEqual(rowsOfB);

    const rowsOfA = await stored(a);
    const second = await run(b, (wait) => settle(b, wait));
    expect(second).toEqual({ tried: [ofB], ended: { result: undefined } });
    expect(await stored(a)).toEqual(rowsOfA);
  });
});
