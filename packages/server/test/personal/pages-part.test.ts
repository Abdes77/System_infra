// The part `pages` of the personal layer (TUP3S02): what the start of the app gets of a user's own
// pages, their removal one at a time, and forgetting them all. The statements stand in
// `packages/server/src/personal/pages.ts`; the parts that run here are the product's.
import { PERSONAL_LIMITS } from '@erp/config';
import {
  type Actor,
  commitChange,
  getTenantDb,
  markPersonal,
  OUTBOX_SOURCE,
  ownColumns,
  personalUser,
  type SqlRunner,
  type TenantReadTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { pollUntil, withConn } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { forgetPersonal, forgetPersonalIn } from '../../src/personal/forget.ts';
import { loadPersonal } from '../../src/personal/load.ts';
import { forgetPages, ownPages, removeOwnPage } from '../../src/personal/pages.ts';
import { pagesPart } from '../../src/personal/parts/pages.ts';
import { PERSONAL_PARTS } from '../../src/personal/parts.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { rowsOf } from '../notifications/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { countStatements } from '../support/statements.ts';
import { createPersonalWorld, mark, type PersonalWorld } from './support.ts';
import {
  auditOf,
  didOf,
  eventsOf,
  feedOf,
  hasRow,
  type SweepTenant,
  sweepTenant,
} from './sweep-support.ts';

afterEach(() => usePersonalSwitch(null));
afterAll(removeSupportStaff);

type At = Pick<SweepTenant, 'tenantId' | 'db'>;
const actorOf = (userId: string): Actor => ({ userId, staffId: null, requestId: 'pages-tests' });
/** What stands on every page of these tests, and must be nowhere else. */
const ON_IT = 'what stands on the page';

interface Seed {
  id?: string;
  title?: string;
  position?: number;
  version?: number;
}
/**
 * New pages of `userId`, written as a change of the part writes them: the mark and its lock first.
 * Their audit rows have an action of the test's own. Answers their ids.
 */
async function writePages(t: At, userId: string, pages: readonly Seed[]): Promise<string[]> {
  const who = personalUser(t.tenantId, userId);
  const own = ownColumns('personal_pages', who);
  return commitChange(t.db, {
    actor: actorOf(userId),
    action: 'test.seed',
    object: { kind: 'test', id: 'seed' },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await markPersonal(tx, who, 'pages', true);
      const ids: string[] = [];
      for (const [i, { id = newId(), title = `page ${i}`, ...page }] of pages.entries()) {
        await tx.query(
          `insert into tenant.personal_pages
             (${own.columns}, id, title, screen, position, version, command_id)
           values (${own.values}, $3::uuid, $4, $5::jsonb, $6, $7, $8::uuid)`,
          [
            ...own.params,
            id,
            title,
            JSON.stringify({ text: ON_IT }),
            page.position ?? i,
            page.version ?? 1,
            newId(),
          ],
        );
        ids.push(id);
      }
      return ids;
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.seeded', payload: {} }],
  });
}
const blank = (count: number): Seed[] => Array.from({ length: count }, () => ({}));
const remove = (t: At, userId: string, id: string) =>
  removeOwnPage(t.db, actorOf(userId), personalUser(t.tenantId, userId), id);

/** The ids of every page of the tenant by user, read past the product. */
async function pagesOf(t: At): Promise<Record<string, string[]>> {
  const rows = await rowsOf<{ user_id: string; id: string }>(
    t.tenantId,
    'select user_id, id from tenant.personal_pages where tenant_id = $1::uuid order by position, id',
    [t.tenantId],
  );
  const out: Record<string, string[]> = {};
  for (const { user_id, id } of rows) out[user_id] = [...(out[user_id] ?? []), id];
  return out;
}
/** The mark `has_pages` of the user; null without a row. */
async function marked(t: At, userId: string): Promise<boolean | null> {
  const [row] = await rowsOf<{ has_pages: boolean }>(
    t.tenantId,
    `select has_pages from tenant.personal_users
      where tenant_id = $1::uuid and user_id = $2::uuid`,
    [t.tenantId, userId],
  );
  return row?.has_pages ?? null;
}
/** The events of a user's own changes. */
const changesOf = (t: At) =>
  rowsOf<{ payload: unknown }>(
    t.tenantId,
    `select o.payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.topic = 'personal.changed'`,
    [t.tenantId],
  );

/** One statement of the tenant on a connection of its own: its rows, or the SQLSTATE. */
const elsewhere = (t: At, text: string, params: readonly unknown[]) =>
  withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    try {
      return await c.query(text, params);
    } catch (error) {
      return String((error as { code?: unknown }).code);
    } finally {
      await c.query('rollback');
    }
  });

/**
 * Runs `hold` in an open transaction, starts `run`, waits until that waits for the transaction,
 * asks `look`, and lets the transaction end as committed. Answers what `run` came to.
 */
async function whileHeld<T>(
  t: At,
  hold: (c: SqlRunner) => Promise<unknown>,
  run: () => Promise<T>,
  look: () => Promise<void> = async () => {},
): Promise<PromiseSettledResult<T>> {
  let running: Promise<PromiseSettledResult<T>> | undefined;
  let ended = false;
  await withConn('client', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await hold(c);
      const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      running = Promise.allSettled([run()]).then(([result]) => {
        ended = true;
        return result as PromiseSettledResult<T>;
      });
      // From a connection without a transaction: inside one `pg_stat_activity` stays as it was.
      await withConn('client', 'tenant', (other) =>
        pollUntil(async () => {
          if (ended) return true;
          const waiting = await other.query(
            'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
            [me?.pid],
          );
          return waiting.length > 0;
        }),
      );
      expect(ended, 'it waits for the transaction').toBe(false);
      await look();
    } finally {
      await c.query('commit');
    }
  });
  return running as Promise<PromiseSettledResult<T>>;
}

describe('the start of the app', () => {
  it('pages part: load answers id, title and position in the order of the menu, by one statement that never names the screen', async () => {
    const t = await sweepTenant();
    const [low, high] = [newId(), newId()].sort() as [string, string];
    const [last] = await writePages(t, t.member, [
      { title: 'last', position: 7 },
      { id: high, title: 'same place, higher id', position: 2 },
      { id: low, title: 'same place, lower id', position: 2 },
    ]);
    const sent: string[] = [];
    const loaded = await t.db.read((tx) => {
      const counted: TenantReadTx = {
        ...tx,
        query: (text, params) => {
          sent.push(text);
          return tx.query(text, params);
        },
      };
      return ownPages(counted, personalUser(t.tenantId, t.member));
    });
    expect(loaded).toEqual([
      { id: low, title: 'same place, lower id', position: 2 },
      { id: high, title: 'same place, higher id', position: 2 },
      { id: last, title: 'last', position: 7 },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).not.toMatch(/screen|\*/);
  });

  it("pages part: a colleague's pages and another tenant's are not there", async () => {
    const [t, other] = [await sweepTenant(), await sweepTenant()];
    const colleague = newId();
    const [mine] = await writePages(t, t.member, [{ title: 'mine' }]);
    await writePages(t, colleague, [{ title: 'theirs' }]);
    // The same person in another workspace.
    const [there] = await writePages(other, t.member, [{ title: 'elsewhere' }]);
    const load = (at: At, userId: string) =>
      at.db.read((tx) => ownPages(tx, personalUser(at.tenantId, userId)));
    expect(await load(t, t.member)).toEqual([{ id: mine, title: 'mine', position: 0 }]);
    expect(await load(other, t.member)).toEqual([{ id: there, title: 'elsewhere', position: 0 }]);
    expect(await load(t, newId())).toEqual([]);
  });

  it('pages part: own names the ids and nothing else, and the part has no sweep', () => {
    expect(PERSONAL_PARTS).toContain(pagesPart);
    const [a, b] = [newId(), newId()];
    const loaded = [
      { id: a, title: 'one', position: 0 },
      { id: b, title: 'two', position: 1 },
    ];
    expect(pagesPart.own?.(loaded)).toEqual({ pages: [{ id: a }, { id: b }] });
    expect(pagesPart.own?.([])).toEqual({ pages: [] });
    expect([pagesPart.key, pagesPart.feature, pagesPart.sweep]).toEqual([
      'pages',
      'personal.pages',
      undefined,
    ]);
  });

  describe('of the product', () => {
    let w: PersonalWorld;
    beforeAll(async () => {
      w = await createPersonalWorld();
    }, 240_000);

    it('pages part: the start of the app names them, with one statement more for a user with the mark and none for others', async () => {
      const { owner, colleague } = w;
      const t = { tenantId: owner.tenantId, db: getTenantDb(owner.tenantId) };
      const [first, second] = await writePages(t, owner.userId, [
        { title: 'one' },
        { title: 'two' },
      ]);
      const pages = [
        { id: first, title: 'one', position: 0 },
        { id: second, title: 'two', position: 1 },
      ];
      const ctx = await w.contextOf(owner);
      /** What the loader answers of the pages, and by how many statements. */
      const start = async () => {
        let answer: Awaited<ReturnType<typeof loadPersonal>>;
        const statements = await countStatements(async () => {
          answer = await loadPersonal(ctx, ctx.config);
        });
        return { pages: answer?.pages, statements };
      };
      // Once before, so that the settings are known to every counted start.
      await start();
      const withMark = await start();
      expect(withMark.pages).toEqual(pages);
      await mark(t.db, owner.userId, { pages: false });
      const without = await start();
      expect(without.pages).toEqual([]);
      expect(withMark.statements - without.statements).toBe(1);
      await mark(t.db, owner.userId, { pages: true });

      // Over HTTP: the owner gets them without what is on them, the next desk gets nothing.
      const { data } = await w.call(owner, 'config.resolved');
      expect((data as { personal: { pages: unknown } }).personal.pages).toEqual(pages);
      expect(JSON.stringify(data)).not.toContain(ON_IT);
      const next = JSON.stringify((await w.call(colleague, 'config.resolved')).data);
      expect(next).not.toContain(first);
      expect(next).not.toContain(second);
    }, 60_000);
  });
});

describe('removing a page', () => {
  it('pages part: a removal that is not the last keeps the mark, the last one takes it off', async () => {
    const t = await sweepTenant();
    const [a, b] = (await writePages(t, t.member, blank(2))) as [string, string];
    await remove(t, t.member, a);
    expect(await pagesOf(t)).toEqual({ [t.member]: [b] });
    expect(await marked(t, t.member)).toBe(true);
    await remove(t, t.member, b);
    expect(await pagesOf(t)).toEqual({});
    // The row stays, for the sweep.
    expect(await marked(t, t.member)).toBe(false);
  });

  it('pages part: a removal leaves the last version in the audit row and one event for the user, and nothing of the page', async () => {
    const t = await sweepTenant();
    const logged = (['log', 'info', 'warn', 'error'] as const).map((name) =>
      vi.spyOn(console, name).mockImplementation(() => {}),
    );
    const title = 'a title nobody else reads';
    const [id] = (await writePages(t, t.member, [{ title, version: 7 }])) as [string];
    let lines = '';
    try {
      await remove(t, t.member, id);
      lines = JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
    } finally {
      for (const spy of logged) spy.mockRestore();
    }
    const [audit, events, feed] = [await auditOf(t), await changesOf(t), await feedOf(t)];
    expect(audit).toEqual([
      {
        object_kind: 'personal',
        object_id: t.member,
        detail: { version: 7 },
        actor_user_id: t.member,
        actor_staff_id: null,
        request_id: 'pages-tests',
      },
    ]);
    expect(events).toEqual([{ payload: { userId: t.member } }]);
    expect(feed).toEqual([{ subject: 'personal', user_id: t.member }]);
    for (const text of [JSON.stringify([audit, events, feed]), lines]) {
      for (const word of [id, title, ON_IT]) expect(text).not.toContain(word);
    }
  });

  it("pages part: an unknown page, a colleague's and another tenant's are the same: not found, and nothing written", async () => {
    const [t, other] = [await sweepTenant(), await sweepTenant()];
    const [colleague, nobody] = [newId(), newId()];
    const [mine] = (await writePages(t, t.member, blank(1))) as [string];
    const [theirs] = (await writePages(t, colleague, blank(1))) as [string];
    const [there] = (await writePages(other, t.member, blank(1))) as [string];
    const errors: unknown[] = [];
    for (const id of [newId(), theirs, there]) {
      errors.push(await remove(t, t.member, id).catch((e: unknown) => e));
    }
    // Somebody without a row of the layer gets none by asking.
    errors.push(await remove(t, nobody, mine).catch((e: unknown) => e));
    for (const error of errors) {
      expect(error).toBeInstanceOf(NotFoundError);
      expect((error as Error).message).toBe((errors[0] as Error).message);
    }
    expect(await pagesOf(t)).toEqual({ [t.member]: [mine], [colleague]: [theirs] });
    expect(await pagesOf(other)).toEqual({ [t.member]: [there] });
    expect([await marked(t, t.member), await marked(t, nobody)]).toEqual([true, null]);
    expect([await auditOf(t), await changesOf(t), await feedOf(t)]).toEqual([[], [], []]);
  });

  it("pages part: a removal takes the lock of the user's row before it touches the page", async () => {
    const t = await sweepTenant();
    const [id] = (await writePages(t, t.member, blank(1))) as [string];
    const result = await whileHeld(
      t,
      (c) =>
        c.query('select 1 from tenant.personal_users where user_id = $1::uuid for update', [
          t.member,
        ]),
      () => remove(t, t.member, id),
      async () => {
        // It waits, and the page is still free for whoever holds the user's row.
        const free = await elsewhere(
          t,
          'select id from tenant.personal_pages where id = $1::uuid for update nowait',
          [id],
        );
        expect(free).toEqual([{ id }]);
      },
    );
    expect(result.status).toBe('fulfilled');
    expect(await pagesOf(t)).toEqual({});
  });
});

describe('forgetting', () => {
  it('pages part: forgetting takes all 30 pages, those written meanwhile too, and none of a colleague', async () => {
    const t = await sweepTenant();
    const colleague = newId();
    await writePages(t, t.member, blank(30));
    const theirs = await writePages(t, colleague, blank(2));
    const counts: { read: number; deleted: number }[] = [];
    let seams = 0;
    await forgetPersonal(t.tenantId, t.member, {
      parts: PERSONAL_PARTS.map((part) =>
        part !== pagesPart
          ? part
          : {
              ...part,
              forget: async (tx, who) => {
                const count = await part.forget(tx, who);
                // Committed while the first batch is open, which has read already.
                if (counts.push(count) === 1) await writePages(t, t.member, blank(1));
                return count;
              },
            },
      ),
      beforeLast: async () => {
        seams += 1;
        if (seams === 1) await writePages(t, t.member, blank(1));
      },
    });
    // The 30, the one of the first seam, nothing; the one of the second, nothing, nothing.
    expect(counts.map(({ read }) => read)).toEqual([30, 1, 0, 1, 0, 0]);
    for (const { read, deleted } of counts) expect(deleted).toBe(read);
    expect(await pagesOf(t)).toEqual({ [colleague]: theirs });
    expect([await hasRow(t, t.member), await marked(t, colleague)]).toEqual([false, true]);
    // Six batches, none of which says of whom, of what or how many.
    expect(await didOf(t)).toEqual(Array(6).fill('forget'));
    expect(await eventsOf(t)).toHaveLength(6);
    expect(await feedOf(t)).toEqual([]);
  });

  it('pages part: one batch takes no more rows than `PERSONAL_LIMITS.batchRows`', async () => {
    const t = await sweepTenant();
    const { batchRows } = PERSONAL_LIMITS;
    await writePages(t, t.member, blank(batchRows + 1));
    const batch = () =>
      commitChange(t.db, {
        actor: actorOf(t.member),
        action: 'test.forget',
        object: { kind: 'test', id: 'forget' },
        authorize: async () => {},
        validate: async () => {},
        apply: (tx) => forgetPages(tx, personalUser(t.tenantId, t.member)),
        audit: () => ({}),
        events: () => [{ topic: 'test.forgotten', payload: {} }],
      });
    expect(await batch()).toEqual({ read: batchRows, deleted: batchRows });
    expect(await batch()).toEqual({ read: 1, deleted: 1 });
    expect(await batch()).toEqual({ read: 0, deleted: 0 });
  }, 60_000);

  it('pages part: a page that is removed while a batch reads is not counted as one it lost', async () => {
    const t = await sweepTenant();
    const ids = await writePages(t, t.member, blank(3));
    const forgetting = await whileHeld(
      t,
      (c) => c.query('delete from tenant.personal_pages where id = $1::uuid', [ids[1]]),
      () =>
        commitChange(t.db, {
          actor: actorOf(t.member),
          action: 'test.forget',
          object: { kind: 'test', id: 'forget' },
          authorize: async () => {},
          validate: async () => {},
          apply: (tx) => forgetPages(tx, personalUser(t.tenantId, t.member)),
          audit: () => ({}),
          events: () => [{ topic: 'test.forgotten', payload: {} }],
        }),
    );
    expect(forgetting).toEqual({ status: 'fulfilled', value: { read: 2, deleted: 2 } });
    expect(await pagesOf(t)).toEqual({});
  });

  it('pages part: a batch locks the pages in the order of their ids', async () => {
    const t = await sweepTenant();
    // Written against that order, and placed against it too.
    const ids = Array.from({ length: 4 }, () => newId()).sort();
    const [lowest, ...others] = ids as [string, ...string[]];
    await writePages(
      t,
      t.member,
      [...ids].reverse().map((id) => ({ id })),
    );
    const result = await whileHeld(
      t,
      (c) =>
        c.query('select 1 from tenant.personal_pages where id = $1::uuid for update', [lowest]),
      () => forgetPersonal(t.tenantId, t.member),
      async () => {
        const free = await elsewhere(
          t,
          `select id from tenant.personal_pages where id = any($1::uuid[])
            order by id for update nowait`,
          [others],
        );
        expect(free).toEqual(others.map((id) => ({ id })));
      },
    );
    expect(result.status).toBe('fulfilled');
    expect(await pagesOf(t)).toEqual({});
  });

  it('pages part: a removal and forgetting at the same moment, 20 rounds: no deadlock, and nothing is left', async () => {
    const t = await sweepTenant();
    for (let round = 0; round < 20; round++) {
      const ids = await writePages(t, t.member, blank(3));
      // Every other round in one transaction that holds the user's row from its start, as the
      // erasures of a restore do; else in batches, as the sweep.
      const forgetting = () =>
        round % 2 === 0
          ? forgetPersonal(t.tenantId, t.member)
          : commitChange(t.db, {
              actor: actorOf(t.member),
              action: 'test.swap',
              object: { kind: 'test', id: 'swap' },
              authorize: async () => {},
              validate: async () => {},
              apply: (tx) => forgetPersonalIn(tx, { tenantId: t.tenantId, userId: t.member }),
              audit: () => ({}),
              events: () => [{ topic: 'test.swapped', payload: {} }],
            });
      const [forgot, ...removed] = await Promise.allSettled([
        forgetting(),
        ...ids.map((id) => remove(t, t.member, id)),
      ]);
      expect(forgot, `round ${round}`).toMatchObject({ status: 'fulfilled' });
      for (const result of removed) {
        // Whoever came second finds no page; that is the only way to fail.
        if (result.status === 'rejected') {
          expect(result.reason, `round ${round}`).toBeInstanceOf(NotFoundError);
        }
      }
      expect(await pagesOf(t), `round ${round}`).toEqual({});
      expect(await marked(t, t.member), `round ${round}`).not.toBe(true);
    }
  }, 60_000);
});
