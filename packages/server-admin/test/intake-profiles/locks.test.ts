// The locks of the shelf of learned import profiles (track TIMPL1, TIMPL1R1; the order of a
// deletion is written in `src/procedures/delete.ts`, that of a withdrawal in migration 4033): a
// deletion meets a withdrawal, a publish and another deletion in both orders and none waits for
// the other in a ring, and a withdrawal or a deletion that finds the workspace's row held gives up
// whole, with a code that says "try again".
//
// This file has databases of its own, copies of the run's: the shelf has one lock for everybody,
// and the cases that wait out the limit would hold up the other test files. So the sessions that
// `pg_locks` shows are this file's alone. The only time that counts is the limit of the wait itself.
import { PlatformApiError, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deleteTenant } from '../../src/procedures/delete.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  createScratchLayout,
  SCRATCH_LAYOUT_TIMEOUT_MS,
  type ScratchLayout,
} from '../restore/scratch.ts';
import { onTenant } from '../restore/swap-support.ts';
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
  rowsHolding,
  rowText,
  waiterOf,
  withdraw,
} from './support.ts';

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
  [owner, template] = await Promise.all([signInStaff('owner'), publishTestTemplate()]);
}, SCRATCH_LAYOUT_TIMEOUT_MS);
afterAll(() => {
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

describe('no ring: a deletion takes the shelf before the row of its workspace', {
  timeout: WAIT_CASE_MS,
}, () => {
  it('a withdrawal of the workspace runs while its deletion waits for the shelf', async () => {
    const offer = await offered();
    await publishedFrom(offer);
    // The test holds the shelf, the deletion waits for it. Did the deletion hold the row of the
    // workspace by then, the withdrawal, which wants that row, and the deletion would wait for
    // each other.
    const deletion = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const [me] = await c.query<{ pid: number }>('select pg_catalog.pg_backend_pid() as pid');
      await c.query(SHELF);
      const running = deleteTenant(offer.tenantId);
      await waiterOf(c, 'deletion', running, [Number(me?.pid)]);
      await c.query('select platform_api.intake_profile_withdraw($1::uuid, $2::uuid)', [
        offer.tenantId,
        offer.id,
      ]);
      await c.query('commit');
      return running;
    });
    expect(deletion).toEqual(DELETED);
    expect(await profilesWith([offer.signature])).toMatchObject([{ state: 'withdrawn' }]);
    await expectGone(offer);
  });

  it('a withdrawal, then the deletion of the same workspace', async () => {
    const offer = await offered();
    await publishedFrom(offer);
    expect(
      await meetAt(
        offer.id,
        () => withdraw(offer.tenantId, offer.id),
        () => deleteTenant(offer.tenantId),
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
        () => deleteTenant(offer.tenantId),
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
        () => deleteTenant(one.tenantId),
        () => deleteTenant(two.tenantId),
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
        () => deleteTenant(a.tenantId),
        () => deleteTenant(b.tenantId),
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
      () => deleteTenant(offer.tenantId),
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
      () => deleteTenant(offer.tenantId),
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
          // It holds the shelf by now: the withdrawal of somebody else waits, and gets it.
          const next = withdraw(other.tenantId, other.id);
          const said = await refused;
          expect(said).toMatchObject({ code: 'P0001', message: 'SHELF_BUSY' });
          expect(said?.text).not.toContain(offer.tenantId);
          await c.query('rollback to savepoint before');
          expect(await next).toEqual(DONE);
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

describe('a deletion that finds the row of the workspace held gives up whole', () => {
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

  it(
    'at its start: nothing is removed, and the staff procedure says to try again',
    async () => {
      const offer = await offered();
      await publishedFrom(offer);
      const before = await standing(offer);
      expect(before).toHaveLength(4);
      const own = await ownRows(offer.tenantId);
      expect(own).toHaveLength(1);
      await holding(TENANT, [offer.tenantId], async () => {
        const answer = await call('tenants.delete', {
          tenantId: offer.tenantId,
          confirmSubdomain: offer.subdomain,
        });
        expect(answer).toMatchObject({
          status: 409,
          data: { code: 'CONFLICT', data: { reason: 'shelf_busy' } },
        });
        expect(await standing(offer)).toEqual(before);
        expect(await ownRows(offer.tenantId)).toEqual(own);
      });
      const again = await call('tenants.delete', {
        tenantId: offer.tenantId,
        confirmSubdomain: offer.subdomain,
      });
      expect(again.status, JSON.stringify(again.data)).toBe(200);
      await expectGone(offer);
    },
    WAIT_CASE_MS,
  );

  it(
    'at its end, until its last try: every platform row stands, and running it again finishes',
    async () => {
      const offer = await offered();
      await publishedFrom(offer);
      const before = await standing(offer);
      const refused = await holding(SHELF, [], async (shelf) => {
        const deletion = deleteTenant(offer.tenantId);
        const answer = codeOf(deletion);
        await watching('deletion', deletion, shelf.pid);
        return holding(TENANT, [offer.tenantId], async () => {
          await shelf.query('rollback');
          expect(await answer).toBe('SHELF_BUSY');
          return standing(offer);
        });
      });
      expect(refused).toEqual(before);
      expect(await deleteTenant(offer.tenantId)).toEqual(DELETED);
      await expectGone(offer);
    },
    WAIT_CASE_MS,
  );

  it(
    'at its end, for one try: it goes on by itself, so that it is not left half done',
    async () => {
      const offer = await offered();
      await publishedFrom(offer);
      const running = await holding(SHELF, [], async (shelf) => {
        const deletion = deleteTenant(offer.tenantId);
        await watching('deletion', deletion, shelf.pid);
        await holding(TENANT, [offer.tenantId], async ({ pid }) => {
          await shelf.query('rollback');
          // It has the shelf and waits for the row, so the test gets the shelf only once that try
          // was refused and undone.
          await watching('deletion', deletion, pid);
          await shelf.query('begin');
          await shelf.query(SHELF);
          expect(await ownRows(offer.tenantId)).toEqual([]);
          expect(await tenantGone(offer.tenantId)).toBe(false);
        });
        return { deletion };
      });
      expect(await running.deletion).toEqual(DELETED);
      await expectGone(offer);
    },
    WAIT_CASE_MS,
  );
});
