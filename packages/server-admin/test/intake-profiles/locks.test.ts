// The locks of the shelf of learned import profiles (track TIMPL1; the order, the row of the
// workspace first and the shelf after it, is written in `src/tenant-lock.ts`): a deletion, a
// withdrawal, a publish and a staff change of the workspace meet in both orders and none waits for
// the other in a ring. A withdrawal that finds the workspace's row held, and a deletion that finds
// the shelf held, give up whole, with a code that says "try again"; the deletion tick then does.
//
// This file has databases of its own, copies of the run's: the shelf has one lock for everybody,
// and the cases that wait out the limit would hold up the other test files. So the sessions that
// `pg_locks` shows are this file's alone. The only time that counts is the limit of the wait itself.
import { authDb, PlatformApiError, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDeleteRunner, deleteTenant, SHELF_WAIT_MS } from '../../src/lifecycle/delete.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { operationRow, platformCount, runToEnd, stubStores } from '../lifecycle/delete-support.ts';
import {
  createScratchLayout,
  SCRATCH_LAYOUT_TIMEOUT_MS,
  type ScratchLayout,
} from '../restore/scratch.ts';
import { onTenant } from '../restore/swap-support.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import {
  asMigrator,
  bodyWith,
  letters,
  meetAt,
  newSignature,
  OFFERS,
  offerRow,
  PROFILES,
  plantedWord,
  plantOffer,
  plantProfile,
  profilesWith,
  publishTestTemplate,
  refusalOf,
  removeWorkspace,
  rowsHolding,
  rowText,
  waiterOf,
  withdraw,
} from './support.ts';

useOwnDatabase();

const NAME = `Known system ${letters()}`;
const staff = staffApp();
let owner: StaffTestSession;
let template: string;
let layout: ScratchLayout | undefined;
const envBefore = new Map<string, string | undefined>();
/** A case that waits for others, up to the limit of 5 seconds, under the load of `pnpm verify`. */
const WAIT_CASE_MS = 60_000;

beforeAll(async () => {
  layout = createScratchLayout('shelf');
  for (const [key, value] of Object.entries(layout.env)) {
    envBefore.set(key, process.env[key]);
    process.env[key] = value;
  }
  stubStores();
  [owner, template] = await Promise.all([signInStaff('owner'), publishTestTemplate()]);
}, SCRATCH_LAYOUT_TIMEOUT_MS);
afterAll(() => {
  vi.unstubAllEnvs();
  for (const [key, value] of envBefore) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  layout?.drop();
}, SCRATCH_LAYOUT_TIMEOUT_MS);

const call = (procedure: string, input: unknown) => staff.call(procedure, input, owner.cookie);

/** A closed workspace with one open offer. */
async function offered({ signature = newSignature(), word = plantedWord() } = {}) {
  const { tenantId, subdomain } = await createTestTenant({ status: 'closed' });
  const body = bodyWith(word, signature, template);
  const id = await plantOffer({
    tenantId,
    offeredBy: newId(),
    signatures: [signature],
    body,
    unfamiliar: [word],
  });
  return { tenantId, subdomain, id, word, signature, body };
}
type Offered = Awaited<ReturnType<typeof offered>>;

/** A published profile with the text of the first offer; all of them stand behind it. */
const publishedFrom = (...offers: [Offered, ...Offered[]]) =>
  plantProfile({
    name: NAME,
    signatures: [offers[0].signature],
    body: offers[0].body,
    offers: offers.map(({ id }) => id),
  });

const tenantGone = async (tenantId: string) =>
  (await asMigrator('select 1 from platform.tenants where id = $1::uuid', [tenantId])).length === 0;
/** Everything of the workspaces is gone, and the text stands nowhere. */
async function expectGone(...offers: Offered[]) {
  for (const { tenantId, id, word } of offers) {
    expect(await tenantGone(tenantId)).toBe(true);
    expect(await offerRow(id)).toBeUndefined();
    expect(await rowsHolding(word)).toEqual([]);
  }
}
const DELETED = { stripeCustomerId: null, stripeSubscriptionIds: [] };
/** What a withdrawal answers when it is not refused. */
const DONE = [{ answer: '' }];

/** Runs `fn` beside a transaction of the test that has run `lock`; ends it afterwards. */
type Held = SqlRunner & { pid: number };
const holding = <T>(lock: string, params: unknown[], fn: (held: Held) => Promise<T>): Promise<T> =>
  withConn('migrator', 'platform', async (c) => {
    const [me] = await c.query<{ pid: number }>('select pg_catalog.pg_backend_pid() as pid');
    await c.query('begin');
    try {
      await c.query(lock, params);
      return await fn({ query: c.query, pid: Number(me?.pid) });
    } finally {
      await c.query('rollback');
    }
  });
/** Says who waits on a connection of its own, for a case whose own sessions are all busy. */
const watching = (which: string, call: Promise<unknown>, pid: number) =>
  withConn('migrator', 'platform', (c) => waiterOf(c, which, call, [pid]));
const SHELF = 'select platform.intake_profiles_lock()';
const TENANT = 'select 1 from platform.tenants where id = $1::uuid for no key update';

describe('no ring: whoever takes both takes the row of the workspace before the shelf', {
  timeout: WAIT_CASE_MS,
}, () => {
  /** A staff change of the workspace that is no change of the shelf. */
  const setGrace = (tenantId: string) => call('overrides.setGrace', { tenantId, graceDays: 21 });
  /**
   * The test holds `lock`; `first` waits for it, holding what it took before, and `second` for
   * `first`. Then the lock is let go, and both answer. Whoever takes the shelf before the row would
   * hold it here while waiting for the row, and the other the row while waiting for the shelf.
   */
  const behind = async <A, B>(
    lock: string,
    params: unknown[],
    first: () => Promise<A>,
    second: () => Promise<B>,
  ): Promise<[A, B]> => {
    const both = await holding(lock, params, async (held) => {
      const one = first();
      const pid = await watching('first', one, held.pid);
      const two = second();
      await watching('second', two, pid);
      return { answers: Promise.all([one, two]) };
    });
    return both.answers;
  };

  it('a deletion waits for the shelf, and a withdrawal of the workspace for the deletion', async () => {
    const offer = await offered();
    await publishedFrom(offer);
    expect(
      await behind(
        SHELF,
        [],
        () => removeWorkspace(offer.tenantId),
        () => withdraw(offer.tenantId, offer.id),
      ),
    ).toEqual([DELETED, DONE]);
    expect(await profilesWith([offer.signature])).toMatchObject([{ state: 'withdrawn' }]);
    await expectGone(offer);
  });

  it('a withdrawal waits for the shelf, and the deletion of the workspace for the withdrawal', async () => {
    const offer = await offered();
    await publishedFrom(offer);
    expect(
      await behind(
        SHELF,
        [],
        () => withdraw(offer.tenantId, offer.id),
        () => removeWorkspace(offer.tenantId),
      ),
    ).toEqual([DONE, DELETED]);
    expect(await profilesWith([offer.signature])).toMatchObject([{ state: 'withdrawn' }]);
    await expectGone(offer);
  });

  it('a deletion or a withdrawal that waits for the row holds up nobody at the shelf', async () => {
    const [offer, other, third] = [await offered(), await offered(), await offered()];
    await publishedFrom(offer);
    const deletion = await holding(TENANT, [offer.tenantId], async ({ pid }) => {
      const waiting = removeWorkspace(offer.tenantId);
      await watching('deletion', waiting, pid);
      expect(await withdraw(other.tenantId, other.id)).toEqual(DONE);
      return { waiting };
    });
    expect(await deletion.waiting).toEqual(DELETED);
    await expectGone(offer);
    const withdrawal = await holding(TENANT, [third.tenantId], async ({ pid }) => {
      const waiting = withdraw(third.tenantId, third.id);
      await watching('withdrawal', waiting, pid);
      // Short, as this wait has a limit: the shelf is free, or this waits until the case is over.
      await holding(SHELF, [], async () => {});
      return { waiting };
    });
    expect(await withdrawal.waiting).toEqual(DONE);
  });

  it('a deletion with an offer, then a staff change of the workspace: it finds none', async () => {
    const offer = await offered();
    await publishedFrom(offer);
    const [deleted, changed] = await behind(
      SHELF,
      [],
      () => removeWorkspace(offer.tenantId),
      () => setGrace(offer.tenantId),
    );
    expect(deleted).toEqual(DELETED);
    expect(changed.status, JSON.stringify(changed.data)).toBe(404);
    await expectGone(offer);
  });

  it('a withdrawal, then a staff change of the workspace: both are done', async () => {
    const offer = await offered();
    await publishedFrom(offer);
    const [withdrawn, changed] = await behind(
      SHELF,
      [],
      () => withdraw(offer.tenantId, offer.id),
      () => setGrace(offer.tenantId),
    );
    expect(withdrawn).toEqual(DONE);
    expect(changed.status, JSON.stringify(changed.data)).toBe(200);
  });

  it.each(['a withdrawal', 'a deletion'] as const)(
    'a staff change of the workspace, then %s: both are done',
    async (then) => {
      const offer = await offered();
      await publishedFrom(offer);
      expect((await setGrace(offer.tenantId)).status).toBe(200);
      // Stopped in the middle: the change holds the row of the workspace and waits for this one.
      const [changed, second] = await behind(
        'select 1 from platform.tenant_overrides where tenant_id = $1::uuid for update',
        [offer.tenantId],
        () => setGrace(offer.tenantId),
        (): Promise<unknown> =>
          then === 'a deletion'
            ? removeWorkspace(offer.tenantId)
            : withdraw(offer.tenantId, offer.id),
      );
      expect(changed.status, JSON.stringify(changed.data)).toBe(200);
      expect(second).toEqual(then === 'a deletion' ? DELETED : DONE);
      expect(await rowsHolding(offer.word)).toEqual([]);
    },
  );

  it('a withdrawal, then the deletion of the same workspace', async () => {
    const offer = await offered();
    await publishedFrom(offer);
    expect(
      await meetAt(
        offer.id,
        () => withdraw(offer.tenantId, offer.id),
        () => removeWorkspace(offer.tenantId),
      ),
    ).toEqual([DONE, DELETED]);
    expect(await profilesWith([offer.signature])).toMatchObject([{ state: 'withdrawn' }]);
    await expectGone(offer);
  });

  it('a deletion, then the withdrawal of an offer of the same workspace', async () => {
    const offer = await offered();
    await publishedFrom(offer);
    expect(
      await meetAt(
        offer.id,
        () => removeWorkspace(offer.tenantId),
        () => withdraw(offer.tenantId, offer.id),
      ),
    ).toEqual([DELETED, DONE]);
    expect(await profilesWith([offer.signature])).toMatchObject([{ state: 'withdrawn' }]);
    await expectGone(offer);
  });

  it('two workspaces behind one text are deleted at once: the second takes the profile', async () => {
    const one = await offered();
    const two = await offered({ signature: one.signature, word: one.word });
    const profileId = await publishedFrom(one, two);
    expect(
      await meetAt(
        one.id,
        () => removeWorkspace(one.tenantId),
        () => removeWorkspace(two.tenantId),
      ),
    ).toEqual([DELETED, DELETED]);
    expect(await profilesWith([one.signature])).toMatchObject([
      { id: profileId, state: 'withdrawn', body: null },
    ]);
    await expectGone(one, two);
  });

  it('two deletions, each reaching for an offer the other one changes', async () => {
    // Two profiles; behind each stand both workspaces, with texts that differ, so that each
    // deletion opens an offer of the other workspace again.
    const [a, b] = [await offered(), await offered()];
    const second = async (of: Offered, signature: string) => {
      const word = plantedWord();
      const body = bodyWith(word, signature, template);
      const id = await plantOffer({
        tenantId: of.tenantId,
        offeredBy: newId(),
        signatures: [signature],
        body,
        unfamiliar: [word],
      });
      return { ...of, id, word, signature, body };
    };
    const [aBehindB, bBehindA] = [await second(a, b.signature), await second(b, a.signature)];
    await publishedFrom(a, bBehindA);
    await publishedFrom(b, aBehindB);
    expect(
      await meetAt(
        a.id,
        () => removeWorkspace(a.tenantId),
        () => removeWorkspace(b.tenantId),
      ),
    ).toEqual([DELETED, DELETED]);
    expect(await profilesWith([a.signature, b.signature])).toMatchObject([
      { state: 'withdrawn', body: null },
      { state: 'withdrawn', body: null },
    ]);
    await expectGone(a, b, aBehindB, bBehindA);
  });

  it('a deletion, then the publish of the same offer: the publish finds nothing', async () => {
    const offer = await offered();
    const [deleted, late] = await meetAt(
      offer.id,
      // The row the test holds is that of an open offer: the delete itself waits for it.
      () => removeWorkspace(offer.tenantId),
      () =>
        call('staff.intakeProfiles.publish', {
          offerId: offer.id,
          name: NAME,
          confirmHeaders: [offer.word],
        }),
    );
    expect(deleted).toEqual(DELETED);
    expect(late.status, JSON.stringify(late.data)).toBe(404);
    expect(await profilesWith([offer.signature])).toEqual([]);
    await expectGone(offer);
  });

  it('a publish, then the deletion of the workspace: what was just published goes too', async () => {
    const offer = await offered();
    const [answer, deleted] = await meetAt(
      offer.id,
      () =>
        call('staff.intakeProfiles.publish', {
          offerId: offer.id,
          name: NAME,
          confirmHeaders: [offer.word],
        }),
      () => removeWorkspace(offer.tenantId),
    );
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    expect(deleted).toEqual(DELETED);
    expect(await profilesWith([offer.signature])).toMatchObject([
      { state: 'withdrawn', body: null },
    ]);
    await expectGone(offer);
  });
});

describe('a withdrawal that finds the row of its workspace held gives up whole', () => {
  it(
    'with SHELF_BUSY: nothing is changed, its caller has the limit it had, and the shelf goes on',
    async () => {
      const [offer, other] = [await offered(), await offered()];
      const before = await rowText(OFFERS, offer.id);
      await withConn('client', 'platform', async (c) => {
        const limit = async () => (await c.query('show lock_timeout'))[0]?.lock_timeout;
        const go = () =>
          c.query('select platform_api.intake_profile_withdraw($1::uuid, $2::uuid)', [
            offer.tenantId,
            offer.id,
          ]);
        // A wait without a limit would end as 57014 and not never.
        await c.query(`set statement_timeout = '30s'`);
        await c.query('begin');
        await c.query(`set local lock_timeout = '17s'`);
        await c.query('savepoint before');
        await holding(TENANT, [offer.tenantId], async ({ pid }) => {
          const refused = refusalOf(go());
          await watching('withdrawal', refused, pid);
          // It does not hold the shelf: the withdrawal of somebody else is done at once.
          expect(await withdraw(other.tenantId, other.id)).toEqual(DONE);
          const said = await refused;
          expect(said).toMatchObject({ code: 'P0001', message: 'SHELF_BUSY' });
          expect(said?.text).not.toContain(offer.tenantId);
          await c.query('rollback to savepoint before');
        });
        expect(await limit()).toBe('17s');
        expect(await rowText(OFFERS, offer.id)).toBe(before);
        // The same call again, now that the row is free.
        await go();
        expect(await limit()).toBe('17s');
        await c.query('commit');
      });
      expect(await offerRow(offer.id)).toMatchObject({ state: 'withdrawn', body: null });
      expect(await offerRow(other.id)).toMatchObject({ state: 'withdrawn', body: null });
    },
    WAIT_CASE_MS,
  );

  it(
    'the server gets it as an error with that code',
    async () => {
      const offer = await offered();
      await holding(TENANT, [offer.tenantId], async () => {
        const error = await platformApi('client')
          .intake_profile_withdraw(offer.tenantId, offer.id)
          .catch((e: unknown) => e);
        expect(error).toBeInstanceOf(PlatformApiError);
        expect(error).toMatchObject({ code: 'SHELF_BUSY' });
      });
    },
    WAIT_CASE_MS,
  );
});

/** Every row the deletion would remove or change, as text. */
const standing = async (offer: Offered) =>
  (
    await asMigrator(
      `select 'tenant ' || x::text as row from platform.tenants x where id = $1::uuid
       union all select 'domain ' || x::text from platform.tenant_domains x where tenant_id = $1::uuid
       union all select 'offer ' || x::text from ${OFFERS} x where tenant_id = $1::uuid
       union all select 'profile ' || x::text from ${PROFILES} x where signatures && $2::text[]
       order by 1`,
      [offer.tenantId, [offer.signature]],
    )
  ).map(({ row }) => String(row));
/** The rows of the workspace in its own database that say how its records are kept. */
const ownRows = (tenantId: string) =>
  onTenant(tenantId, (q) =>
    q('select * from tenant.storage_state where tenant_id = $1::uuid', [tenantId]),
  );
const codeOf = async (deletion: Promise<unknown>) => {
  const error = await deletion.then(
    () => 'resolved',
    (e: unknown) => e,
  );
  return error instanceof PlatformApiError ? error.code : error;
};

describe('a deletion that finds the shelf held gives up whole', () => {
  it(
    'with SHELF_BUSY before its last step: every platform row stands, and running it again finishes',
    async () => {
      const [offer, other] = [await offered(), await offered()];
      await publishedFrom(offer);
      await publishedFrom(other);
      const [before, ofOther] = [await standing(offer), await standing(other)];
      expect(before).toHaveLength(4);
      const limit = `select current_setting('lock_timeout') as limit`;
      const had = await authDb('admin').query(limit);
      // The limit is for the wait alone: what follows it runs with that of the connection.
      const last = vi.fn(async (tx: SqlRunner) => {
        expect(await tx.query(limit)).toEqual(had);
      });
      await holding(SHELF, [], async () => {
        expect(await codeOf(deleteTenant(offer.tenantId, last))).toBe('SHELF_BUSY');
        expect(await standing(offer)).toEqual(before);
      });
      expect(last).not.toHaveBeenCalled();
      expect(await deleteTenant(offer.tenantId, last)).toEqual(DELETED);
      expect(last).toHaveBeenCalledTimes(1);
      await expectGone(offer);
      // Once more, on a workspace that is gone: the same end.
      expect(await deleteTenant(offer.tenantId)).toEqual(DELETED);
      await expectGone(offer);
      expect(await standing(other)).toEqual(ofOther);
    },
    WAIT_CASE_MS,
  );

  it('waits less than 2 seconds: one lock, asked for once', () => {
    expect(SHELF_WAIT_MS).toBeLessThan(2_000);
  });

  it(
    'a withdrawal remembered while the deletion waits for the row goes with the workspace',
    async () => {
      const { tenantId } = await createTestTenant({ status: 'closed' });
      const late = newId();
      const deletion = await withConn('migrator', 'platform', async (c) => {
        const [me] = await c.query<{ pid: number }>('select pg_catalog.pg_backend_pid() as pid');
        await c.query('begin');
        await c.query('select platform_api.intake_profile_withdraw($1::uuid, $2::uuid)', [
          tenantId,
          late,
        ]);
        const waiting = removeWorkspace(tenantId);
        await waiterOf(c, 'deletion', waiting, [Number(me?.pid)]);
        await c.query('commit');
        return { waiting };
      });
      expect(await deletion.waiting).toEqual(DELETED);
      expect(await tenantGone(tenantId)).toBe(true);
      expect(await offerRow(late)).toBeUndefined();
    },
    WAIT_CASE_MS,
  );

  it(
    'a failure between leaving the shelf and the row of the workspace undoes both, and the next run finishes',
    async () => {
      const [offer, other] = [await offered(), await offered()];
      await publishedFrom(offer);
      await publishedFrom(other);
      const [before, ofOther] = [await standing(offer), await standing(other)];
      // The delete of the row itself fails, once the offers of the workspace are gone.
      await asMigrator(
        `create function platform.test_no_delete() returns trigger language plpgsql as $fn$
         begin
           if exists (select 1 from ${OFFERS} where tenant_id = old.id) then
             raise exception 'the offers are still there';
           end if;
           raise exception 'planted';
         end $fn$`,
      );
      await asMigrator(
        `create trigger test_no_delete before delete on platform.tenants for each row
           when (old.id = '${offer.tenantId}') execute function platform.test_no_delete()`,
      );
      try {
        await expect(deleteTenant(offer.tenantId)).rejects.toThrow('planted');
      } finally {
        await asMigrator('drop trigger test_no_delete on platform.tenants');
        await asMigrator('drop function platform.test_no_delete()');
      }
      expect(await standing(offer)).toEqual(before);
      expect(await deleteTenant(offer.tenantId)).toEqual(DELETED);
      await expectGone(offer);
      expect(await profilesWith([offer.signature])).toMatchObject([
        { state: 'withdrawn', body: null },
      ]);
      expect(await standing(other)).toEqual(ofOther);
    },
    WAIT_CASE_MS,
  );
});

describe('the staff procedure and the deletion tick', () => {
  const runner = createDeleteRunner();
  const certificates = (tenantId: string) =>
    platformCount('platform.deletion_certificates where tenant_id = $1::uuid', tenantId);
  const quietly = async <T>(fn: () => Promise<T>): Promise<T> => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      return await fn();
    } finally {
      said.mockRestore();
    }
  };
  /** What `tenants.delete` answers: always 200 with its operation, finished in the request or not. */
  const ask = async (of: { tenantId: string; subdomain: string }) => {
    const answer = await call('tenants.delete', {
      tenantId: of.tenantId,
      confirmSubdomain: of.subdomain,
    });
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    expect(answer.data).toEqual({
      deleted: expect.any(Boolean),
      operationId: expect.any(String),
    });
    return answer.data as { deleted: boolean; operationId: string };
  };
  /** Asks, and runs what the request left to its end, as the tick would. */
  const askAndFinish = async (of: { tenantId: string; subdomain: string }) => {
    const { deleted, operationId } = await ask(of);
    if (!deleted) expect((await runToEnd(operationId, { runner })).state).toBe('done');
    expect((await operationRow(operationId))?.state).toBe('done');
    expect(await certificates(of.tenantId)).toBe(1);
    expect(await tenantGone(of.tenantId)).toBe(true);
  };

  it(
    'a held shelf: the answer is not deleted, the operation goes on, and the tick finishes it',
    async () => {
      const offer = await offered();
      await publishedFrom(offer);
      const before = await standing(offer);
      const operationId = await quietly(() =>
        holding(SHELF, [], async () => {
          const asked = await ask(offer);
          expect(asked.deleted).toBe(false);
          // A slow request leaves earlier phases to the tick: run on until the shelf was asked for.
          for (let n = 0; n < 20; n++) {
            if ((await operationRow(asked.operationId))?.error_code === 'SHELF_BUSY') break;
            await runToEnd(asked.operationId, { runner, maxRuns: 1 });
          }
          expect(await operationRow(asked.operationId)).toMatchObject({
            state: 'running',
            error_code: 'SHELF_BUSY',
            progress: { phase: 'platform' },
          });
          expect(await standing(offer)).toEqual(before);
          expect(await certificates(offer.tenantId)).toBe(0);
          return asked.operationId;
        }),
      );
      expect((await runToEnd(operationId, { runner })).state).toBe('done');
      expect(await operationRow(operationId)).toMatchObject({ state: 'done', error_code: null });
      expect(await certificates(offer.tenantId)).toBe(1);
      await expectGone(offer);
    },
    2 * WAIT_CASE_MS,
  );

  it(
    'held for every attempt: it ends failed with the platform rows left, and asked again it finishes',
    async () => {
      const offer = await offered();
      await publishedFrom(offer);
      const before = await standing(offer);
      await quietly(() =>
        holding(SHELF, [], async () => {
          const { operationId } = await ask(offer);
          expect((await runToEnd(operationId, { runner })).state).toBe('failed');
          expect(await operationRow(operationId)).toMatchObject({ error_code: 'SHELF_BUSY' });
        }),
      );
      // Its records are gone, what staff see it by is not.
      expect(await ownRows(offer.tenantId)).toEqual([]);
      expect(await standing(offer)).toEqual(before);
      expect(await certificates(offer.tenantId)).toBe(0);
      await askAndFinish(offer);
      await expectGone(offer);
    },
    2 * WAIT_CASE_MS,
  );

  it(
    'a workspace without an offer is answered as before the shelf, and never waits for it',
    async () => {
      const [without, beside, offer] = [
        await createTestTenant({ status: 'closed' }),
        await createTestTenant({ status: 'closed' }),
        await offered(),
      ];
      await askAndFinish(without);
      await holding(SHELF, [], () => askAndFinish(beside));
      await askAndFinish(offer);
      await expectGone(offer);
    },
    2 * WAIT_CASE_MS,
  );
});
