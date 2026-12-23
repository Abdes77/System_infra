// The rows of automatic posting (step T18AS06a, docs/design/part-18.md 3.2 and D16): one source has
// at most one row under repeats, races and a killed worker; a posted row never changes; the locks
// hold for one source, one document and one tenant only; the lists page without a gap or a repeat.
// Every write goes through `commitChange`, as the job's does. Each test makes its own tenants.
import {
  commitChange,
  getTenantDb,
  InvalidChangeError,
  type SqlRunner,
  type TenantDb,
  type TenantReadTx,
  type TenantWriteTx,
  type TestTenant,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import {
  countFailed,
  listPostings,
  lockDocument,
  lockSource,
  MAX_SOURCE_IDS,
  POSTINGS_PAGE,
  type PostingOutcome,
  type PostingRow,
  type PostingState,
  postingById,
  rowsOfDocument,
  savePosting,
  sourcesWithRow,
} from '../../../src/ledger/posting-rows.ts';

const actor = { userId: null, staffId: null, requestId: 'test.ledger.posting-rows' };
const tenants: TestTenant[] = [];

interface Fresh {
  t: TestTenant;
  db: TenantDb;
}

async function fresh(): Promise<Fresh> {
  const t = await createTestTenant();
  tenants.push(t);
  return { t, db: getTenantDb(t.tenantId) };
}

afterAll(async () => {
  for (const t of tenants) await purgeTenant(t.tenantId);
});

/** One write transaction, opened the only way there is. */
const write = <T>(db: TenantDb, apply: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange(db, {
    actor,
    action: 'test.ledger.posting',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.ledger.posting', payload: {} }],
  });

type Common = Pick<
  PostingOutcome,
  'id' | 'source' | 'sourceId' | 'documentId' | 'legalEntityId' | 'sourceDate' | 'updatedBy'
>;
const common = (over: Partial<Common> = {}): Common => ({
  id: newId(),
  source: 'invoice',
  sourceId: newId(),
  documentId: newId(),
  legalEntityId: newId(),
  sourceDate: '2026-03-31',
  updatedBy: null,
  ...over,
});
const outcomeOf = (state: PostingState, over: Partial<Common> = {}): PostingOutcome =>
  state === 'posted'
    ? { ...common(over), state, entryId: newId(), receivableBase: 125_00 }
    : { ...common(over), state, issue: state === 'failed' ? 'no_rate' : 'zero_total' };
const failed = (over: Partial<Common> = {}) => outcomeOf('failed', over);
const posted = (over: Partial<Common> = {}) => outcomeOf('posted', over);

const save = (db: TenantDb, before: PostingRow | null, next: PostingOutcome) =>
  write(db, (tx) => savePosting(tx, before, next));

/** Every row the tenant has, read past the module. */
const stored = (db: TenantDb) =>
  db.read((tx) =>
    tx.query<{ id: string; source_id: string; state: string; attempts: number }>(
      `select id::text as id, source_id::text as source_id, state, attempts
         from tenant.ledger_postings where tenant_id = $1::uuid order by id`,
      [tx.tenantId],
    ),
  );

const errorOf = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => 'no error was thrown',
    (e: unknown) => e,
  );

const pidOf = async (tx: Pick<TenantReadTx, 'query'>): Promise<number> => {
  const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
  return Number(row?.pid);
};

/**
 * From here on a wait for a lock ends the transaction after 1.5 seconds with 55P03, however slow the
 * machine is: only the wait itself is measured. What has to be free is taken within it.
 */
const refuseToWait = (tx: TenantWriteTx) =>
  tx.query(`select set_config('lock_timeout', '1500ms', true)`);
const LOCK_NOT_AVAILABLE = '55P03';

const observe = <T>(t: TestTenant, fn: (c: SqlRunner) => Promise<T>) =>
  withConn('client', t.target, fn);

/** Resolves once backend `pid` waits for a lock that backend `holder` has. */
const untilBlocked = (t: TestTenant, pid: number, holder: number) =>
  observe(t, async (c) => {
    const until = Date.now() + 4000;
    while (Date.now() < until) {
      const [row] = await c.query<{ blocked: boolean }>(
        'select $1::int = any(pg_blocking_pids($2::int)) as blocked',
        [holder, pid],
      );
      if (row?.blocked) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('the second transaction never waited for the first');
  });

function signal<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, no) => {
    resolve = ok;
    reject = no;
  });
  return { promise, resolve, reject };
}

/** A transaction that did `work` and stays open until `release`; `done` is its end. */
async function holding(db: TenantDb, work: (tx: TenantWriteTx) => Promise<unknown>) {
  const ready = signal<number>();
  const gate = signal();
  const done = write(db, async (tx) => {
    const pid = await pidOf(tx);
    await work(tx);
    ready.resolve(pid);
    await gate.promise;
  });
  done.catch(ready.reject);
  return { pid: await ready.promise, release: () => gate.resolve(), done };
}

describe('one row per source', () => {
  it('runs twice: the second transaction waits, then sees the row of the first', async () => {
    const { t, db } = await fresh();
    const next = posted();
    const first = await holding(db, async (tx) => {
      expect(await lockSource(tx, next.source, next.sourceId)).toBeNull();
      await savePosting(tx, null, next);
    });
    const secondPid = signal<number>();
    let sawBeforeRelease = false;
    let released = false;
    const second = write(db, async (tx) => {
      secondPid.resolve(await pidOf(tx));
      // In capitals it is the same source.
      const row = await lockSource(tx, next.source, next.sourceId.toUpperCase());
      sawBeforeRelease = !released;
      return row;
    });
    await untilBlocked(t, await secondPid.promise, first.pid);
    released = true;
    first.release();
    await first.done;
    expect(await second).toMatchObject({ id: next.id, state: 'posted', attempts: 1 });
    expect(sawBeforeRelease).toBe(false);
    expect(await stored(db)).toHaveLength(1);
  });

  it('20 at once leave one row, and one of them posts', async () => {
    const { db } = await fresh();
    const { id: _, ...source } = common();
    let posts = 0;
    const rows = await Promise.all(
      Array.from({ length: 20 }, () =>
        write(db, async (tx) => {
          const before = await lockSource(tx, source.source, source.sourceId);
          await lockDocument(tx, String(source.documentId));
          if (before?.state === 'posted') return before;
          posts += 1;
          return savePosting(tx, before, posted(source));
        }),
      ),
    );
    expect(posts).toBe(1);
    expect(new Set(rows.map((r) => `${r.id} ${r.entryId}`)).size).toBe(1);
    expect(await stored(db)).toEqual([
      { id: rows[0]?.id, source_id: source.sourceId, state: 'posted', attempts: 1 },
    ]);
  });

  it('refuses a second row to callers that took no lock, by the unique key', async () => {
    const { db } = await fresh();
    const { id: _, ...source } = common();
    const ends = await Promise.all(
      Array.from({ length: 5 }, () => errorOf(save(db, null, failed(source)))),
    );
    expect(ends.filter((e) => e === 'no error was thrown')).toHaveLength(1);
    expect(ends.filter((e) => e instanceof InvalidChangeError)).toHaveLength(4);
    expect(await stored(db)).toHaveLength(1);
    // The same id under another source is another row.
    await save(db, null, failed({ ...source, id: newId(), source: 'payment' }));
    expect(await stored(db)).toHaveLength(2);
  });

  it('killed half-way: no row is left and the next caller gets the locks at once', async () => {
    const { t, db } = await fresh();
    const next = posted();
    const documentId = String(next.documentId);
    const killed = await holding(db, async (tx) => {
      await lockSource(tx, next.source, next.sourceId);
      await lockDocument(tx, documentId);
      await savePosting(tx, null, next);
      expect((await postingById(tx, next.id))?.state).toBe('posted');
    });
    const failure = errorOf(killed.done);
    await observe(t, async (c) => {
      // The backend is inside its transaction, holds both locks and has written.
      const [is] = await c.query(
        `select a.state, a.backend_xid is not null as wrote,
                (select count(*)::int from pg_locks l where l.pid = a.pid and l.granted
                    and l.locktype = 'advisory' and l.mode = 'ExclusiveLock') as locks
           from pg_stat_activity a where a.pid = $1::int`,
        [killed.pid],
      );
      expect(is).toEqual({ state: 'idle in transaction', wrote: true, locks: 2 });
      // Answers true once the backend is gone.
      const [end] = await c.query('select pg_terminate_backend($1::int, 4000) as gone', [
        killed.pid,
      ]);
      expect(end).toEqual({ gone: true });
    });
    killed.release();
    expect(await failure).toBeInstanceOf(Error);
    expect(await stored(db)).toEqual([]);

    const { id: _, ...again } = next;
    const row = await write(db, async (tx) => {
      await refuseToWait(tx);
      expect(await lockSource(tx, next.source, next.sourceId)).toBeNull();
      await lockDocument(tx, documentId);
      return savePosting(tx, null, { ...again, id: newId() });
    });
    expect(row.attempts).toBe(1);
    expect(await stored(db)).toHaveLength(1);
  });
});

describe('the locks', () => {
  it('two documents do not wait for each other, one document does', async () => {
    const { db } = await fresh();
    const one = newId();
    const holder = await holding(db, (tx) => lockDocument(tx, one));
    const take = (documentId: string) =>
      write(db, async (tx) => {
        await refuseToWait(tx);
        await lockDocument(tx, documentId);
      });
    const [other, same] = await Promise.all([errorOf(take(newId())), errorOf(take(one))]);
    holder.release();
    await holder.done;
    expect(other).toBe('no error was thrown');
    expect(same).toMatchObject({ code: LOCK_NOT_AVAILABLE });
  });

  it('the same source and document in two tenants do not wait for each other', async () => {
    const a = await fresh();
    const b = await fresh();
    const next = posted();
    const work = async (tx: TenantWriteTx) => {
      expect(await lockSource(tx, next.source, next.sourceId)).toBeNull();
      await lockDocument(tx, String(next.documentId));
      return savePosting(tx, null, next);
    };
    const holder = await holding(a.db, work);
    const row = await errorOf(
      write(b.db, async (tx) => {
        await refuseToWait(tx);
        await work(tx);
      }),
    );
    holder.release();
    await holder.done;
    expect(row).toBe('no error was thrown');
    expect(await stored(a.db)).toEqual(await stored(b.db));
  });

  it('a source and a document of the same id are two locks', async () => {
    const { db } = await fresh();
    const id = newId();
    const holder = await holding(db, (tx) => lockSource(tx, 'invoice', id));
    const end = await errorOf(
      write(db, async (tx) => {
        await refuseToWait(tx);
        await lockSource(tx, 'payment', id);
        await lockDocument(tx, id);
      }),
    );
    holder.release();
    await holder.done;
    expect(end).toBe('no error was thrown');
  });
});

describe('the transitions', () => {
  const STATES = ['posted', 'failed', 'skipped'] as const;

  it.each(STATES)('none to %s writes the whole row with one attempt', async (state) => {
    const { db } = await fresh();
    const updatedBy = newId();
    const base = common({ updatedBy });
    const next: PostingOutcome =
      state === 'posted'
        ? { ...base, state, entryId: newId(), receivableBase: -Number.MAX_SAFE_INTEGER }
        : { ...base, state, issue: 'role_unmapped', detail: { role: 'receivable' } };
    const row = await save(db, null, next);
    expect(row).toEqual({
      ...base,
      state,
      entryId: next.state === 'posted' ? next.entryId : null,
      receivableBase: next.state === 'posted' ? -Number.MAX_SAFE_INTEGER : 0,
      issue: next.state === 'posted' ? '' : 'role_unmapped',
      detail: next.state === 'posted' ? {} : { role: 'receivable' },
      attempts: 1,
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
      updatedAt: row.createdAt,
    });
    expect(await db.read((tx) => postingById(tx, row.id))).toEqual(row);
  });

  it.each(
    (['failed', 'skipped'] as const).flatMap((from) => STATES.map((to) => [from, to] as const)),
  )('%s to %s updates the row, keeps its id and counts the attempt', async (from, to) => {
    const { db } = await fresh();
    const first = await save(db, null, {
      ...common(),
      state: from,
      issue: 'no_rate',
      detail: { from: 'USD' },
    });
    const { sourceId } = first;
    const next = outcomeOf(to, { sourceId, sourceDate: '2026-04-01', updatedBy: newId() });
    const row = await write(db, async (tx) =>
      savePosting(tx, await lockSource(tx, 'invoice', sourceId), next),
    );
    expect(row).toEqual({
      ...next,
      id: first.id,
      entryId: next.state === 'posted' ? next.entryId : null,
      receivableBase: next.state === 'posted' ? next.receivableBase : 0,
      issue: next.state === 'posted' ? '' : next.issue,
      detail: {},
      attempts: 2,
      createdAt: first.createdAt,
      updatedAt: row.updatedAt,
    });
    expect(row.updatedAt >= first.updatedAt).toBe(true);
    expect(await db.read((tx) => postingById(tx, first.id))).toEqual(row);
    expect(await stored(db)).toHaveLength(1);
  });

  it.each(STATES)('posted to %s is refused in code and by the SQL condition', async (to) => {
    const { db } = await fresh();
    const open = await save(db, null, failed());
    const { sourceId } = open;
    const row = await save(db, open, posted({ sourceId }));
    const next = outcomeOf(to, { sourceId });
    let statements = 0;
    const inCode = await errorOf(
      write(db, (tx) => {
        const query: TenantWriteTx['query'] = (text, params) => {
          statements += 1;
          return tx.query(text, params);
        };
        return savePosting({ ...tx, query }, row, next);
      }),
    );
    expect(inCode).toBeInstanceOf(InvalidChangeError);
    expect(statements).toBe(0);
    // The row became posted after `open` was read; then the same with the attempts of now, so that
    // only `state <> 'posted'` stands in the way.
    for (const stale of [open, { ...open, attempts: row.attempts }]) {
      expect(await errorOf(save(db, stale, next))).toBeInstanceOf(InvalidChangeError);
    }
    expect(await errorOf(save(db, null, next))).toBeInstanceOf(InvalidChangeError);
    expect(await db.read((tx) => postingById(tx, row.id))).toEqual(row);
  });

  it('a row posted by a transaction that is still open is not overwritten', async () => {
    const { t, db } = await fresh();
    const open = await save(db, null, failed());
    const { sourceId } = open;
    const next = posted({ sourceId });
    const holder = await holding(db, (tx) => savePosting(tx, open, next));
    const pid = signal<number>();
    // Without the lock of the source: the row's own lock and the condition decide.
    const late = errorOf(
      write(db, async (tx) => {
        pid.resolve(await pidOf(tx));
        return savePosting(tx, open, failed({ sourceId }));
      }),
    );
    await untilBlocked(t, await pid.promise, holder.pid);
    holder.release();
    await holder.done;
    expect(await late).toBeInstanceOf(InvalidChangeError);
    expect(await stored(db)).toEqual([
      { id: open.id, source_id: sourceId, state: 'posted', attempts: 2 },
    ]);
  });

  it('refuses a stale row, a row of another source and an amount that is no safe integer', async () => {
    const { db } = await fresh();
    const first = await save(db, null, failed());
    const { sourceId } = first;
    const second = await save(db, first, failed({ sourceId }));
    const bad: [PostingRow | null, PostingOutcome][] = [
      [first, posted({ sourceId })],
      [second, posted()],
      [second, posted({ sourceId, source: 'payment' })],
      [second, { ...common({ sourceId }), state: 'posted', entryId: newId(), receivableBase: 0.5 }],
      [null, { ...common(), state: 'posted', entryId: newId(), receivableBase: 2 ** 53 }],
    ];
    for (const [before, next] of bad) {
      expect(await errorOf(save(db, before, next))).toBeInstanceOf(InvalidChangeError);
    }
    expect(await stored(db)).toEqual([
      { id: first.id, source_id: sourceId, state: 'failed', attempts: 2 },
    ]);
  });

  it('the time of a row does not go back when its writer waited for the lock', async () => {
    const { t, db } = await fresh();
    const next = failed();
    const early = signal<number>();
    const go = signal();
    // Begins first, writes last.
    const late = write(db, async (tx) => {
      early.resolve(await pidOf(tx));
      await go.promise;
      const before = await lockSource(tx, next.source, next.sourceId);
      return { before, after: await savePosting(tx, before, failed({ sourceId: next.sourceId })) };
    });
    const pid = await early.promise;
    const holder = await holding(db, async (tx) => {
      await lockSource(tx, next.source, next.sourceId);
      await savePosting(tx, null, next);
    });
    go.resolve();
    await untilBlocked(t, pid, holder.pid);
    holder.release();
    await holder.done;
    const { before, after } = await late;
    expect(before?.id).toBe(next.id);
    expect(after.updatedAt >= String(before?.updatedAt)).toBe(true);
  });
});

describe('the reads', () => {
  it('a tenant sees none of the rows of another', async () => {
    const a = await fresh();
    const b = await fresh();
    const next = failed();
    const row = await save(a.db, null, next);
    const documentId = String(next.documentId);
    const q = { legalEntityId: String(next.legalEntityId), from: '2026-03-31', to: '2026-03-31' };
    const seenBy = (db: TenantDb) =>
      db.read(async (tx) => ({
        byId: await postingById(tx, row.id),
        ofDocument: await rowsOfDocument(tx, documentId),
        withRow: [...(await sourcesWithRow(tx, next.source, [next.sourceId]))],
        failed: await countFailed(tx, q),
      }));
    expect(await seenBy(a.db)).toEqual({
      byId: row,
      ofDocument: [row],
      withRow: [next.sourceId],
      failed: 1,
    });
    expect(await seenBy(b.db)).toEqual({ byId: null, ofDocument: [], withRow: [], failed: 0 });
    expect((await listPostings(a.db, { state: 'failed' })).rows).toEqual([row]);
    expect((await listPostings(b.db, { state: 'failed' })).rows).toEqual([]);
    expect(await write(b.db, (tx) => lockSource(tx, next.source, next.sourceId))).toBeNull();
    expect(await errorOf(save(b.db, row, posted({ sourceId: next.sourceId })))).toBeInstanceOf(
      InvalidChangeError,
    );
    expect(await stored(a.db)).toMatchObject([{ state: 'failed', attempts: 1 }]);
  });

  it('rowsOfDocument answers every source of the document, in the order they were made', async () => {
    const { db } = await fresh();
    const documentId = newId();
    const made = await write(db, async (tx) => {
      await savePosting(tx, null, posted());
      return [
        await savePosting(tx, null, posted({ documentId })),
        await savePosting(tx, null, failed({ documentId, source: 'payment' })),
        await savePosting(tx, null, outcomeOf('skipped', { documentId, source: 'payment' })),
      ];
    });
    expect(await db.read((tx) => rowsOfDocument(tx, documentId))).toEqual(made);
  });

  it('sourcesWithRow takes 500 ids and refuses 501', async () => {
    const { db } = await fresh();
    const ids = Array.from({ length: MAX_SOURCE_IDS }, () => newId());
    expect(ids).toHaveLength(500);
    const [one, two, three] = ids as [string, string, string];
    await write(db, async (tx) => {
      await savePosting(tx, null, posted({ sourceId: one }));
      await savePosting(tx, null, failed({ sourceId: two }));
      await savePosting(tx, null, outcomeOf('skipped', { sourceId: ids[499] as string }));
      await savePosting(tx, null, posted({ sourceId: three, source: 'payment' }));
    });
    const found = (list: string[]) => db.read((tx) => sourcesWithRow(tx, 'invoice', list));
    expect(await found(ids)).toEqual(new Set([one, two, ids[499]]));
    expect(await found([])).toEqual(new Set());
    expect(await errorOf(found([...ids, newId()]))).toBeInstanceOf(RangeError);
  });

  it('countFailed counts by the day of the source, both days included', async () => {
    const { db } = await fresh();
    const legalEntityId = newId();
    await write(db, async (tx) => {
      for (const sourceDate of [
        '2020-01-31',
        '2020-02-01',
        '2020-02-15',
        '2020-02-29',
        '2020-03-01',
      ])
        await savePosting(tx, null, failed({ legalEntityId, sourceDate }));
      await savePosting(tx, null, failed({ legalEntityId, sourceDate: null }));
      await savePosting(tx, null, failed({ sourceDate: '2020-02-10' }));
      await savePosting(tx, null, posted({ legalEntityId, sourceDate: '2020-02-10' }));
      await savePosting(
        tx,
        null,
        outcomeOf('skipped', { legalEntityId, sourceDate: '2020-02-10' }),
      );
    });
    const count = (from: string, to: string) =>
      db.read((tx) => countFailed(tx, { legalEntityId, from, to }));
    expect(await count('2020-02-01', '2020-02-29')).toBe(3);
    expect(await count('2020-02-29', '2020-02-29')).toBe(1);
    // All of them were written today.
    const today = new Date().toISOString().slice(0, 10);
    expect(await count(today, '2099-12-31')).toBe(0);
  });
});

describe('the paged list', () => {
  /** Every page from `cursor` on. */
  async function walk(db: TenantDb, state: PostingState, cursor?: string) {
    const pages: PostingRow[][] = [];
    let at = cursor;
    do {
      const page = await listPostings(db, { state, ...(at === undefined ? {} : { cursor: at }) });
      pages.push(page.rows);
      at = page.nextCursor ?? undefined;
    } while (at !== undefined && pages.length < 20);
    return pages;
  }

  /**
   * 120 failed rows in groups of 40 with one `updated_at` each, a microsecond apart; ordered as the
   * list must be. The ids are given out crosswise, so their order is not the order of the times.
   */
  async function seed120(db: TenantDb): Promise<string[]> {
    const ids = Array.from({ length: 120 }, () => newId());
    await write(db, async (tx) => {
      for (const id of ids) await savePosting(tx, null, failed({ id }));
      for (let group = 0; group < 3; group += 1) {
        await tx.query(
          `update tenant.ledger_postings
              set updated_at = ('2026-01-01T00:00:00.00000' || $3::text || 'Z')::text::timestamptz
            where tenant_id = $1::uuid and id = any($2::uuid[])`,
          [tx.tenantId, ids.filter((_, i) => i % 3 === group), String(3 - group)],
        );
      }
    });
    return [2, 1, 0].flatMap((group) => ids.filter((_, i) => i % 3 === group));
  }

  it('gives 120 failed rows of equal times once each, oldest first', async () => {
    const { db } = await fresh();
    const order = await seed120(db);
    const pages = await walk(db, 'failed');
    expect(pages.map((p) => p.length)).toEqual([POSTINGS_PAGE, 50, 20]);
    expect(pages.flat().map((r) => r.id)).toEqual(order);
    expect(await walk(db, 'skipped')).toEqual([[]]);
  });

  it('is not broken by rows saved between two pages', async () => {
    const { db } = await fresh();
    const order = await seed120(db);
    const first = await listPostings(db, { state: 'failed' });
    const row = async (i: number) =>
      (await db.read((tx) => postingById(tx, order[i] as string))) as PostingRow;
    const retry = async (i: number, state: PostingState) => {
      const before = await row(i);
      return save(db, before, outcomeOf(state, { sourceId: before.sourceId }));
    };
    const added = await save(db, null, failed());
    await retry(49, 'posted'); // the row the cursor names
    await retry(3, 'failed'); // of the first page: failed again, so it is the newest
    await retry(60, 'posted'); // of the second page
    await retry(110, 'skipped'); // of the third
    const rest = (await walk(db, 'failed', String(first.nextCursor))).flat().map((r) => r.id);
    expect(rest).toEqual([
      ...order.slice(50).filter((id) => id !== order[60] && id !== order[110]),
      added.id,
      order[3],
    ]);
  });

  it('gives the posted rows newest first, and the rows of one entity alone', async () => {
    const { db } = await fresh();
    const legalEntityId = newId();
    const ids = Array.from({ length: 60 }, () => newId());
    await write(db, async (tx) => {
      for (const [i, id] of ids.entries()) {
        await savePosting(tx, null, posted({ id, ...(i % 2 === 0 ? { legalEntityId } : {}) }));
      }
      await savePosting(tx, null, failed({ legalEntityId }));
    });
    const newest = ids.toReversed();
    const pages = await walk(db, 'posted');
    expect(pages.map((p) => p.length)).toEqual([50, 10]);
    expect(pages.flat().map((r) => r.id)).toEqual(newest);
    const ofEntity = await listPostings(db, { state: 'posted', legalEntityId });
    expect(ofEntity.rows.map((r) => r.id)).toEqual(newest.filter((_, i) => i % 2 === 1));
    expect(ofEntity.nextCursor).toBeNull();
    expect((await listPostings(db, { state: 'failed', legalEntityId })).rows).toHaveLength(1);
    expect((await listPostings(db, { state: 'failed', legalEntityId: newId() })).rows).toEqual([]);
  });

  it('refuses a cursor that does not parse or is of another state', async () => {
    const { db } = await fresh();
    await write(db, async (tx) => {
      for (let i = 0; i < 51; i += 1) {
        await savePosting(tx, null, failed());
        await savePosting(tx, null, posted());
      }
    });
    const cursorOf = async (state: PostingState) =>
      String((await listPostings(db, { state })).nextCursor);
    const ofFailed = await cursorOf('failed');
    const ofPosted = await cursorOf('posted');
    const text = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const at = '2026-01-01T00:00:00.000001Z';
    const id = newId();
    // The form the server writes, so what follows is refused for the one thing that is wrong.
    expect(
      (await listPostings(db, { state: 'failed', cursor: text(['failed', at, id]) })).rows,
    ).toHaveLength(50);
    const bad: [PostingState, string][] = [
      ['failed', ''],
      ['failed', 'x'],
      ['failed', '%%%'],
      ['failed', `${ofFailed}=`],
      ['failed', `${ofFailed} `],
      ['failed', ofPosted],
      ['skipped', ofFailed],
      ['posted', ofFailed],
      ['failed', text(null)],
      ['failed', text({ state: 'failed', at, id })],
      ['failed', text(['failed', at])],
      ['failed', text(['failed', at, id, 1])],
      ['failed', text(['failed', null, id])],
      ['failed', text(['failed', '2026-02-30T00:00:00.000001Z', id])],
      ['failed', text(['failed', '0000-01-01T00:00:00.000001Z', id])],
      ['failed', text(['failed', 'infinity', id])],
      ['failed', text(['failed', at, 'x'])],
      ['failed', text(['failed', at, id.toUpperCase()])],
      ['posted', text(['posted', at, id])],
      ['posted', text(['posted', null, `${id}\u0000`])],
    ];
    for (const [state, cursor] of bad) {
      const e = await errorOf(listPostings(db, { state, cursor }));
      expect(e, `${state} ${cursor}`).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).issues).toEqual([{ path: 'cursor', code: 'invalid_cursor' }]);
    }
  });

  it('reads the failed list of 5,000 posted and 50 failed rows from the partial index', async () => {
    const { t, db } = await fresh();
    await write(db, (tx) =>
      tx.query(
        `insert into tenant.ledger_postings
           (tenant_id, id, source, source_id, state, entry_id, attempts, updated_at)
         select $1::uuid, gen_random_uuid(), 'invoice', gen_random_uuid(),
                case when n <= 50 then 'failed' else 'posted' end,
                case when n > 50 then gen_random_uuid() end, 1, now() - n * interval '1 minute'
           from generate_series(1, 5050) n`,
        [tx.tenantId],
      ),
    );
    await withConn('migrator', t.target, (c) => c.query('analyze tenant.ledger_postings'));
    /**
     * The plans of the statement `listPostings` sends: for the values it sends, and the generic one
     * of a prepared statement, which only finds a partial index whose condition is written out. No
     * sequential scan: 5,000 rows are so few pages that the rows of other tests, which share the
     * table, decide whether it is cheaper. The choice left is this index or the primary key.
     */
    const plansOf = async (q: Parameters<typeof listPostings>[1]) => {
      const plans: string[] = [];
      await listPostings(
        {
          tenantId: db.tenantId,
          read: (fn) =>
            db.read((tx) => {
              const query: TenantReadTx['query'] = async (text, params) => {
                await tx.query(`select set_config('enable_seqscan', 'off', true)`);
                plans.push(JSON.stringify(await tx.query(`explain (format json) ${text}`, params)));
                await tx.query(`select set_config('plan_cache_mode', 'force_generic_plan', true)`);
                await tx.query(`prepare list_postings as ${text}`);
                const nulls = (params ?? []).map(() => 'null').join(', ');
                plans.push(
                  JSON.stringify(
                    await tx.query(`explain (format json) execute list_postings (${nulls})`),
                  ),
                );
                // The pool keeps the connection, and with it the prepared statement.
                await tx.query('deallocate list_postings');
                return tx.query(text, params);
              };
              return fn({ ...tx, query });
            }),
        },
        q,
      );
      return plans;
    };
    const cursor = Buffer.from(
      JSON.stringify(['failed', '2026-01-01T00:00:00.000001Z', newId()]),
    ).toString('base64url');
    for (const q of [{ state: 'failed' }, { state: 'failed', cursor }] as const) {
      const plans = await plansOf(q);
      expect(plans).toHaveLength(2);
      for (const plan of plans) {
        expect(plan).toContain('"Index Name":"ledger_postings_state_idx"');
      }
    }
    expect((await listPostings(db, { state: 'failed' })).rows).toHaveLength(50);
  });
});
