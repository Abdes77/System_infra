// The store of waiting drafts (T15US03, docs/design/part-15.md R5), on the real database through
// `getTenantDb` and `commitChange`: open and renew, one open wait under concurrency, the due order,
// the delays, exhaustion, the ends, what an ended or renewed wait answers, the hash, and two
// tenants with the same document id. Every case makes its own tenant; times are given, not read.
import {
  commitChange,
  getTenantDb,
  type TenantDb,
  type TenantWriteTx,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, pollUntil, purgeTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../../db/test/contract/support.ts';
import {
  contentHash,
  endWait,
  lockWait,
  nextDelaySeconds,
  nextDueWait,
  type OpenWaitInput,
  openWait,
  openWaitOf,
  postponeWait,
  type TaxWait,
  type WaitEnd,
} from '../../../src/invoicing/tax-waits.ts';

const NOW = new Date('2026-03-02T10:00:00.123Z');
const SECOND = 1000;
const DAY = 86_400 * SECOND;
const after = (ms: number, from = NOW): Date => new Date(from.getTime() + ms);
const HASH = 'a1'.repeat(32);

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

/** Runs `fn` in the transaction of a `commitChange`, as every caller of the store does. */
const change = <T>(db: TenantDb, fn: (tx: TenantWriteTx) => Promise<T>): Promise<T> =>
  commitChange<T>(db, {
    actor: { userId: newId(), staffId: null, requestId: 'test.tax-waits' },
    action: 'test.tax_wait',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: fn,
    audit: () => ({}),
    events: () => [{ topic: 'test.tax_wait', payload: {} }],
  });

const userRef = () => ({ kind: 'user' as const, userId: newId(), roleId: null });
const input = (over: Partial<OpenWaitInput> = {}): OpenWaitInput => ({
  documentId: newId(),
  legalEntityId: newId(),
  principal: userRef(),
  commandId: newId(),
  exchangeRate: null,
  expectedTotal: null,
  contentHash: HASH,
  issue: 'unavailable',
  now: NOW,
  ...over,
});
const open = (db: TenantDb, over: Partial<OpenWaitInput> = {}): Promise<TaxWait> =>
  change(db, (tx) => openWait(tx, input(over)));
const postpone = (db: TenantDb, id: string, now: Date, issue = 'unavailable') =>
  change(db, (tx) => postponeWait(tx, id, { issue, now }));
const end = (db: TenantDb, id: string, how: WaitEnd, now = after(SECOND)) =>
  change(db, (tx) => endWait(tx, id, { ...how, now }));
const lock = (db: TenantDb, seen: TaxWait) => change(db, (tx) => lockWait(tx, seen));

/** All rows of the tenant as stored, ended ones too, in the order they were made. */
const stored = (t: TestTenant) =>
  inTenant('admin', t.target, t.tenantId, (c) =>
    c.query('select * from tenant.invoicing_tax_waits where tenant_id = $1::uuid order by id', [
      t.tenantId,
    ]),
  );
const setAttempts = (t: TestTenant, id: string, attempts: number) =>
  inTenant(
    'admin',
    t.target,
    t.tenantId,
    (c) =>
      c.query(
        'update tenant.invoicing_tax_waits set attempts = $3::int where tenant_id = $1::uuid and id = $2::uuid',
        [t.tenantId, id, attempts],
      ),
    true,
  );

/**
 * Runs `first` in a transaction that stays open until `second`, started after it, waits for a
 * lock that transaction holds; then lets it commit. Answers what `second` answered.
 */
async function raced<T>(
  f: Fixture,
  first: (tx: TenantWriteTx) => Promise<unknown>,
  second: () => Promise<T>,
): Promise<T> {
  let holds: (pid: number) => void = () => {};
  const held = new Promise<number>((resolve) => {
    holds = resolve;
  });
  let release: () => void = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const one = change(f.db, async (tx) => {
    await first(tx);
    const [row] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
    holds(Number(row?.pid));
    await released;
  });
  const pid = await Promise.race([held, one.then(() => Promise.reject(new Error('not held')))]);
  const two = second();
  try {
    await pollUntil(async () => {
      const [row] = await inTenant('admin', f.t.target, f.t.tenantId, (c) =>
        c.query<{ n: number }>(
          'select count(*)::int as n from pg_locks where not granted and $1::int = any(pg_blocking_pids(pid))',
          [pid],
        ),
      );
      return Number(row?.n) > 0;
    });
  } finally {
    release();
    await Promise.allSettled([one, two]);
  }
  await one;
  return two;
}

describe('openWait', () => {
  it('stores a new wait for a user, due after the first delay', async () => {
    const f = await fresh();
    const given = input({
      exchangeRate: '1.0825',
      expectedTotal: { amount: 10_775, currency: 'USD' },
    });
    const wait = await change(f.db, (tx) => openWait(tx, given));
    const { now, issue, ...values } = given;
    expect(wait).toEqual({
      ...values,
      id: expect.any(String),
      attempts: 0,
      requestedAt: now,
      nextAttemptAt: after(300 * SECOND),
      lastIssue: issue,
    });
    expect(await openWaitOf(f.db, given.documentId)).toEqual(wait);
    expect(await change(f.db, (tx) => openWaitOf(tx, given.documentId))).toEqual(wait);
    expect(await openWaitOf(f.db, newId())).toBeNull();
    expect(await stored(f.t)).toMatchObject([
      { id: wait.id, state: 'waiting', created_at: NOW, updated_at: NOW },
    ]);
  });

  it('stores a new wait for a role', async () => {
    const f = await fresh();
    const principal = { kind: 'role' as const, userId: null, roleId: newId() };
    const wait = await open(f.db, { principal });
    expect(wait.principal).toEqual(principal);
    expect(wait.exchangeRate).toBeNull();
    expect(wait.expectedTotal).toBeNull();
    expect(await openWaitOf(f.db, wait.documentId)).toEqual(wait);
  });

  it('renews the open wait of the document with every value of the new request', async () => {
    const f = await fresh();
    const first = await open(f.db, {
      exchangeRate: '1.5',
      expectedTotal: { amount: -5, currency: 'USD' },
    });
    expect(first.expectedTotal).toEqual({ amount: -5, currency: 'USD' });
    expect(await postpone(f.db, first.id, after(300 * SECOND), 'first_issue')).toBe('later');
    const again = input({
      documentId: first.documentId,
      principal: { kind: 'role', userId: null, roleId: newId() },
      exchangeRate: '2.25',
      // The most an amount can be: no digit is lost on the way.
      expectedTotal: { amount: Number.MAX_SAFE_INTEGER, currency: 'EUR' },
      contentHash: 'b2'.repeat(32),
      issue: 'other_issue',
      now: after(DAY),
    });
    const renewed = await change(f.db, (tx) => openWait(tx, again));
    const { now, issue, ...values } = again;
    expect(renewed).toEqual({
      ...values,
      id: first.id,
      attempts: 0,
      requestedAt: now,
      nextAttemptAt: after(DAY + 300 * SECOND),
      lastIssue: issue,
    });
    // Back to a user without a rate or a total: nothing of the role, the rate or the total stays.
    const back = await open(f.db, { documentId: first.documentId, now: after(2 * DAY) });
    expect(back).toMatchObject({ id: first.id, exchangeRate: null, principal: { kind: 'user' } });
    expect(back.principal.roleId).toBeNull();
    expect(back.expectedTotal).toBeNull();
    expect(await stored(f.t)).toMatchObject([{ created_at: NOW, updated_at: after(2 * DAY) }]);
  });

  it('opens a new row when the wait of the document has ended', async () => {
    const f = await fresh();
    const first = await open(f.db);
    await end(f.db, first.id, { state: 'failed', issue: 'not_allowed' });
    const [ended] = await stored(f.t);
    const second = await open(f.db, { documentId: first.documentId, now: after(DAY) });
    expect(second.id).not.toBe(first.id);
    const rows = await stored(f.t);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual(ended);
    expect((await openWaitOf(f.db, first.documentId))?.id).toBe(second.id);
  });
});

describe('two requests at once', () => {
  it('a second open that meets an uncommitted first renews its row', async () => {
    const f = await fresh();
    const documentId = newId();
    const second = await raced(
      f,
      (tx) => openWait(tx, input({ documentId })),
      () => open(f.db, { documentId, now: after(SECOND) }),
    );
    const rows = await stored(f.t);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: second.id, command_id: second.commandId });
    expect(second.requestedAt).toEqual(after(SECOND));
  });

  it('leaves one row whatever the order of many', async () => {
    const f = await fresh();
    for (let round = 0; round < 25; round++) {
      const documentId = newId();
      const waits = await Promise.all(
        [0, 1, 2, 3].map((n) => open(f.db, { documentId, now: after(n * SECOND) })),
      );
      expect(new Set(waits.map((w) => w.id)).size).toBe(1);
    }
    expect(await stored(f.t)).toHaveLength(25);
  });

  it('an open that meets an uncommitted end opens a new row and leaves the ended one', async () => {
    const f = await fresh();
    const first = await open(f.db);
    const second = await raced(
      f,
      (tx) => endWait(tx, first.id, { state: 'done', issue: '', now: after(SECOND) }),
      () => open(f.db, { documentId: first.documentId, now: after(2 * SECOND) }),
    );
    expect(second.id).not.toBe(first.id);
    expect(await stored(f.t)).toMatchObject([
      { id: first.id, state: 'done', command_id: first.commandId },
      { id: second.id, state: 'waiting' },
    ]);
  });

  it('a lock that meets an uncommitted renewal or end answers null', async () => {
    const f = await fresh();
    const seen = await open(f.db);
    const renewal = input({ documentId: seen.documentId, now: after(SECOND) });
    expect(
      await raced(
        f,
        (tx) => openWait(tx, renewal),
        () => lock(f.db, seen),
      ),
    ).toBeNull();
    const renewed = (await openWaitOf(f.db, seen.documentId)) as TaxWait;
    expect(
      await raced(
        f,
        (tx) => endWait(tx, seen.id, { state: 'done', issue: '', now: after(SECOND) }),
        () => lock(f.db, renewed),
      ),
    ).toBeNull();
  });

  it('two postponements at once count two attempts', async () => {
    const f = await fresh();
    const wait = await open(f.db);
    const second = await raced(
      f,
      (tx) => postponeWait(tx, wait.id, { issue: 'unavailable', now: after(SECOND) }),
      () => postpone(f.db, wait.id, after(SECOND)),
    );
    expect(second).toBe('later');
    expect((await openWaitOf(f.db, wait.documentId))?.attempts).toBe(2);
  });
});

describe('nextDueWait', () => {
  it('answers the oldest due wait of a company that is not skipped', async () => {
    const f = await fresh();
    const [down, up] = [newId(), newId()];
    const newest = await open(f.db, { legalEntityId: up, now: after(20 * SECOND) });
    const oldest = await open(f.db, { legalEntityId: down });
    const middle = await open(f.db, { legalEntityId: down, now: after(10 * SECOND) });
    const due = (ms: number, skip: Iterable<string> = []) =>
      nextDueWait(f.db, { now: after(ms), skip });

    expect(await due(300 * SECOND - 1)).toBeNull();
    expect(await due(300 * SECOND)).toEqual(oldest);
    expect(await due(DAY)).toEqual(oldest);
    expect(await due(DAY, new Set([down]))).toEqual(newest);
    expect(await due(319 * SECOND, [down])).toBeNull();
    expect(await due(DAY, [down, up])).toBeNull();

    // A postponed wait goes behind; an ended one is not due.
    await postpone(f.db, oldest.id, after(300 * SECOND));
    expect(await due(DAY)).toEqual(middle);
    await end(f.db, middle.id, { state: 'done', issue: '' });
    expect(await due(DAY)).toEqual(newest);
    await end(f.db, newest.id, { state: 'failed', issue: 'not_allowed' });
    expect((await due(DAY))?.id).toBe(oldest.id);
  });

  it('passes over the waits in skipWaits, alone and together with skip', async () => {
    const f = await fresh();
    const [down, up] = [newId(), newId()];
    const first = await open(f.db, { legalEntityId: up });
    const second = await open(f.db, { legalEntityId: down, now: after(SECOND) });
    const third = await open(f.db, { legalEntityId: up, now: after(2 * SECOND) });
    const due = (skipWaits?: Iterable<string>, skip: Iterable<string> = []) =>
      nextDueWait(f.db, { now: after(DAY), skip, ...(skipWaits && { skipWaits }) });

    expect(await due([first.id])).toEqual(second);
    expect(await due(new Set([first.id, second.id]))).toEqual(third);
    expect(await due([second.id])).toEqual(first);
    // Together: the company takes the second, the id the first; neither list widens the other.
    expect(await due([first.id], [down])).toEqual(third);
    expect(await due([first.id, third.id], [down])).toBeNull();
    expect(await due([second.id], [up])).toBeNull();
    expect(await due([first.id, second.id, third.id])).toBeNull();
    // Left out or empty: as before.
    expect(await due()).toEqual(first);
    expect(await due([])).toEqual(first);
    expect(await due(undefined, [up])).toEqual(second);
  });
});

describe('the delays and the end of the attempts', () => {
  it('doubles from 5 minutes to at most 6 hours', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(nextDelaySeconds)).toEqual([
      300, 600, 1200, 2400, 4800, 9600, 19_200, 21_600, 21_600,
    ]);
  });

  it('adds up to 923,700 seconds over the 48 delays', () => {
    const delays = Array.from({ length: 48 }, (_, n) => nextDelaySeconds(n));
    expect(delays.reduce((a, b) => a + b, 0)).toBe(923_700);
  });

  it('stores the new count and waits the delay of that count', async () => {
    const f = await fresh();
    const wait = await open(f.db);
    let now = after(300 * SECOND);
    for (const [attempts, seconds] of [
      [1, 600],
      [2, 1200],
      [3, 2400],
    ] as const) {
      expect(await postpone(f.db, wait.id, now, `issue_${attempts}`)).toBe('later');
      expect(await openWaitOf(f.db, wait.documentId)).toEqual({
        ...wait,
        attempts,
        nextAttemptAt: after(seconds * SECOND, now),
        lastIssue: `issue_${attempts}`,
      });
      now = after(seconds * SECOND, now);
    }
  });

  it('is exhausted at 48 attempts: counted, still open and due', async () => {
    const f = await fresh();
    const wait = await open(f.db);
    await setAttempts(f.t, wait.id, 46);
    expect(await postpone(f.db, wait.id, after(DAY))).toBe('later');
    const at47 = await openWaitOf(f.db, wait.documentId);
    expect(at47).toMatchObject({ attempts: 47, nextAttemptAt: after(DAY + 21_600 * SECOND) });
    const now = after(2 * DAY);
    expect(await postpone(f.db, wait.id, now, 'last_one')).toBe('exhausted');
    const at48 = { ...at47, attempts: 48, lastIssue: 'last_one' };
    expect(await openWaitOf(f.db, wait.documentId)).toEqual(at48);
    // A caller that stopped before it ended the wait finds it again, and it stays exhausted.
    expect(await nextDueWait(f.db, { now, skip: [] })).toEqual(at48);
    expect(await postpone(f.db, wait.id, now)).toBe('exhausted');
  });

  it('is exhausted 14 days after the request, not after the first one', async () => {
    const f = await fresh();
    const wait = await open(f.db);
    expect(await postpone(f.db, wait.id, after(14 * DAY - 1))).toBe('later');
    expect(await postpone(f.db, wait.id, after(14 * DAY))).toBe('exhausted');
    expect(await openWaitOf(f.db, wait.documentId)).toMatchObject({ attempts: 2 });
    await open(f.db, { documentId: wait.documentId, now: after(14 * DAY) });
    expect(await postpone(f.db, wait.id, after(28 * DAY - 1))).toBe('later');
    expect(await postpone(f.db, wait.id, after(28 * DAY))).toBe('exhausted');
  });
});

describe('endWait and lockWait', () => {
  it.each<WaitEnd>([
    { state: 'done', issue: '' },
    { state: 'done', issue: 'changed' },
    { state: 'done', issue: 'deleted' },
    { state: 'failed', issue: 'not_allowed' },
  ])('ends a wait as $state "$issue", once and for good', async (how) => {
    const f = await fresh();
    const wait = await open(f.db);
    expect(await end(f.db, wait.id, how)).toBe(true);
    const rows = await stored(f.t);
    expect(rows).toMatchObject([
      { state: how.state, last_issue: how.issue, attempts: 0, updated_at: after(SECOND) },
    ]);

    expect(await openWaitOf(f.db, wait.documentId)).toBeNull();
    expect(await nextDueWait(f.db, { now: after(DAY), skip: [] })).toBeNull();
    expect(await lock(f.db, wait)).toBeNull();
    expect(await postpone(f.db, wait.id, after(DAY))).toBeNull();
    expect(await end(f.db, wait.id, { state: 'failed', issue: 'late' }, after(DAY))).toBe(false);
    expect(await end(f.db, wait.id, { state: 'done', issue: '' }, after(DAY))).toBe(false);
    expect(await stored(f.t)).toEqual(rows);
  });

  it('locks the wait as it is now, and answers null once it was renewed', async () => {
    const f = await fresh();
    const seen = await open(f.db);
    expect(await lock(f.db, seen)).toEqual(seen);
    await postpone(f.db, seen.id, after(300 * SECOND));
    expect(await lock(f.db, seen)).toMatchObject({ id: seen.id, attempts: 1 });

    // The same command asked again: only the time of the request tells the two apart.
    const same = { documentId: seen.documentId, commandId: seen.commandId };
    const renewed = await open(f.db, { ...same, now: after(1) });
    expect(await lock(f.db, seen)).toBeNull();
    expect(await lock(f.db, renewed)).toEqual(renewed);
    // Another command at the same moment.
    const other = await open(f.db, { documentId: seen.documentId, now: after(1) });
    expect(await lock(f.db, renewed)).toBeNull();
    expect(await lock(f.db, other)).toEqual(other);
  });
});

describe('the issue is a code', () => {
  const bad = ['', 'Bad', '1a', 'a b', 'a-b', 'code\n', 'Card of Jane Doe', 'x'.repeat(101)];

  it.each(bad)('refuses %j everywhere, writes nothing and does not repeat it', async (issue) => {
    const f = await fresh();
    const wait = await open(f.db);
    const before = await stored(f.t);
    for (const call of [
      () => open(f.db, { issue }),
      () => open(f.db, { documentId: wait.documentId, issue }),
      () => postpone(f.db, wait.id, after(DAY), issue),
      () => end(f.db, wait.id, { state: 'failed', issue }),
    ]) {
      await expect(call()).rejects.toThrow(/^tax wait: the issue must be a code$/);
    }
    expect(await stored(f.t)).toEqual(before);
  });

  it('takes a code of 100 characters, and only changed or deleted beside done', async () => {
    const f = await fresh();
    const issue = 'x'.repeat(100);
    const wait = await open(f.db, { issue });
    expect(wait.lastIssue).toBe(issue);
    const done = { state: 'done', issue: 'not_allowed' } as unknown as WaitEnd;
    await expect(end(f.db, wait.id, done)).rejects.toThrow(TypeError);
    expect(await openWaitOf(f.db, wait.documentId)).toEqual(wait);
  });
});

describe('two tenants with the same document id', () => {
  it('neither sees, renews, postpones, locks or ends the wait of the other', async () => {
    const [a, b] = [await fresh(), await fresh()];
    const documentId = newId();
    const legalEntityId = newId();
    const ofA = await open(a.db, { documentId, legalEntityId });
    const rowsOfA = await stored(a.t);

    expect(await openWaitOf(b.db, documentId)).toBeNull();
    expect(await nextDueWait(b.db, { now: after(DAY), skip: [] })).toBeNull();
    const attack = async () => {
      expect(await lock(b.db, ofA)).toBeNull();
      expect(await postpone(b.db, ofA.id, after(DAY))).toBeNull();
      expect(await end(b.db, ofA.id, { state: 'done', issue: '' })).toBe(false);
      expect(await stored(a.t)).toEqual(rowsOfA);
    };
    await attack();

    // B opens its own wait of the same document: a row of its own, A's is not renewed.
    const ofB = await open(b.db, { documentId, legalEntityId, now: after(SECOND) });
    expect(ofB.id).not.toBe(ofA.id);
    await attack();
    expect(await openWaitOf(b.db, documentId)).toEqual(ofB);
    expect(await nextDueWait(b.db, { now: after(DAY), skip: [] })).toEqual(ofB);
    expect(await nextDueWait(a.db, { now: after(DAY), skip: [] })).toEqual(ofA);

    await end(b.db, ofB.id, { state: 'done', issue: '' });
    expect(await openWaitOf(a.db, documentId)).toEqual(ofA);
    expect(await stored(a.t)).toEqual(rowsOfA);
  });
});

describe('contentHash', () => {
  const header = { buyer: { region: 'CA', city: 'Oakland' }, currency: 'USD', rate: null };
  const lines = [
    { id: 'l1', net: 1000, taxClass: 'software' },
    { id: 'l2', net: 250, taxClass: 'goods' },
  ];

  it('is a sha-256 in hex over the canonical JSON', () => {
    // sha256sum of {"header":{"a":1},"lines":[{"id":"x"}]}
    expect(contentHash({ header: { a: 1 }, lines: [{ id: 'x' }] })).toBe(
      'a178951b280e276412c56e18d20bd9eb3fea2ed605b587d5d80c5e5c9780821f',
    );
  });

  it('is equal for another order of keys and lines, and leaves the caller’s lines alone', () => {
    const turned = [
      { taxClass: 'goods', net: 250, id: 'l2' },
      { net: 1000, taxClass: 'software', id: 'l1' },
    ];
    const other = {
      rate: null,
      currency: 'USD',
      buyer: { city: 'Oakland', region: 'CA' },
    };
    expect(contentHash({ lines: turned, header: other })).toBe(contentHash({ header, lines }));
    expect(turned.map((l) => l.id)).toEqual(['l2', 'l1']);
  });

  it('differs for one changed value, a line more or a line less', () => {
    const [l1, l2] = lines as [(typeof lines)[0], (typeof lines)[0]];
    const hashes = [
      { header, lines },
      { header: { ...header, rate: '1' }, lines },
      { header: { ...header, buyer: { ...header.buyer, city: 'Fresno' } }, lines },
      { header, lines: [l1, { ...l2, net: 251 }] },
      {
        header,
        lines: [
          { ...l1, net: 250 },
          { ...l2, net: 1000 },
        ],
      },
      { header, lines: [l1] },
      { header, lines: [l1, l2, { ...l2, id: 'l3' }] },
    ].map(contentHash);
    expect(new Set(hashes).size).toBe(hashes.length);
  });
});
