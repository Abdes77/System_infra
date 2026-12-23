// @vitest-environment node
// Q41.1123: the life of an account: which moves there are, what two refusals within ten minutes do, and
// what the platform says of a managed account.
import {
  commitChange,
  type JsonObject,
  platformApi,
  type TenantDb,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, describe, expect, it } from 'vitest';
import {
  AccountLifeError,
  type AccountMove,
  accountAudit,
  accountEvent,
  noteAccessError,
  noteAccessWorked,
  setAccountStatus,
  setManagedFacts,
} from '../../../src/advertising/accounts/life.ts';
import { type AccountStatus, readAccount } from '../../../src/advertising/accounts/rows.ts';
import { lockSettings } from '../../../src/advertising/core/settings.ts';
import { attackCase } from '../attacks/cases.ts';
import {
  audits,
  claim,
  eventsOf,
  externalId,
  inTx,
  MINUTE,
  NOBODY,
  purgeAll,
  putAccount,
  refusal,
  routeOf,
  routesBack,
  SECOND,
  tenant,
} from '../support.ts';

afterAll(purgeAll);

const NOW = '2027-02-10T12:00:00.000Z';
const at = (minutes: number) => new Date(Date.parse(NOW) + minutes * MINUTE).toISOString();
const STATUSES = ['requested', 'active', 'lost_access', 'closed'] as const;

const move = (
  db: TenantDb,
  accountId: string,
  to: AccountStatus,
  more: { needs?: string; now?: string } = {},
): Promise<AccountMove | null> =>
  inTx(db, async (tx) => {
    await lockSettings(tx);
    return setAccountStatus(tx, { accountId, to, by: 'staff', now: NOW, ...more });
  });

/** The moves of Q41.1123 and of the brief, written out once more: `requested → closed` is the brief's. */
const ALLOWED = [
  'requested active',
  'requested closed',
  'active lost_access',
  'active closed',
  'lost_access active',
  'lost_access closed',
];

describe('setAccountStatus', () => {
  it.each(STATUSES)('from %s: every move, and every other one refused', async (from) => {
    const db = await tenant();
    for (const to of STATUSES) {
      const { id } = await putAccount(db, { status: from, routes: false });
      const work = move(db, id, to);
      if (from === to) {
        // Another was first.
        expect(await work).toBeNull();
      } else if (ALLOWED.includes(`${from} ${to}`)) {
        const moved = (await work) as AccountMove;
        expect([moved.before.status, moved.after.status]).toEqual([from, to]);
        expect(moved.after.closedAt).toBe(to === 'closed' ? NOW : null);
        expect(await readAccount(db, id)).toEqual(moved.after);
        continue;
      } else {
        await expect(work).rejects.toThrow(AccountLifeError);
      }
      expect((await readAccount(db, id))?.status).toBe(from);
    }
  });

  it('needs an id at the platform to be active, and refuses an account of another tenant', async () => {
    const [db, other] = [await tenant(), await tenant()];
    const { id } = await putAccount(db, { status: 'requested', externalId: null });
    expect(await refusal(move(db, id, 'active'))).toEqual(['required externalId']);
    expect((await readAccount(db, id))?.status).toBe('requested');
    expect(await refusal(move(other, id, 'closed'))).toEqual(['not_found accountId']);
    expect((await move(db, id, 'closed'))?.after.status).toBe('closed');
  });

  it('sets and ends the need, and the time of the first refusal ends with the loss', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    await noteAccessError(db, NOBODY, { accountId: id, class: 'auth', now: NOW });
    const lost = await move(db, id, 'lost_access', { needs: 'sign_in' });
    expect(lost?.after).toMatchObject({ needs: 'sign_in', needsWho: 'tenant', accessErrorAt: NOW });
    const back = await move(db, id, 'active');
    expect(back?.after).toMatchObject({ needs: null, needsWho: null, accessErrorAt: null });
    expect(accountAudit(back as AccountMove)).toEqual({
      accountId: id,
      from: 'lost_access',
      to: 'active',
      needs: null,
      by: 'staff',
    });
    expect(accountEvent((lost as AccountMove).after)).toEqual({
      topic: 'advertising.account.changed',
      payload: { accountId: id, status: 'lost_access', needs: 'sign_in' },
    });
    // We sign in to a managed account ourselves.
    const managed = await putAccount(db, { origin: 'managed' });
    const ours = await move(db, managed.id, 'lost_access', { needs: 'sign_in' });
    expect(ours?.after.needsWho).toBe('staff');
  });

  it('an activation and a closing leave the event once each, in the commit of the caller', async () => {
    const db = await tenant();
    const { id } = await putAccount(db, { status: 'requested' });
    for (const to of ['active', 'closed'] as const) {
      await commitChange<AccountMove>(db, {
        actor: NOBODY,
        action: 'advertising.account.move',
        object: { kind: 'advertising.account', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          await lockSettings(tx);
          const moved = await setAccountStatus(tx, { accountId: id, to, by: 'staff', now: NOW });
          return moved as AccountMove;
        },
        audit: accountAudit,
        events: ({ after }) => [accountEvent(after)],
      });
    }
    expect(await eventsOf(db, 'advertising.account.changed')).toEqual([
      { accountId: id, status: 'active', needs: null },
      { accountId: id, status: 'closed', needs: null },
    ]);
  });

  it('of two at once one gets null', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    const both = await Promise.all([move(db, id, 'closed'), move(db, id, 'closed')]);
    expect(both.filter((moved) => moved === null)).toHaveLength(1);
  });
});

describe('noteAccessError', () => {
  const note = (db: TenantDb, accountId: string, kind: 'auth' | 'permission', minutes: number) =>
    noteAccessError(db, NOBODY, { accountId, class: kind, now: at(minutes) });

  it.each([
    [9, true],
    [10, true],
    [11, false],
  ])('two refusals %i minutes apart: lost is %s', async (minutes, lost) => {
    const db = await tenant();
    const { id } = await putAccount(db);
    expect(await note(db, id, 'auth', 0)).toBeNull();
    expect(await readAccount(db, id)).toMatchObject({ status: 'active', accessErrorAt: NOW });
    const moved = await note(db, id, 'permission', minutes);
    expect(moved?.after.status ?? 'active').toBe(lost ? 'lost_access' : 'active');
    const row = await readAccount(db, id);
    // The second becomes the first of the next ten minutes.
    if (!lost) expect(row).toMatchObject({ accessErrorAt: at(minutes), needs: null });
    else expect(row).toMatchObject({ needs: 'sign_in', needsWho: 'tenant' });
    const said = lost ? [{ accountId: id, status: 'lost_access', needs: 'sign_in' }] : [];
    expect(await eventsOf(db, 'advertising.account.changed')).toEqual(said);
    if (!lost) expect((await note(db, id, 'auth', 20))?.after.status).toBe('lost_access');
  });

  it('an answer that worked in between ends the first', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    await note(db, id, 'auth', 0);
    expect(
      await noteAccessWorked(db, NOBODY, { accountId: id, now: at(1), namedAs: undefined }),
    ).toBeNull();
    expect((await readAccount(db, id))?.accessErrorAt).toBeNull();
    expect(await note(db, id, 'auth', 2)).toBeNull();
    expect((await readAccount(db, id))?.status).toBe('active');
  });

  it('sign_in_again loses the access at once, other classes and statuses change nothing', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    for (const kind of ['rate', 'billing', 'invalid', 'transient', 'unknown'] as const) {
      await noteAccessError(db, NOBODY, { accountId: id, class: kind, now: NOW });
    }
    expect(await readAccount(db, id)).toMatchObject({ status: 'active', accessErrorAt: null });
    const again = { class: 'sign_in_again', now: NOW } as const;
    const moved = await noteAccessError(db, NOBODY, { accountId: id, ...again });
    expect(moved?.after).toMatchObject({ status: 'lost_access', needs: 'sign_in' });
    for (const status of ['lost_access', 'requested', 'closed'] as const) {
      const other = await putAccount(db, { status, routes: false });
      expect(await noteAccessError(db, NOBODY, { accountId: other.id, ...again })).toBeNull();
      expect(await readAccount(db, other.id)).toEqual(other);
    }
    const [stranger, unknown] = [await tenant(), newId()];
    for (const [who, accountId] of [
      [stranger, id],
      [db, unknown],
    ] as const) {
      const work = noteAccessError(who, NOBODY, { accountId, ...again });
      await expect(work).rejects.toThrow(ValidationError);
    }
  });

  it('writes one audit row a change and none where nothing changed', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    await note(db, id, 'auth', 0);
    await note(db, id, 'auth', 5);
    await note(db, id, 'auth', 6);
    const rows = await audits<JsonObject>(db, 'advertising.account.access_error');
    expect(rows.map(({ detail }) => detail).sort((a) => ('to' in a ? 1 : -1))).toEqual([
      { accountId: id },
      { accountId: id, from: 'active', to: 'lost_access', needs: 'sign_in', by: 'platform' },
    ]);
  });
});

describe('noteAccessWorked', () => {
  it('makes a lost account active, once, and writes nothing for one that works', async () => {
    const db = await tenant();
    const { id } = await putAccount(db);
    const worked = () =>
      noteAccessWorked(db, NOBODY, { accountId: id, now: NOW, namedAs: undefined });
    expect(await worked()).toBeNull();
    expect(await audits(db, 'advertising.account.access_worked')).toEqual([]);
    await noteAccessError(db, NOBODY, { accountId: id, class: 'sign_in_again', now: NOW });
    const both = await Promise.all([worked(), worked()]);
    expect(both.flatMap((moved) => moved?.after.status ?? [])).toEqual(['active']);
    expect(await readAccount(db, id)).toMatchObject({ needs: null, accessErrorAt: null });
    expect(await eventsOf(db, 'advertising.account.changed')).toEqual([
      { accountId: id, status: 'lost_access', needs: 'sign_in' },
      { accountId: id, status: 'active', needs: null },
    ]);
  });

  it('A1-26: not while another tenant holds the account', async () => {
    attackCase('A1-26');
    const [t1, t2] = [await tenant(), await tenant()];
    const a3 = await putAccount(t1, { status: 'lost_access', routes: false });
    const key = { platform: 'google', kind: 'account', externalId: a3.externalId } as const;
    const theirs = await putAccount(t2, { externalId: a3.externalId });
    const worked = () =>
      noteAccessWorked(t1, NOBODY, { accountId: a3.id, now: NOW, namedAs: undefined });
    expect(await worked()).toBeNull();
    expect(await readAccount(t1, a3.id)).toEqual(a3);
    expect(await routeOf(key)).toMatchObject({ tenantId: t2.tenantId, accountId: theirs.id });
    await letGo(t2, key);
    await routesBack(t2, 121 * SECOND);
    expect((await worked())?.after.status).toBe('active');
    expect(await routeOf(key)).toMatchObject({ tenantId: t1.tenantId, accountId: a3.id });
  });

  it('A1-28: nor while another tenant holds its Page', async () => {
    attackCase('A1-28');
    const [t1, t2] = [await tenant(), await tenant()];
    const id = externalId();
    const lost = {
      platform: 'meta',
      status: 'lost_access',
      identityId: id,
      routes: false,
    } as const;
    const a5 = await putAccount(t1, lost);
    const route = { platform: 'meta', kind: 'account', externalId: a5.externalId } as const;
    const page = { platform: 'meta', kind: 'page', externalId: `p${id}` } as const;
    const namedAs = (_: string, identity: string) => [`P${identity}`];
    const worked = (account = a5) =>
      noteAccessWorked(t1, NOBODY, { accountId: account.id, now: NOW, namedAs });
    await claim(t2, page);
    expect(await worked()).toBeNull();
    expect(await readAccount(t1, a5.id)).toEqual(a5);
    expect(await routeOf(route)).toBeNull();
    await letGo(t2, page);
    await routesBack(t2, 121 * SECOND);
    expect((await worked())?.after.status).toBe('active');
    for (const key of [route, page]) {
      const mine = { tenantId: t1.tenantId, accountId: a5.id, released: false };
      expect(await routeOf(key)).toMatchObject(mine);
    }
    // A managed one gave the Page up: active, and the Page is not claimed.
    const managed = await putAccount(t1, { ...lost, origin: 'managed', identityId: externalId() });
    expect((await worked(managed))?.after.status).toBe('active');
    expect(await routeOf({ ...page, externalId: `p${managed.identityId}` })).toBeNull();
  });
});

/** Gives a route back, whoever holds it under whatever claim. */
async function letGo(db: TenantDb, key: Parameters<typeof claim>[1]): Promise<void> {
  const claimId = newId();
  await claim(db, key, newId(), claimId);
  const { platform, kind, externalId } = key;
  await platformApi().ads_route_remove(platform, kind, externalId, db.tenantId, claimId, null);
}

describe('setManagedFacts', () => {
  const set = (db: TenantDb, input: Omit<Parameters<typeof setManagedFacts>[1], 'now'>) =>
    inTx(db, async (tx) => {
      await lockSettings(tx);
      return setManagedFacts(tx, { ...input, now: NOW });
    });

  it('writes what is given and leaves the rest', async () => {
    const db = await tenant();
    const { id: accountId } = await putAccount(db, { origin: 'managed', status: 'requested' });
    await set(db, { accountId, identityId: '77', payable: true, openedAt: at(-5) });
    const { before, after } = await set(db, { accountId, usable: false });
    expect(before.usable).toBe(true);
    expect(after).toEqual({
      ...before,
      usable: false,
      updatedAt: NOW,
    });
    expect(after).toMatchObject({ identityId: '77', payable: true, openedAt: at(-5) });
    const cleared = await set(db, { accountId, identityId: null, payable: null, openedAt: null });
    expect(cleared.after).toMatchObject({ identityId: null, payable: null, openedAt: null });
    expect(cleared.after.status).toBe('requested');
  });

  it('refuses a connected account, a closed one and one of another tenant', async () => {
    const [db, other] = [await tenant(), await tenant()];
    const connected = await putAccount(db);
    const closed = await putAccount(db, { origin: 'managed', status: 'closed' });
    const open = await putAccount(db, { origin: 'managed' });
    const code = (who: TenantDb, accountId: string) =>
      refusal(set(who, { accountId, usable: false }));
    expect(await code(db, connected.id)).toEqual(['not_managed accountId']);
    expect(await code(db, closed.id)).toEqual(['account_closed accountId']);
    expect(await code(other, open.id)).toEqual(['not_found accountId']);
  });
});
