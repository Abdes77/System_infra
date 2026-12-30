// The stored turn (TAS1S02c): the lease, the writes that need it, cancelling, giving it back, turns
// left alone, and what audit rows and events hold. Where two calls meet, one is held open inside
// its transaction while the other runs on another connection.
import { commitChange, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { NotFoundError } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { MAX_GROUNDS } from '../../src/ai/history.ts';
import { STEP_MS } from '../../src/assistant/turns/budget.ts';
import {
  addCalls,
  CALLS_MAX_BYTES,
  cancelTurn,
  commitTurn,
  EMPTIED,
  hasRoom,
  insertTurn,
  type Lease,
  type LeftTurn,
  leftTurns,
  lockLeft,
  lockTurn,
  type MoreOfCall,
  type NewCall,
  ownTurn,
  readTogether,
  readTurn,
  releaseTurn,
  saveTurn,
  TURNS_AT_ONCE,
  type TurnFullError,
  TurnLostError,
  TurnNotStoredError,
  type TurnPatch,
  type TurnRow,
  takeLease,
} from '../../src/assistant/turns/store.ts';
import {
  asOwner,
  cancelledBefore,
  changeRow,
  DIGEST,
  dismissedOf,
  INSERT_PROPOSAL,
  leasedTurn,
  leaseOver,
  newTurn,
  nothingLeft,
  proposalOf,
  proposalParams,
  storedRow,
  type TurnUser,
  toldOf,
  trailOf,
  turnColleague,
  turnUser,
} from './turns-support.ts';

let tenant: TurnUser;
beforeAll(async () => {
  tenant = await turnUser();
});
/** A user of their own in the one tenant: their three leases are nobody else's. */
const someone = () => turnColleague(tenant);

const read: NewCall = { name: 'list_records', input: { typeId: 't' }, outcome: 'read' };
const add = (user: TurnUser, lease: Lease, calls: NewCall[] = [read], more: MoreOfCall = {}) =>
  commitTurn(user.db, user.actor, 'calls', lease.turnId, (tx) => addCalls(tx, lease, calls, more));
const save = (user: TurnUser, by: Lease | LeftTurn, patch: TurnPatch) =>
  commitTurn(user.db, user.actor, 'calls', by.turnId, (tx) => saveTurn(tx, by, patch));
const left = (user: TurnUser, turnId: string): LeftTurn => ({
  turnId,
  userId: user.userId,
  leaseId: null,
});
/** What a promise was refused with. */
const refusal = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => 'not refused',
    (error: unknown) => error,
  );
const why = async (p: Promise<unknown>) => {
  const error = await refusal(p);
  return error instanceof TurnLostError ? error.why : error;
};
const ids = (n: number) => Array.from({ length: n }, () => newId());
const noted = (typeId: string, of: string[], overflow = false): MoreOfCall => ({
  grounds: { grounds: { [typeId]: of }, overflow },
});

/** A gate: `opened` settles once `open` was called. */
function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Holds a transaction of `user` open after `work`, until `finish`; `ready` once `work` is done. */
function heldOpen(user: TurnUser, turnId: string, work: (tx: TenantWriteTx) => Promise<TurnRow>) {
  const [ready, finish] = [gate(), gate()];
  const done = commitTurn(user.db, user.actor, 'calls', turnId, async (tx) => {
    const row = await work(tx);
    ready.open();
    await finish.opened;
    return row;
  });
  return { ready: Promise.race([ready.opened, done]), finish: finish.open, done };
}

describe('a turn is stored', () => {
  it('with its first lease, and every column as it was given', async () => {
    const user = someone();
    const place = { pageId: newId() };
    const turn = newTurn({
      conversationId: newId(),
      files: ids(2),
      typed: [{ from: 0, to: 5 }],
      place,
      calls: [{ name: 'yes', input: { id: 'p' }, outcome: 'yes' }],
    });
    const { row, lease, created } = await insertTurn(user.db, user.actor, turn);
    expect(created).toBe(true);
    expect(lease).toEqual({ turnId: turn.id, userId: user.userId, leaseId: row.leaseId });
    expect(row).toMatchObject({
      id: turn.id,
      userId: user.userId,
      conversationId: turn.conversationId,
      state: 'working',
      code: null,
      text: turn.text,
      files: turn.files,
      typed: turn.typed,
      place,
      calls: [{ n: 1, name: 'yes', input: { id: 'p' }, outcome: 'yes' }],
      parts: [],
      permit: null,
      yesProposalId: null,
      yesStatementHash: null,
      grounds: {},
      groundsOverflow: false,
      steps: 0,
      toolCalls: 0,
      saves: 0,
      tokens: 0,
      costMicroUsd: 0,
      attempts: 1,
      cutSteps: 0,
      accessDigest: DIGEST,
      leaseLeftMs: 40_000,
      pastExpiry: false,
    });
    expect(Date.parse(row.expiresAt) - Date.parse(row.createdAt)).toBe(86_400_000);
    expect(Date.parse(String(row.leaseUntil)) - Date.parse(row.createdAt)).toBe(40_000);
    const again = await readTurn(user.db, user.userId, turn.id);
    expect({ ...again, leaseLeftMs: 0 }).toEqual({ ...row, leaseLeftMs: 0 });
  });

  it('once, when the same id comes twice at once', async () => {
    const user = someone();
    const turn = newTurn();
    const both = await Promise.all([1, 2].map(() => insertTurn(user.db, user.actor, turn)));
    expect(both.map((r) => r.created).sort()).toEqual([false, true]);
    expect(both.filter((r) => r.lease)).toHaveLength(1);
    expect(both.map((r) => r.row.attempts)).toEqual([1, 1]);
    expect((await trailOf(user, turn.id)).audit).toHaveLength(1);
  });

  it('and a second one with the id changes nothing of it', async () => {
    const user = someone();
    const { row } = await leasedTurn(user);
    const before = await storedRow(user, row.id);
    const again = await insertTurn(user.db, user.actor, newTurn({ id: row.id, text: 'Another' }));
    expect(again).toMatchObject({ created: false, lease: null, row: { text: row.text } });
    expect(await storedRow(user, row.id)).toEqual(before);
  });

  it("not under a colleague's id, which is answered as an unknown one", async () => {
    const [user, colleague] = [someone(), someone()];
    const { row, lease } = await leasedTurn(user);
    const before = await storedRow(user, row.id);
    const insert = insertTurn(colleague.db, colleague.actor, newTurn({ id: row.id }));
    const known = await refusal(insert);
    const unknown = await refusal(takeLease(colleague.db, colleague.actor, newId()));
    expect(known).toBeInstanceOf(NotFoundError);
    expect(known).toEqual(unknown);
    expect(await refusal(takeLease(colleague.db, colleague.actor, row.id))).toEqual(unknown);
    expect(await readTurn(colleague.db, colleague.userId, row.id)).toBeNull();
    expect(await cancelTurn(colleague.db, colleague.actor, row.id)).toBeNull();
    const theirs = { ...lease, userId: colleague.userId };
    expect(await why(add(colleague, theirs))).toBe('ended');
    expect(await storedRow(user, row.id)).toEqual(before);
    // Nothing of the refused insert is left: the colleague still has all three places.
    const three = await Promise.all([1, 2, 3].map(() => leasedTurn(colleague)));
    expect(three).toHaveLength(TURNS_AT_ONCE);
  });

  it("and is unknown in another tenant, where the id is that tenant's own", async () => {
    const user = someone();
    const { row } = await leasedTurn(user);
    const other = await turnUser();
    expect(await readTurn(other.db, user.userId, row.id)).toBeNull();
    const same = { ...user.actor };
    expect(await refusal(takeLease(other.db, same, row.id))).toBeInstanceOf(NotFoundError);
    const own = await insertTurn(other.db, same, newTurn({ id: row.id, text: 'Theirs' }));
    expect(own).toMatchObject({ created: true, row: { text: 'Theirs', attempts: 1 } });
    expect((await readTurn(user.db, user.userId, row.id))?.text).toBe(row.text);
  });

  it('or is refused by the database without a word of what it held', async () => {
    const user = someone();
    for (const over of [{ text: `${'x'.repeat(8_000)}SECRET-7` }, { text: 'SECRET-7\0' }]) {
      const error = (await refusal(leasedTurn(user, over))) as TurnNotStoredError;
      expect(error).toBeInstanceOf(TurnNotStoredError);
      const all = Object.getOwnPropertyNames(error).map((k) => String(Reflect.get(error, k)));
      expect(all.join('\n')).not.toContain('SECRET-7');
    }
  });

  it('and first entries that are too large are `calls_full`, with nothing stored', async () => {
    const user = someone();
    // Below the limit for JSON.stringify, past it for `jsonb`.
    const input = Array.from({ length: 1_000 }, () => 1e300);
    const turn = newTurn({ calls: [{ ...read, input }] });
    expect(await refusal(insertTurn(user.db, user.actor, turn))).toMatchObject({
      name: 'TurnFullError',
      code: 'calls_full',
    });
    expect(await readTurn(user.db, user.userId, turn.id)).toBeNull();
  });
});

describe('an error of the database', () => {
  const marker = 'SECRET-8';
  /** Everything the error holds, the members a console would not show too. */
  const heldBy = (error: unknown) =>
    Object.getOwnPropertyNames(error)
      .map((key) => JSON.stringify(Reflect.get(error as object, key)))
      .join('\n');

  it('that refuses the data says nothing of it, whichever call it came from', async () => {
    const user = someone();
    const { lease } = await leasedTurn(user);
    const of = { calls: [], id: marker };
    const calls: [string, () => Promise<unknown>][] = [
      ['readTurn', () => readTurn(user.db, user.userId, marker)],
      ['takeLease', () => takeLease(user.db, user.actor, marker)],
      ['takeLease, user', () => takeLease(user.db, { ...user.actor, userId: marker }, newId())],
      ['cancelTurn', () => cancelTurn(user.db, user.actor, marker)],
      ['addCalls', () => add(user, { ...lease, turnId: marker })],
      ['saveTurn', () => save(user, lease, { yesProposalId: marker })],
      ['lockLeft', () => save(user, left(user, marker), { state: 'failed' })],
      ['leftTurns', () => leftTurns(user.db, marker, { olderThanMs: 0, limit: 1 })],
      ['hasRoom', () => user.db.read((tx) => hasRoom(tx, of, [read]))],
    ];
    for (const [name, call] of calls) {
      const error = await refusal(call());
      expect(error, name).toBeInstanceOf(TurnNotStoredError);
      expect(error, name).toMatchObject({ code: '22P02', constraint: null });
      expect(heldBy(error), name).not.toContain(marker);
    }
  });

  it('that says "busy" stays what it is, without the parameters', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const slow = heldOpen(user, row.id, (tx) => addCalls(tx, lease, [read], {}));
    await slow.ready;
    for (const [setting, code] of [
      ['lock_timeout', '55P03'],
      ['statement_timeout', '57014'],
    ]) {
      const waiting = commitTurn(user.db, user.actor, 'calls', row.id, async (tx) => {
        await tx.query(`set local ${setting} = '50ms'`);
        return addCalls(tx, lease, [read], {});
      });
      const error = await refusal(waiting);
      expect(error).toMatchObject({ name: 'PostgresError', code });
      expect(error).not.toHaveProperty('parameters');
      expect(error).not.toHaveProperty('args');
      expect(heldBy(error)).not.toContain(row.id);
    }
    slow.finish();
    await slow.done;
  });

  it.each(['40P01', '40001', '57P01', 'CONNECTION_CLOSED', undefined])(
    'with the code %s is passed on as the same error',
    async (code) => {
      const user = someone();
      const { row, lease } = await leasedTurn(user);
      const failure = Object.assign(new Error('lost'), { code });
      for (const key of ['parameters', 'args']) {
        Object.defineProperty(failure, key, { value: [marker], configurable: true });
      }
      const change = commitTurn(user.db, user.actor, 'calls', row.id, (tx) =>
        addCalls({ ...tx, query: () => Promise.reject(failure) }, lease, [read], {}),
      );
      expect(await refusal(change)).toBe(failure);
      expect(heldBy(failure)).not.toContain(marker);
    },
  );
});

describe('looks in one transaction', () => {
  it('each see what was committed before them, and end with the error of one of them', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const seen = await readTogether(user.db, async (db) => {
      const first = await readTurn(db, user.userId, row.id);
      // Another connection, while this transaction is open.
      await cancelTurn(user.db, user.actor, row.id);
      return [first, await readTurn(db, user.userId, row.id)];
    });
    expect(seen.map((one) => one?.state)).toEqual(['working', 'cancelled']);
    const lost = readTogether(user.db, async (db) => [await ownTurn(db, lease)]);
    await expect(lost).rejects.toMatchObject({ name: 'TurnLostError', why: 'cancelled' });
  });

  it('take no write', async () => {
    const user = someone();
    const { row } = await leasedTurn(user);
    const writes = readTogether(user.db, (db) => cancelTurn(db, user.actor, row.id));
    await expect(writes).rejects.toThrow('not from getTenantDb');
    expect(await readTurn(user.db, user.userId, row.id)).toMatchObject({ state: 'working' });
  });
});

describe('the lease', () => {
  it('counts the calls that held it: 0 without one, then 1', async () => {
    const user = someone();
    const held = await Promise.all([1, 2, 3].map(() => leasedTurn(user)));
    const { row, lease } = await insertTurn(user.db, user.actor, newTurn());
    expect({ lease, attempts: row.attempts, leaseId: row.leaseId, until: row.leaseUntil }).toEqual({
      lease: null,
      attempts: 0,
      leaseId: null,
      until: null,
    });
    expect(await takeLease(user.db, user.actor, row.id)).toEqual({ none: 'room' });
    await releaseTurn(user.db, user.actor, held[0]?.lease as Lease, nothingLeft());
    expect(await takeLease(user.db, user.actor, row.id)).toMatchObject({ row: { attempts: 1 } });
  });

  it('is given to one of ten that ask at once', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    const all = await Promise.all(
      Array.from({ length: 10 }, () => takeLease(user.db, user.actor, row.id)),
    );
    expect(all.filter((r) => 'lease' in r)).toHaveLength(1);
    expect(all.filter((r) => 'none' in r && r.none === 'held')).toHaveLength(9);
    expect((await readTurn(user.db, user.userId, row.id))?.attempts).toBe(2);
  });

  it('is on three turns of a user at most: ten sent at once', async () => {
    const user = someone();
    const all = await Promise.all(
      Array.from({ length: 10 }, () => insertTurn(user.db, user.actor, newTurn())),
    );
    expect(all.map((r) => r.created)).toEqual(Array.from({ length: 10 }, () => true));
    expect(all.filter((r) => r.lease)).toHaveLength(3);
    expect(all.map((r) => r.row.attempts).sort()).toEqual([0, 0, 0, 0, 0, 0, 0, 1, 1, 1]);
    // A colleague is not held back by them.
    expect((await leasedTurn(someone())).lease).toBeTruthy();
  });

  it('is on three turns at most: ten taken at once, and a fourth when one is given back', async () => {
    const user = someone();
    const turns = await Promise.all(
      Array.from({ length: 10 }, () => insertTurn(user.db, user.actor, newTurn())),
    );
    for (const { lease } of turns) {
      if (lease) await releaseTurn(user.db, user.actor, lease, nothingLeft());
    }
    const all = await Promise.all(turns.map(({ row }) => takeLease(user.db, user.actor, row.id)));
    const got = all.flatMap((r) => ('lease' in r ? [r.lease] : []));
    expect(got).toHaveLength(3);
    expect(all.filter((r) => 'none' in r && r.none === 'room')).toHaveLength(7);
    const waiting = turns[all.findIndex((r) => 'none' in r)]?.row.id as string;
    expect(await takeLease(user.db, user.actor, waiting)).toEqual({ none: 'room' });
    await releaseTurn(user.db, user.actor, got[0] as Lease, nothingLeft());
    expect(await takeLease(user.db, user.actor, waiting)).toHaveProperty('lease');
    // One whose time is over frees its place too.
    await leaseOver(user, got[1]?.turnId as string);
    expect(await insertTurn(user.db, user.actor, newTurn())).toHaveProperty('lease.leaseId');
  });

  it('is given without room to a turn that is being counted, which nobody can take for so long', async () => {
    const user = someone();
    expect(await insertTurn(user.db, user.actor, newTurn({ counting: true }))).toMatchObject({
      waits: false,
      row: { attempts: 1 },
    });
    for (let i = 0; i < 2; i += 1) await leasedTurn(user);
    const fourth = await insertTurn(user.db, user.actor, newTurn({ counting: true }));
    expect(fourth).toMatchObject({ waits: true, lease: { turnId: fourth.row.id } });
    expect(await takeLease(user.db, user.actor, fourth.row.id)).toEqual({ none: 'held' });
    // Given back it is a turn that waits, as one that was stored without a lease.
    await releaseTurn(user.db, user.actor, fourth.lease as Lease, nothingLeft({ unused: true }));
    expect(await takeLease(user.db, user.actor, fourth.row.id)).toEqual({ none: 'room' });
    expect(await readTurn(user.db, user.userId, fourth.row.id)).toMatchObject({
      state: 'working',
      attempts: 0,
      leaseId: null,
    });
  });

  it('is not given again at once for turns that were cancelled: their model may still run', async () => {
    const user = someone();
    const three = await Promise.all([1, 2, 3].map(() => leasedTurn(user)));
    const { row: waiting } = await insertTurn(user.db, user.actor, newTurn());
    for (const { row } of three) await cancelTurn(user.db, user.actor, row.id);
    expect(await insertTurn(user.db, user.actor, newTurn())).toMatchObject({ lease: null });
    expect(await takeLease(user.db, user.actor, waiting.id)).toEqual({ none: 'room' });
    const [first] = three.map(({ row }) => row.id) as [string];
    await changeRow(user, first, `updated_at = now() - interval '${STEP_MS - 2_000} ms'`);
    expect(await insertTurn(user.db, user.actor, newTurn())).toMatchObject({ lease: null });
    await cancelledBefore(user, first);
    expect(await insertTurn(user.db, user.actor, newTurn())).toHaveProperty('lease.leaseId');
    // One place was free, not three.
    expect(await insertTurn(user.db, user.actor, newTurn())).toMatchObject({ lease: null });
  });

  it('is not kept from others by the end of a turn cancelled long ago', async () => {
    const user = someone();
    for (let n = 0; n < TURNS_AT_ONCE; n += 1) {
      const { row } = await leasedTurn(user);
      await proposalOf(user, row.id);
      await cancelTurn(user.db, user.actor, row.id);
      await cancelledBefore(user, row.id);
      await save(user, left(user, row.id), { state: 'cancelled', ...EMPTIED });
    }
    expect(await insertTurn(user.db, user.actor, newTurn())).toHaveProperty('lease.leaseId');
  });

  it('does not wait for a slow write of a turn, nor makes the user’s other turns wait', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const other = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, other.lease, nothingLeft());
    // Its lease is over, so a take that did not skip the row would wait for the write.
    await leaseOver(user, row.id);
    const slow = heldOpen(user, row.id, (tx) => addCalls(tx, lease, [read], {}));
    await slow.ready;
    let writing = true;
    const written = slow.done.finally(() => {
      writing = false;
    });
    const late = setTimeout(slow.finish, 2_000);
    const taking = takeLease(user.db, user.actor, row.id);
    expect(await takeLease(user.db, user.actor, other.row.id)).toHaveProperty('lease');
    expect(await insertTurn(user.db, user.actor, newTurn())).toHaveProperty('lease.leaseId');
    expect(await taking).toEqual({ none: 'held' });
    expect(writing).toBe(true);
    clearTimeout(late);
    slow.finish();
    await written;
  });

  it('counts what a transaction that is still open has given', async () => {
    const user = someone();
    await leasedTurn(user);
    await leasedTurn(user);
    const { row, lease } = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    // The third place goes in a transaction that stays open; the next one waits for its end.
    const [ready, finish] = [gate(), gate()];
    const first = commitChange(user.db, {
      actor: user.actor,
      action: 'test.open',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(
          `select pg_advisory_xact_lock(hashtextextended(
             'assistant.turns:' || ($1::uuid)::text || ':' || ($2::uuid)::text, 0))`,
          [tx.tenantId, user.userId],
        );
        await tx.query(
          `update tenant.assistant_turns set lease_id = $3::uuid,
                  lease_until = now() + interval '40 seconds'
            where tenant_id = $1::uuid and id = $2::uuid`,
          [tx.tenantId, row.id, newId()],
        );
        ready.open();
        await finish.opened;
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.opened', payload: {} }],
    });
    await ready.opened;
    let settled = false;
    const second = insertTurn(user.db, user.actor, newTurn()).finally(() => {
      settled = true;
    });
    await pause(150);
    expect(settled).toBe(false);
    finish.open();
    await first;
    expect(await second).toMatchObject({ created: true, lease: null });
  });

  it('is not given for a held, an ended, a cancelled or an expired turn', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const take = () => takeLease(user.db, user.actor, row.id);
    expect(await take()).toEqual({ none: 'held' });
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    await changeRow(user, row.id, "created_at = now() - interval '1 day', expires_at = now()");
    expect(await take()).toEqual({ none: 'ended' });
    expect(await insertTurn(user.db, user.actor, newTurn({ id: row.id }))).toMatchObject({
      created: false,
      lease: null,
      row: { pastExpiry: true },
    });
    await changeRow(user, row.id, "created_at = now(), expires_at = now() + interval '1 day'");
    expect(await take()).toHaveProperty('lease');
    for (const state of ['done', 'stopped', 'failed', 'cancelled']) {
      await changeRow(user, row.id, `state = '${state}', lease_id = null, lease_until = null`);
      expect(await take(), state).toEqual({ none: 'ended' });
    }
    expect((await readTurn(user.db, user.userId, row.id))?.attempts).toBe(2);
  });

  it('names what stands in the way, also when three others are held', async () => {
    const user = someone();
    const held = await leasedTurn(user);
    await leasedTurn(user);
    await leasedTurn(user);
    const { row } = await insertTurn(user.db, user.actor, newTurn());
    expect(await takeLease(user.db, user.actor, held.row.id)).toEqual({ none: 'held' });
    expect(await takeLease(user.db, user.actor, row.id)).toEqual({ none: 'room' });
    await changeRow(user, row.id, "state = 'done'");
    expect(await takeLease(user.db, user.actor, row.id)).toEqual({ none: 'ended' });
  });
});

describe('a call that lost its turn', () => {
  /** Every write there is by a lease, each in a change of its own. */
  const writes = (user: TurnUser, lease: Lease): [string, () => Promise<unknown>][] => [
    ['addCalls', () => add(user, lease, [read], { counters: { steps: 1 }, ...noted('t', ids(1)) })],
    ['saveTurn', () => save(user, lease, { permit: { state: 'asked' } })],
    ['the end', () => save(user, lease, { state: 'done', ...EMPTIED })],
    ['releaseTurn', () => releaseTurn(user.db, user.actor, lease, nothingLeft({ calls: [read] }))],
  ];

  it('writes nothing after another call took it', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await leaseOver(user, row.id);
    // Past its time, but nobody took it: still its own.
    expect(await add(user, lease)).toMatchObject({ calls: [{ n: 1 }] });
    const next = await takeLease(user.db, user.actor, row.id);
    expect(next).toMatchObject({ row: { attempts: 2, calls: [{ n: 1 }], leaseLeftMs: 40_000 } });
    const before = await storedRow(user, row.id);
    const trail = await trailOf(user, row.id);
    for (const [name, write] of writes(user, lease)) expect(await why(write()), name).toBe('lease');
    expect(await storedRow(user, row.id)).toEqual(before);
    expect(await trailOf(user, row.id)).toEqual(trail);
  });

  it('writes nothing after it gave the lease back, was cancelled, or ended the turn', async () => {
    const user = someone();
    const ends: [string, (l: Lease) => Promise<unknown>][] = [
      ['lease', (l) => releaseTurn(user.db, user.actor, l, nothingLeft())],
      ['cancelled', (l) => cancelTurn(user.db, user.actor, l.turnId)],
      ['ended', (l) => save(user, l, { state: 'done' })],
      [
        'ended',
        (l) =>
          asOwner(
            user.tenantId,
            'delete from tenant.assistant_turns where tenant_id = $1 and id = $2',
            [l.turnId],
          ),
      ],
    ];
    for (const [reason, end] of ends) {
      const { row, lease } = await leasedTurn(user);
      await end(lease);
      const before = await storedRow(user, row.id);
      for (const [name, write] of writes(user, lease)) {
        expect(await why(write()), `${name} after ${reason}`).toBe(reason);
      }
      expect(await storedRow(user, row.id)).toEqual(before);
    }
  });

  it('writes nothing when the cancel comes between its look and its write', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    for (const [name, write] of [
      ['addCalls', (tx) => addCalls(tx, lease, [read], { counters: { tokens: 9 } })],
      ['saveTurn', (tx) => saveTurn(tx, lease, { state: 'done' })],
    ] as [string, (tx: TenantWriteTx) => Promise<TurnRow>][]) {
      await changeRow(
        user,
        row.id,
        `state = 'working', lease_id = '${lease.leaseId}', lease_until = now() + interval '40 s'`,
      );
      const change = commitTurn(user.db, user.actor, 'calls', row.id, async (tx) => {
        // A write of the same transaction that must go with it.
        await tx.query(INSERT_PROPOSAL, [tx.tenantId, ...proposalParams(user, row.id, 'running')]);
        const [seen] = await tx.query<{ state: string }>(
          'select state from tenant.assistant_turns where tenant_id = $1 and id = $2',
          [tx.tenantId, row.id],
        );
        expect(seen?.state).toBe('working');
        // On another connection, committed before the write below.
        expect(await cancelTurn(user.db, user.actor, row.id)).toMatchObject({ state: 'cancelled' });
        return write(tx);
      });
      expect(await why(change), name).toBe('cancelled');
      expect(await readTurn(user.db, user.userId, row.id)).toMatchObject({
        state: 'cancelled',
        calls: [],
        tokens: 0,
        leaseId: null,
      });
      const proposals = await asOwner(
        user.tenantId,
        'select 1 from tenant.ai_proposals where tenant_id = $1 and turn_id = $2',
        [row.id],
      );
      expect(proposals, name).toEqual([]);
    }
  });

  it('keeps what it wrote while another waited for the turn', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await leaseOver(user, row.id);
    const slow = heldOpen(user, row.id, (tx) => addCalls(tx, lease, [read], {}));
    await slow.ready;
    // The other does not wait for it: the turn is held, and free once the write is done.
    expect(await takeLease(user.db, user.actor, row.id)).toEqual({ none: 'held' });
    slow.finish();
    await slow.done;
    expect(await takeLease(user.db, user.actor, row.id)).toMatchObject({
      row: { attempts: 2, calls: [{ n: 1 }] },
    });
    expect(await why(add(user, lease))).toBe('lease');
  });

  it.each([
    ['state', `state = 'done'`],
    ['lease', `lease_id = '${newId()}'`],
  ])('cannot write past a changed %s, even if the lock were missing', async (_, sets) => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const before = await storedRow(user, row.id);
    const change = commitTurn(user.db, user.actor, 'calls', row.id, (tx) => {
      // Between the look under the lock and the update; what another call would have done.
      const query: TenantWriteTx['query'] = async (sql, params) => {
        if (sql.startsWith('update tenant.assistant_turns')) {
          await tx.query(
            `update tenant.assistant_turns set ${sets} where tenant_id = $1 and id = $2`,
            [tx.tenantId, row.id],
          );
        }
        return tx.query(sql, params);
      };
      return addCalls({ ...tx, query }, lease, [read], {});
    });
    expect(await why(change)).toBe('lease');
    expect(await storedRow(user, row.id)).toEqual(before);
  });
});

describe('the entries of a turn', () => {
  it('are numbered and joined, with what was used, read and shown', async () => {
    const user = someone();
    const { lease } = await leasedTurn(user);
    const [a, b, c] = ids(3) as [string, string, string];
    const part = { kind: 'proposal' as const, proposalId: a };
    await add(user, lease, [read, { ...read, outcome: 'forbidden' }], {
      counters: { steps: 1, toolCalls: 2, tokens: 1_000, costMicroUsd: 40 },
      parts: [part],
      cutSteps: 1,
      ...noted('deal', [a, b]),
    });
    const row = await add(user, lease, [{ name: 'propose_update', input: undefined, outcome: a }], {
      counters: { steps: 1, toolCalls: 1, tokens: 500, costMicroUsd: 2, saves: 1 },
      parts: [{ ...part, proposalId: b }],
      cutSteps: 0,
      grounds: { grounds: { deal: [b, c], person: [a] }, overflow: false },
    });
    expect(row).toMatchObject({
      calls: [
        { n: 1, ...read },
        { n: 2, ...read, outcome: 'forbidden' },
        { n: 3, name: 'propose_update', input: null, outcome: a },
      ],
      parts: [part, { ...part, proposalId: b }],
      steps: 2,
      toolCalls: 3,
      tokens: 1_500,
      costMicroUsd: 42,
      saves: 1,
      cutSteps: 0,
      grounds: { deal: [a, b, c], person: [a] },
      groundsOverflow: false,
      attempts: 1,
      leaseId: lease.leaseId,
    });
  });

  it('leave nothing when their transaction rolls back', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const before = await storedRow(user, row.id);
    const change = commitTurn(user.db, user.actor, 'calls', row.id, async (tx) => {
      const written = await addCalls(tx, lease, [read], {
        counters: { steps: 1, tokens: 7 },
        ...noted('deal', ids(3)),
      });
      expect(written).toMatchObject({ steps: 1, tokens: 7, calls: [{ n: 1 }] });
      throw new Error('stop');
    });
    expect(await refusal(change)).toEqual(new Error('stop'));
    expect(await storedRow(user, row.id)).toEqual(before);
  });

  it('keep 200 grounds, and an overflow for good', async () => {
    const user = someone();
    const { lease } = await leasedTurn(user);
    const all = ids(MAX_GROUNDS);
    await add(user, lease, [], noted('deal', all.slice(0, 150)));
    // Ids that are there already take no room.
    let row = await add(user, lease, [], noted('deal', all));
    expect(row).toMatchObject({ grounds: { deal: all }, groundsOverflow: false });
    row = await add(user, lease, [], noted('person', ids(1)));
    expect(row).toMatchObject({ grounds: { deal: all }, groundsOverflow: true });
    row = await add(user, lease, [], noted('deal', all.slice(0, 1)));
    expect(row?.groundsOverflow).toBe(true);
    // An overflow the call had itself counts without a single id.
    const other = await leasedTurn(user);
    row = await add(user, other.lease, [], { grounds: { grounds: {}, overflow: true } });
    expect(row).toMatchObject({ grounds: {}, groundsOverflow: true });
  });

  it('fill `calls` to its last byte, and past it are refused before the database refuses', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    // Many small members: `jsonb` writes a space after each colon and comma, about a fifth more.
    const many = Object.fromEntries(Array.from({ length: 16_000 }, (_, i) => [`k${i}`, i % 10]));
    const entry = (input: unknown): NewCall => ({ name: 'use_action', input, outcome: 'read' });
    const sizeOf = async () => {
      const [found] = await asOwner<{ n: number }>(
        user.tenantId,
        `select octet_length(calls::text) as n from tenant.assistant_turns
          where tenant_id = $1 and id = $2`,
        [row.id],
      );
      return Number(found?.n);
    };
    await add(user, lease, [entry(many)]);
    const first = await sizeOf();
    expect(first).toBeGreaterThan(JSON.stringify([{ n: 1, ...entry(many) }]).length * 1.15);
    // What JSON.stringify counts would let this one in; the constraint would not.
    const half = Object.fromEntries(Object.entries(many).slice(0, 7_000));
    const asText = JSON.stringify([entry(many), entry(half)]).length;
    expect(asText).toBeLessThan(CALLS_MAX_BYTES);
    const before = await storedRow(user, row.id);
    const full = (await refusal(add(user, lease, [entry(half)]))) as TurnFullError;
    expect(full).toMatchObject({ name: 'TurnFullError', code: 'calls_full' });
    const now = (await readTurn(user.db, user.userId, row.id)) as TurnRow;
    const room = (input: unknown) => user.db.read((tx) => hasRoom(tx, now, [entry(input)]));
    expect(await room(half)).toBe(false);
    expect(await storedRow(user, row.id)).toEqual(before);
    // Exactly the limit fits, one byte more does not.
    const empty = '[{"n": 2, "name": "use_action", "input": "", "outcome": "read"}]'.length;
    const rest = CALLS_MAX_BYTES - first - empty;
    expect(await room('x'.repeat(rest + 1))).toBe(false);
    expect(await refusal(add(user, lease, [entry('x'.repeat(rest + 1))]))).toMatchObject({
      code: 'calls_full',
    });
    expect(await room('x'.repeat(rest))).toBe(true);
    await add(user, lease, [entry('x'.repeat(rest))]);
    expect(await sizeOf()).toBe(CALLS_MAX_BYTES);
    expect(await refusal(add(user, lease))).toMatchObject({ code: 'calls_full' });
    // A write without entries still passes: the counters of a full turn are not lost.
    expect(await add(user, lease, [], { counters: { tokens: 3 } })).toMatchObject({ tokens: 3 });
  });

  it('measure numbers and parts as the database writes them', async () => {
    const user = someone();
    const { lease } = await leasedTurn(user);
    // Four characters each in JSON, 301 in `jsonb`.
    const long = Array.from({ length: 1_000 }, () => 1e300);
    expect(await refusal(add(user, lease, [{ ...read, input: long }]))).toMatchObject({
      code: 'calls_full',
    });
    const part = { kind: 'proposal' as const, proposalId: 'p'.repeat(CALLS_MAX_BYTES) };
    expect(await refusal(add(user, lease, [], { parts: [part] }))).toMatchObject({
      code: 'calls_full',
    });
  });

  it('are not measured while no number in them could fill `calls`, and always near it', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    // The number that grows most: 6 characters in JSON, 326 in `jsonb`.
    const least = (n: number) => ({ ...read, input: Array.from({ length: n }, () => 5e-324) });
    const said: string[] = [];
    const add2 = async (n: number) => {
      said.length = 0;
      return commitTurn(user.db, user.actor, 'calls', row.id, (tx) => {
        const query = ((sql, params) => {
          said.push(sql);
          return tx.query(sql, params);
        }) as typeof tx.query;
        return addCalls({ ...tx, query }, lease, [least(n)], {});
      });
    };
    const isMeasured = () => said.some((sql) => sql.includes('octet_length'));
    // As many as go in unmeasured take less than the limit in the database.
    await add2(560);
    expect(isMeasured()).toBe(false);
    const [stored] = await asOwner<{ n: number }>(
      user.tenantId,
      `select octet_length(calls::text) as n from tenant.assistant_turns
        where tenant_id = $1 and id = $2`,
      [row.id],
    );
    expect(Number(stored?.n)).toBeGreaterThan(180_000);
    expect(Number(stored?.n)).toBeLessThan(CALLS_MAX_BYTES);
    // What the turn holds already counts.
    expect(await refusal(add2(300))).toMatchObject({ code: 'calls_full' });
    expect(isMeasured()).toBe(true);
    await add2(100);
    expect(isMeasured()).toBe(true);
  });

  it('are refused as `calls_full` too when a write takes the place of the stored ones', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const before = await storedRow(user, row.id);
    const calls = [{ n: 1, ...read, input: Array.from({ length: 1_000 }, () => 1e300) }];
    const parts = [{ kind: 'proposal' as const, proposalId: 'p'.repeat(CALLS_MAX_BYTES) }];
    for (const patch of [{ calls }, { parts }]) {
      const error = await refusal(save(user, lease, patch));
      expect(error).toMatchObject({ name: 'TurnFullError', code: 'calls_full' });
    }
    expect(await storedRow(user, row.id)).toEqual(before);
    // The new value alone counts, not what it takes the place of.
    const most = [{ ...read, n: 1, input: 'x'.repeat(200_000) }];
    await save(user, lease, { calls: most });
    expect(await save(user, lease, { calls: most })).toMatchObject({ calls: most });
  });

  it('take what a model may write and `jsonb` refuses', async () => {
    const user = someone();
    const { lease } = await leasedTurn(user);
    const input = { 'a\0': 'b\0c', half: 'x\ud800y', whole: '😀', said: '\\u0000' };
    const row = await add(user, lease, [{ ...read, input }]);
    expect(row?.calls[0]?.input).toEqual({
      'a\uFFFD': 'b\uFFFDc',
      half: 'x\uFFFDy',
      whole: '😀',
      said: '\\u0000',
    });
  });
});

describe('a call that goes on', () => {
  it('gives the lease back with its last entries, and the next has it at once', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const [a] = ids(1) as [string];
    await releaseTurn(
      user.db,
      user.actor,
      lease,
      nothingLeft({
        calls: [read],
        counters: { steps: 2, tokens: 70 },
        grounds: { grounds: { deal: [a] }, overflow: false },
        parts: [{ kind: 'proposal', proposalId: a }],
        cutSteps: 1,
      }),
    );
    expect(await readTurn(user.db, user.userId, row.id)).toMatchObject({
      state: 'working',
      code: null,
      leaseId: null,
      leaseUntil: null,
      leaseLeftMs: 0,
      calls: [{ n: 1, ...read }],
      parts: [{ kind: 'proposal', proposalId: a }],
      grounds: { deal: [a] },
      steps: 2,
      tokens: 70,
      cutSteps: 1,
      attempts: 1,
    });
    // One write, so one audit row besides the first.
    expect((await trailOf(user, row.id)).audit.map((r) => r.action)).toEqual([
      'assistant.turn_start',
      'assistant.turn_release',
    ]);
    const next = await takeLease(user.db, user.actor, row.id);
    expect(next).toMatchObject({ row: { attempts: 2 } });
    expect((next as { lease: Lease }).lease.leaseId).not.toBe(lease.leaseId);
  });

  it('is not counted when it was only busy, and never below 0', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    const again = (await takeLease(user.db, user.actor, row.id)) as { lease: Lease; row: TurnRow };
    expect(again.row.attempts).toBe(2);
    await releaseTurn(user.db, user.actor, again.lease, nothingLeft({ unused: true }));
    expect(await readTurn(user.db, user.userId, row.id)).toMatchObject({
      attempts: 1,
      leaseId: null,
    });
    const third = (await takeLease(user.db, user.actor, row.id)) as { lease: Lease };
    await changeRow(user, row.id, 'attempts = 0');
    await releaseTurn(user.db, user.actor, third.lease, nothingLeft({ unused: true }));
    expect((await readTurn(user.db, user.userId, row.id))?.attempts).toBe(0);
  });

  it('keeps that the first model declined, for the rest of the turn', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, lease, nothingLeft({ declined: true }));
    const next = (await takeLease(user.db, user.actor, row.id)) as { lease: Lease; row: TurnRow };
    expect(next.row.code).toBe('declined');
    await releaseTurn(user.db, user.actor, next.lease, nothingLeft());
    expect((await readTurn(user.db, user.userId, row.id))?.code).toBe('declined');
  });

  it('loses nothing when its last write does not fit: the lease stays its own', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    const calls = [{ ...read, input: 'x'.repeat(CALLS_MAX_BYTES) }];
    const release = releaseTurn(user.db, user.actor, lease, nothingLeft({ calls }));
    expect(await refusal(release)).toMatchObject({ code: 'calls_full' });
    expect(await save(user, lease, { state: 'stopped', code: 'calls_full' })).toMatchObject({
      id: row.id,
      state: 'stopped',
      leaseId: null,
    });
  });
});

const OWING = ['proposed', 'running', 'unknown', 'confirmed'] as const;
/** What a turn holds that must not stay (S26). */
const full = {
  text: 'Marker of the text',
  typed: [{ from: 0, to: 3 }],
  place: { typeId: newId() },
  calls: [read],
};

describe('a cancelled turn', () => {
  it('that owes nothing is emptied at once, whoever holds its lease', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user, full);
    await save(user, lease, { permit: { a: 1 }, parts: [{ kind: 'proposal', proposalId: 'p' }] });
    // A decided one, and one of another turn, are nothing to tell.
    await proposalOf(user, row.id, 'dismissed');
    await proposalOf(user, row.id, 'failed');
    await proposalOf(user, newId(), 'confirmed');
    const cancelled = await cancelTurn(user.db, user.actor, row.id);
    expect(cancelled).toMatchObject({ state: 'cancelled', leaseId: null, ...EMPTIED });
    const stored = await storedRow(user, row.id);
    expect(stored).toMatchObject({
      text: '',
      calls: [],
      parts: [],
      permit: null,
      typed: null,
      place: null,
    });
    // Again, it answers the row and writes nothing.
    const trail = await trailOf(user, row.id);
    expect(await cancelTurn(user.db, user.actor, row.id)).toEqual(cancelled);
    expect(await trailOf(user, row.id)).toEqual(trail);
    expect(await leftTurns(user.db, user.userId, { olderThanMs: 0, limit: 5 })).toEqual([]);
    expect(await why(save(user, left(user, row.id), { state: 'cancelled' }))).toBe('ended');
  });

  it.each(OWING)('with a %s proposal keeps its text and is found for its end', async (state) => {
    const user = someone();
    for (const conversationId of [null, newId()]) {
      const { row } = await leasedTurn(user, { ...full, conversationId });
      await proposalOf(user, row.id, state);
      expect(await cancelTurn(user.db, user.actor, row.id)).toMatchObject({
        state: 'cancelled',
        text: full.text,
        place: full.place,
        calls: [{ n: 1 }],
        leaseId: null,
      });
      const found = await leftTurns(user.db, user.userId, { olderThanMs: 120_000, limit: 5 });
      expect(found.map((r) => r.id)).toEqual([row.id]);
      const ended = await save(user, left(user, row.id), { state: 'stopped', ...EMPTIED });
      // Its state stays what the user chose.
      expect(ended).toMatchObject({ state: 'cancelled', text: '', calls: [] });
      // Until the proposal stands in a conversation, that end is still owed.
      expect(await leftTurns(user.db, user.userId, { olderThanMs: 0, limit: 5 })).toHaveLength(1);
      await toldOf(user, row.id);
      expect(await why(save(user, left(user, row.id), { state: 'cancelled' }))).toBe('ended');
      expect(await leftTurns(user.db, user.userId, { olderThanMs: 0, limit: 5 })).toEqual([]);
    }
  });

  it('that owed its end and no longer does is still found, and only emptied', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user, full);
    await proposalOf(user, row.id);
    await cancelTurn(user.db, user.actor, row.id);
    await dismissedOf(user, row.id);
    const found = () => leftTurns(user.db, user.userId, { olderThanMs: 120_000, limit: 5 });
    expect(await found()).toMatchObject([{ id: row.id, text: full.text }]);
    // The call that lost it cannot write it for that.
    expect(await why(add(user, lease))).toBe('cancelled');
    const ended = await save(user, left(user, row.id), { state: 'cancelled', ...EMPTIED });
    expect(ended).toMatchObject({ state: 'cancelled', ...EMPTIED });
    expect(await found()).toEqual([]);
    expect(await why(save(user, left(user, row.id), { state: 'cancelled' }))).toBe('ended');
  });

  it.each([
    ['text', `'x'`],
    ['calls', `'[{}]'`],
    ['parts', `'[{}]'`],
    ['permit', `'{}'`],
    ['typed', `'[]'`],
    ['place', `'{}'`],
  ])('that still holds its %s is found, though it owes nothing', async (column, value) => {
    const user = someone();
    const { row } = await leasedTurn(user);
    await cancelTurn(user.db, user.actor, row.id);
    const found = () => leftTurns(user.db, user.userId, { olderThanMs: 0, limit: 5 });
    expect(await found()).toEqual([]);
    await changeRow(user, row.id, `${column} = ${value}`);
    expect((await found()).map((r) => r.id)).toEqual([row.id]);
    await save(user, left(user, row.id), { state: 'cancelled', ...EMPTIED });
    expect(await found()).toEqual([]);
  });

  it('that owes its end gets one, when a second one waits for the first', async () => {
    const user = someone();
    const { row } = await leasedTurn(user, full);
    await proposalOf(user, row.id);
    await cancelTurn(user.db, user.actor, row.id);
    const end = async (tx: TenantWriteTx) => {
      const ended = await saveTurn(tx, left(user, row.id), { state: 'cancelled', ...EMPTIED });
      await tx.query(
        `update tenant.ai_proposals set conversation_id = $3::uuid, message_seq = 2
          where tenant_id = $1::uuid and turn_id = $2::uuid`,
        [tx.tenantId, row.id, conversationId],
      );
      return ended;
    };
    const conversationId = newId();
    await asOwner(
      user.tenantId,
      `insert into tenant.ai_conversations (tenant_id, id, user_id, title, access_digest, expires_at)
       values ($1::uuid, $2::uuid, $3::uuid, 'Deals', $4, now() + interval '1 day')`,
      [conversationId, user.userId, DIGEST],
    );
    const first = heldOpen(user, row.id, end);
    await first.ready;
    const second = why(commitTurn(user.db, user.actor, 'calls', row.id, end));
    await pause(150);
    first.finish();
    await first.done;
    expect(await second).toBe('ended');
    expect((await trailOf(user, row.id)).audit).toHaveLength(3);
  });

  it('keeps its text for a proposal that is being stored while the cancel waits', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user, full);
    const storing = heldOpen(user, row.id, async (tx) => {
      await lockTurn(tx, lease);
      await tx.query(INSERT_PROPOSAL, [tx.tenantId, ...proposalParams(user, row.id, 'running')]);
      return addCalls(tx, lease, [read], {});
    });
    await storing.ready;
    const cancelling = cancelTurn(user.db, user.actor, row.id);
    await pause(100);
    storing.finish();
    await storing.done;
    expect(await cancelling).toMatchObject({ state: 'cancelled', text: full.text });
    expect(await why(add(user, lease))).toBe('cancelled');
  });

  it('is not made of one that ended: the row is answered as it is', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await save(user, lease, { state: 'done', ...EMPTIED });
    expect(await cancelTurn(user.db, user.actor, row.id)).toMatchObject({ state: 'done' });
    expect((await readTurn(user.db, user.userId, row.id))?.state).toBe('done');
    expect(await cancelTurn(user.db, user.actor, newId())).toBeNull();
  });
});

describe('a turn that no call holds', () => {
  const lock = (user: TurnUser, turnId: string) =>
    commitTurn(user.db, user.actor, 'calls', turnId, (tx) => lockLeft(tx, left(user, turnId)));

  it('is locked for its end when it is free, was never held, or is past its day', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    expect(await why(lock(user, row.id))).toBe('lease');
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    expect(await lock(user, row.id)).toMatchObject({ id: row.id, state: 'working' });
    await Promise.all([1, 2, 3].map(() => leasedTurn(user)));
    const { row: never } = await insertTurn(user.db, user.actor, newTurn());
    expect(await lock(user, never.id)).toMatchObject({ id: never.id, attempts: 0 });
    const other = someone();
    const { row: old } = await leasedTurn(other);
    await changeRow(other, old.id, "created_at = now() - interval '25 hours', expires_at = now()");
    expect(await why(lock(other, old.id))).toBe('lease');
    await leaseOver(other, old.id);
    expect(await lock(other, old.id)).toMatchObject({ id: old.id, pastExpiry: true });
  });

  it('is refused when it was used again since it was found, unless it is past its day', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    const later = (of: TurnUser, turnId: string, freeForMs?: number) =>
      commitTurn(of.db, of.actor, 'calls', turnId, (tx) =>
        lockLeft(tx, { ...left(of, turnId), ...(freeForMs === undefined ? {} : { freeForMs }) }),
      );
    await changeRow(user, row.id, `updated_at = now() - interval '3 min'`);
    const o = { olderThanMs: 120_000, limit: 5 };
    expect(await leftTurns(user.db, user.userId, o)).toHaveLength(1);
    expect(await later(user, row.id, o.olderThanMs)).toMatchObject({ id: row.id });
    // The browser takes it and gives it back before its end comes.
    const taken = (await takeLease(user.db, user.actor, row.id)) as { lease: Lease };
    await releaseTurn(user.db, user.actor, taken.lease, nothingLeft());
    expect(await why(later(user, row.id, o.olderThanMs))).toBe('lease');
    // The caller that ends its own turn asks for no age.
    expect(await later(user, row.id)).toMatchObject({ id: row.id });
    // A lease that has just run out is young as well.
    await takeLease(user.db, user.actor, row.id);
    await leaseOver(user, row.id, 60);
    expect(await why(later(user, row.id, o.olderThanMs))).toBe('lease');
    await leaseOver(user, row.id, 121);
    expect(await later(user, row.id, o.olderThanMs)).toMatchObject({ id: row.id });
    await changeRow(
      user,
      row.id,
      "lease_id = null, lease_until = null, created_at = now() - interval '1 day', expires_at = now()",
    );
    expect(await later(user, row.id, o.olderThanMs)).toMatchObject({ pastExpiry: true });
    // A cancelled one is ended at any age.
    const { row: gone } = await leasedTurn(user);
    await proposalOf(user, gone.id);
    await cancelTurn(user.db, user.actor, gone.id);
    expect(await later(user, gone.id, o.olderThanMs)).toMatchObject({ id: gone.id });
  });

  it('is refused once it ended, is a colleague’s, or is not there', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    expect(await why(lock(someone(), row.id))).toBe('ended');
    expect(await why(lock(user, newId()))).toBe('ended');
    await save(user, left(user, row.id), { state: 'failed', code: 'user_day' });
    expect(await why(lock(user, row.id))).toBe('ended');
    // Not even an open proposal opens an ended turn again.
    await proposalOf(user, row.id);
    expect(await why(lock(user, row.id))).toBe('ended');
  });

  it('gets one end when two write it at once', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    const end = (state: 'stopped' | 'failed') =>
      why(save(user, left(user, row.id), { state, ...EMPTIED }));
    const both = await Promise.all([end('stopped'), end('failed')]);
    expect(both.filter((r) => r === 'ended')).toHaveLength(1);
    expect((await trailOf(user, row.id)).audit).toHaveLength(3);
  });

  it('loses to a call that takes it first, and is not taken after its end', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await leaseOver(user, row.id);
    const ending = heldOpen(user, row.id, (tx) =>
      saveTurn(tx, left(user, row.id), { state: 'stopped', ...EMPTIED }),
    );
    await ending.ready;
    const writing = why(add(user, lease));
    expect(await takeLease(user.db, user.actor, row.id)).toEqual({ none: 'held' });
    ending.finish();
    await ending.done;
    expect(await takeLease(user.db, user.actor, row.id)).toEqual({ none: 'ended' });
    expect(await writing).toBe('ended');
    const second = await leasedTurn(user);
    await leaseOver(user, second.row.id);
    await takeLease(user.db, user.actor, second.row.id);
    expect(await why(lock(user, second.row.id))).toBe('lease');
  });

  it('ends once whatever meets: takes, writes, cancels and ends at the same moment', async () => {
    const user = someone();
    for (let round = 0; round < 15; round += 1) {
      const { row, lease } = await leasedTurn(user, full);
      if (round % 2 === 0) await proposalOf(user, row.id);
      if (round % 3 === 0) await leaseOver(user, row.id);
      const end = (state: 'stopped' | 'cancelled') =>
        refusal(save(user, left(user, row.id), { state, ...EMPTIED }));
      const errors = await Promise.all([
        refusal(add(user, lease)),
        refusal(takeLease(user.db, user.actor, row.id)),
        refusal(cancelTurn(user.db, user.actor, row.id)),
        end('stopped'),
        refusal(releaseTurn(user.db, user.actor, lease, nothingLeft())),
        end('cancelled'),
      ]);
      // A lost turn is the only refusal there is: no deadlock, no constraint.
      const others = errors.filter((e) => e !== 'not refused' && !(e instanceof TurnLostError));
      expect(others).toEqual([]);
      const now = (await readTurn(user.db, user.userId, row.id)) as TurnRow;
      expect(['cancelled', 'stopped']).toContain(now.state);
      expect(now.leaseId).toBeNull();
      const owed = await leftTurns(user.db, user.userId, { olderThanMs: 0, limit: 5 });
      if (owed.length === 0) expect(now).toMatchObject(EMPTIED);
      await toldOf(user, row.id);
      await cancelledBefore(user, row.id);
    }
  });

  it('is only ended, never written while it works', async () => {
    const user = someone();
    const { row, lease } = await leasedTurn(user);
    await releaseTurn(user.db, user.actor, lease, nothingLeft());
    for (const patch of [{ permit: {} }, { state: 'working' as const }]) {
      expect(await refusal(save(user, left(user, row.id), patch))).toBeInstanceOf(TypeError);
    }
  });

  it('is found when it was left for the time asked, the oldest first', async () => {
    const user = someone();
    const [free, over, held, fresh] = await Promise.all(
      [1, 2, 3, 4].map(() => insertTurn(user.db, user.actor, newTurn())),
    ).then((all) => all.map((r) => r.row.id) as [string, string, string, string]);
    const base = 'lease_id = null, lease_until = null, updated_at = now()';
    const lease = `lease_id = '${newId()}'`;
    await changeRow(
      user,
      free,
      `${base} - interval '3 min', created_at = now() - interval '9 min'`,
    );
    await changeRow(
      user,
      over,
      `${lease}, lease_until = now() - interval '3 min', created_at = now() - interval '8 min'`,
    );
    await changeRow(
      user,
      held,
      `${lease}, lease_until = now() + interval '9 s', updated_at = now() - interval '3 min'`,
    );
    await changeRow(user, fresh, `${base} - interval '1 min'`);
    const found = async (olderThanMs: number, limit = 5) =>
      (await leftTurns(user.db, user.userId, { olderThanMs, limit })).map((r) => r.id);
    expect(await found(120_000)).toEqual([free, over]);
    expect(await found(120_000, 1)).toEqual([free]);
    expect(await found(30_000)).toEqual([free, over, fresh]);
    expect(await leftTurns(user.db, newId(), { olderThanMs: 0, limit: 5 })).toEqual([]);
  });
});

describe('the trail of a turn', () => {
  it('holds ids, state, code and numbers, never what was typed or asked', async () => {
    const user = someone();
    const marker = 'SECRET-46';
    const input = { [marker]: marker };
    const place = { pageId: marker };
    const { row, lease } = await leasedTurn(user, {
      text: marker,
      place,
      calls: [{ ...read, input }],
    });
    const part = { kind: 'proposal' as const, proposalId: marker };
    await add(user, lease, [{ ...read, input }], { parts: [part], counters: { steps: 1 } });
    await save(user, lease, { permit: input });
    await releaseTurn(
      user.db,
      user.actor,
      lease,
      nothingLeft({ calls: [{ ...read, input }], parts: [part] }),
    );
    await takeLease(user.db, user.actor, row.id);
    await proposalOf(user, row.id);
    await cancelTurn(user.db, user.actor, row.id);
    await save(user, left(user, row.id), { state: 'cancelled', ...EMPTIED });
    const { audit, events } = await trailOf(user, row.id);
    expect(audit.map((r) => r.action.replace('assistant.turn_', ''))).toEqual([
      'start',
      'calls',
      'calls',
      'release',
      'lease',
      'cancel',
      'calls',
    ]);
    expect(events).toHaveLength(audit.length);
    expect(JSON.stringify({ audit, events })).not.toContain(marker);
    expect(audit[1]).toEqual({
      action: 'assistant.turn_calls',
      object_kind: 'assistant_turn',
      detail: {
        turnId: row.id,
        userId: user.userId,
        conversationId: null,
        state: 'working',
        code: null,
        attempts: 1,
        steps: 1,
        toolCalls: 0,
        saves: 0,
        tokens: 0,
        costMicroUsd: 0,
      },
    });
    expect(new Set(events.map((e) => e.topic))).toEqual(new Set(['assistant.turn']));
    expect(events.at(-1)?.payload).toEqual({
      turnId: row.id,
      userId: user.userId,
      state: 'cancelled',
    });
  });
});
