// `forgetPersonal` and `forgetPersonalIn` (autobuild/SPEC.md Q47.10): everything of one user goes, in
// batches, whatever is written meanwhile, and nothing of anybody else.
import { commitChange, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { describe, expect, it, vi } from 'vitest';
import { hostingRefusal } from '../../src/middleware/hosting.ts';
import {
  type ForgetOptions,
  forgetBatches,
  forgetPersonal,
  forgetPersonalIn,
} from '../../src/personal/forget.ts';
import { forgetUser } from '../../src/personal/makers.ts';
import type { PersonalPartEntry } from '../../src/personal/parts.ts';
import { setHosting } from '../hosting/support.ts';
import {
  auditOf,
  didOf,
  emptyPart,
  eventsOf,
  feedOf,
  hasRow,
  leaver,
  type SweepTenant,
  stateOf,
  sweepTenant,
  thingsPart,
  writeThings,
} from './sweep-support.ts';

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const five = ['a', 'b', 'c', 'd', 'e'];
/** A user with five things, and the parts of the test: three batches of two, one and nothing. */
async function world(over: Partial<PersonalPartEntry> = {}) {
  const t = await sweepTenant();
  const user = await leaver(t, { things: five });
  const parts = [emptyPart('pages'), thingsPart(2, over)];
  const forget = (options: ForgetOptions = {}) =>
    forgetPersonal(t.tenantId, user, { parts, ...options });
  return { t, user, parts, forget };
}

/** A change of a caller, in whose transaction the forgetting runs. */
const callersChange = <T>(t: SweepTenant, apply: (tx: TenantWriteTx) => Promise<T>) =>
  commitChange(t.db, {
    actor: { userId: null, staffId: null, requestId: 'forget-tests' },
    action: 'test.swap',
    object: { kind: 'test', id: 'swap' },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'test.swapped', payload: {} }],
  });

describe('forgetPersonal', () => {
  it('forget: every row of the user in batches, and none of a colleague', async () => {
    const { t, user, forget } = await world();
    const colleague = await leaver(t, { things: ['theirs', 'theirs too'] });
    const before = await stateOf(t);
    expect(before[user]?.things).toEqual(five);
    await forget();
    expect(await stateOf(t)).toEqual({ [colleague]: before[colleague] });
    // Two, two, one, nothing left, the last one.
    expect(await didOf(t)).toEqual(Array(5).fill('forget'));
  });

  it("forget: the log says that an erasure forgot, not whom or how many, and no event has the user's id", async () => {
    const logged = ['log', 'info', 'warn', 'error'].map((name) =>
      vi.spyOn(console, name as 'log').mockImplementation(() => {}),
    );
    const { t, user, forget } = await world();
    try {
      await forget();
      const lines = JSON.stringify(logged.flatMap((spy) => spy.mock.calls));
      expect(lines).not.toContain(user);
    } finally {
      for (const spy of logged) spy.mockRestore();
    }
    const rows = await auditOf(t);
    for (const row of rows) {
      expect(row).toEqual({
        object_kind: 'personal',
        object_id: 'erasure',
        detail: { did: 'forget' },
        actor_user_id: null,
        actor_staff_id: null,
        request_id: 'personal',
      });
    }
    const events = await eventsOf(t);
    expect(events).toEqual(rows.map(() => ({ topic: 'personal.swept', payload: {} })));
    expect(await feedOf(t)).toEqual([]);
  });

  it('forget: twice, and a user who never had anything', async () => {
    const { t, user, forget } = await world();
    await forget();
    await forget();
    await forgetPersonal(t.tenantId, newId());
    expect(await stateOf(t)).toEqual({});
    expect(await hasRow(t, user)).toBe(false);
  });

  it('forget: a run that stops half-way is taken up again', async () => {
    let calls = 0;
    const whole = thingsPart(2);
    const { t, user, parts, forget } = await world({
      forget: async (tx, who) => {
        calls += 1;
        if (calls === 2) throw new Error('killed');
        return whole.forget(tx, who);
      },
    });
    await expect(forget()).rejects.toThrow('killed');
    expect((await stateOf(t))[user]?.things).toHaveLength(3);
    expect(await hasRow(t, user)).toBe(true);
    await forgetPersonal(t.tenantId, user, { parts });
    expect(await stateOf(t)).toEqual({});
  });

  it('forget: a move that shuts the workspace halfway refuses the rest, and the repetition ends it', async () => {
    const { t, user, parts, forget } = await world();
    const left = async () => (await stateOf(t))[user]?.things.length ?? 0;
    const refused = async (work: Promise<unknown>) => {
      const error = await work.then(
        () => null,
        (thrown: unknown) => thrown,
      );
      expect(hostingRefusal(error)).not.toBeNull();
      expect(await left()).toBe(3);
      expect(await hasRow(t, user)).toBe(true);
    };
    try {
      // The window comes right after the first batch: that one stays, the next is refused.
      let batches = 0;
      await refused(
        forgetBatches(forgetUser(t.tenantId, user), {
          parts,
          id: 'erasure',
          commit: async (change) => {
            const done = await commitChange(t.db, change);
            batches += 1;
            if (batches === 1) await setHosting(t.tenantId, 'read_only');
            return done;
          },
        }),
      );
      expect(batches).toBe(1);
      // Repeated in the window it changes nothing, and does not answer as if it were done.
      await refused(forget());
    } finally {
      await setHosting(t.tenantId, null);
    }
    await forget();
    expect(await stateOf(t)).toEqual({});
    expect(await hasRow(t, user)).toBe(false);
  });

  it('forget: a write between two batches neither survives nor raises an alarm', async () => {
    let calls = 0;
    const whole = thingsPart(2);
    const { t, user, forget } = await world({
      forget: async (tx, who) => {
        calls += 1;
        // Committed while this batch is open, once before it reads and once after.
        if (calls === 2) await writeThings(t, user, ['late']);
        const counts = await whole.forget(tx, who);
        if (calls === 3) await writeThings(t, user, ['later', 'latest']);
        return counts;
      },
    });
    await forget();
    expect(await stateOf(t)).toEqual({});
  });

  it('forget: a write exactly between the last empty reading and the last transaction', async () => {
    const { t, user, forget } = await world();
    let seams = 0;
    await forget({
      beforeLast: async () => {
        seams += 1;
        if (seams === 1) await writeThings(t, user, ['between']);
      },
    });
    // The last transaction found it and left the row to the round after.
    expect(seams).toBe(2);
    expect(await stateOf(t)).toEqual({});
  });

  it('forget: a write that waits on the lock stays whole, rows and the row that leads to them', async () => {
    let last = false;
    let written: Promise<unknown> | undefined;
    let settled = false;
    const whole = thingsPart(2);
    const { t, user, forget } = await world({
      forget: async (tx, who) => {
        if (last) {
          written = writeThings(t, user, ['after']).finally(() => {
            settled = true;
          });
          await pause(400);
          expect(settled, 'the write waits for the lock').toBe(false);
        }
        return whole.forget(tx, who);
      },
    });
    await forget({
      beforeLast: async () => {
        last = true;
      },
    });
    await written;
    expect(await stateOf(t)).toEqual({
      [user]: { goneSince: null, sweptAt: null, things: ['after'] },
    });
  });

  it('forget: without a row, one that a change brings meanwhile is not taken from its rows', async () => {
    const t = await sweepTenant();
    const user = newId();
    let last = false;
    const whole = thingsPart(2);
    const parts = [
      thingsPart(2, {
        forget: async (tx, who) => {
          const counts = await whole.forget(tx, who);
          // After this part's last reading, before the row would go.
          if (last) await writeThings(t, user, ['first']);
          return counts;
        },
      }),
    ];
    await forgetPersonal(t.tenantId, user, {
      parts,
      beforeLast: async () => {
        last = true;
      },
    });
    expect(await stateOf(t)).toEqual({
      [user]: { goneSince: null, sweptAt: null, things: ['first'] },
    });
  });

  it('forget: a count that differs throws, names nobody and rolls the batch back', async () => {
    const whole = thingsPart(2);
    const { t, user, forget } = await world({
      forget: async (tx, who) => {
        const { read, deleted } = await whole.forget(tx, who);
        return { read, deleted: deleted - 1 };
      },
    });
    const error = await forget().catch((e: unknown) => e as Error);
    expect(error).toBeInstanceOf(Error);
    expect(String((error as Error).message)).toMatch(/fields did not delete exactly/);
    expect(String((error as Error).stack)).not.toContain(user);
    expect((await stateOf(t))[user]?.things).toEqual(five);
    expect(await auditOf(t)).toEqual([]);
  });
});

describe('forgetPersonalIn', () => {
  it("forget in a caller's change: all gone, and only the caller's audit row and event", async () => {
    const { t, user, parts } = await world();
    const colleague = await leaver(t, { things: ['theirs'] });
    await callersChange(t, (tx) =>
      forgetPersonalIn(tx, { tenantId: t.tenantId, userId: user }, { parts }),
    );
    expect(Object.keys(await stateOf(t))).toEqual([colleague]);
    expect(await auditOf(t)).toEqual([]);
    expect(await eventsOf(t)).toEqual([]);
  });

  it("forget in a caller's change that is rolled back: all there", async () => {
    const { t, user, parts } = await world();
    const before = await stateOf(t);
    await expect(
      callersChange(t, async (tx) => {
        await forgetPersonalIn(tx, { tenantId: t.tenantId, userId: user }, { parts });
        throw new Error('the swap failed');
      }),
    ).rejects.toThrow('the swap failed');
    expect(await stateOf(t)).toEqual(before);
  });

  it("forget in a caller's change: the lock is held from the start to its end", async () => {
    const { t, user, parts } = await world();
    let settled = false;
    let written: Promise<unknown> | undefined;
    await callersChange(t, async (tx) => {
      await forgetPersonalIn(
        tx,
        { tenantId: t.tenantId, userId: user },
        {
          parts: [
            emptyPart('layout'),
            {
              ...emptyPart('share'),
              forget: async () => {
                written ??= writeThings(t, user, ['after']).finally(() => {
                  settled = true;
                });
                return { read: 0, deleted: 0 };
              },
            },
            ...parts,
          ],
        },
      );
      await pause(400);
      expect(settled).toBe(false);
    });
    await written;
    expect((await stateOf(t))[user]?.things).toEqual(['after']);
  });

  it("forget in a caller's change: another tenant is refused before anything is read", async () => {
    const { t, user } = await world();
    const other = await sweepTenant();
    const before = await stateOf(t);
    const forget = vi.fn(async () => ({ read: 0, deleted: 0 }));
    const parts = [{ ...emptyPart('fields'), forget }];
    await expect(
      callersChange(other, (tx) =>
        forgetPersonalIn(tx, { tenantId: t.tenantId, userId: user }, { parts }),
      ),
    ).rejects.toThrow('the transaction is not of the tenant');
    expect(forget).not.toHaveBeenCalled();
    expect(await stateOf(t)).toEqual(before);
  });

  it('forget: a part that never comes to its end is given up, not asked for ever', async () => {
    const { t, user } = await world();
    const forget = vi.fn(async () => ({ read: 1, deleted: 1 }));
    await expect(
      callersChange(t, (tx) =>
        forgetPersonalIn(
          tx,
          { tenantId: t.tenantId, userId: user },
          { parts: [{ ...emptyPart('fields'), forget }] },
        ),
      ),
    ).rejects.toThrow('did not come to an end');
    expect(await hasRow(t, user)).toBe(true);
  });
});
