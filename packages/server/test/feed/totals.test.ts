// T06AS06: totals in memory through `records.totals` (docs/design/part-06.md 2.6, 4.1, 5.1;
// permissions.md §5.2). On a tenant with `changes.feed` an equal request within 60 s computes
// nothing; a write by another member shows once 5 s passed and a poll of `changes.since` saw it
// (the memory's head reads only the process memory of the feed's heads, which a poll refreshes),
// and at once when it went through a request store of this process (which forgets the tenant's
// kept totals); `fresh: true` computes; a preview computes and keeps nothing; a published configuration (a new
// version) computes; a tenant without the feature computes every time.
//
// The memory is this file's own (`setTotalsMemoryForTests`, which isolates the file): its clock
// is moved by the test, never slept on, and it counts the computations per tenant from the key,
// whose first part is the tenant id. Only this file's own tenants are asserted on. The cases that
// wait for a poll to see a write (`settle`) name their own limit: a write is seen once the other files'
// open transactions have ended (`HORIZON_MS`).
import { commitVersion } from '@erp/config/server';
import { HORIZON_CASE_MS, HORIZON_MS, pollUntil } from '@erp/db/testing';
import { createTotalsMemory, type TotalsMemory, type TotalsResult } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accessFor, setTotalsMemoryForTests } from '../../src/context.ts';
import { feedHeads } from '../../src/feed/heads.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

/** A case waits at most twice. */
const CASE_MS = HORIZON_MS + HORIZON_CASE_MS;
const actor = { userId: null, staffId: null, requestId: 'feed-totals-test' };
const COUNT = { typeId: DEAL, measures: [{ fn: 'count' }] };

/** The memory's clock: moved by the test only. */
let clock = Date.now();
const inner = createTotalsMemory({ now: () => clock });
/** Per tenant: how often the memory was asked, and how often a total was computed through it. */
const asked = new Map<string, number>();
const computed = new Map<string, number>();
const tenantOfKey = (key: string): string => key.split(':')[0] ?? '';
const bump = (map: Map<string, number>, key: string) =>
  map.set(tenantOfKey(key), (map.get(tenantOfKey(key)) ?? 0) + 1);
const memory: TotalsMemory = {
  read: (key, head) => inner.read(key, head),
  write: (key, head, result) => inner.write(key, head, result),
  run(key, head, compute) {
    bump(asked, key);
    return inner.run(key, head, () => {
      bump(computed, key);
      return compute();
    });
  },
  forget: (prefix) => inner.forget(prefix),
  clear: () => inner.clear(),
  get size() {
    return inner.size;
  },
};

let w: Workspace;
let plain: Workspace;
let app: ReturnType<typeof testApp>;

beforeAll(async () => {
  setTotalsMemoryForTests(memory);
  w = await crmWorkspace();
  plain = await crmWorkspace();
  await overrideFeatures(w.tenantId, { 'changes.feed': true, builder: true });
  app = testApp();
}, 60_000);
afterAll(() => {
  setTotalsMemoryForTests(null);
});

async function call(
  ws: Workspace,
  m: Member,
  procedure: string,
  input: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
        ...headers,
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const text = await res.text();
  return { status: res.status, data: text ? (JSON.parse(text) as { json: never }).json : {} };
}

/** The deal count `m` of `ws` is given (`extra`: more of the input, headers). */
async function countAs(
  ws: Workspace,
  m: Member,
  extra: Record<string, unknown> = {},
  headers: Record<string, string> = {},
): Promise<number> {
  const res = await call(ws, m, 'records.totals', { ...COUNT, ...extra }, headers);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  const value = (res.data as unknown as TotalsResult).groups[0]?.values[0];
  expect(typeof value).toBe('number');
  return value as number;
}

/** What `fn` did to the memory for `ws`: how often it was asked and how often it computed. */
async function counting(
  ws: Workspace,
  fn: () => Promise<unknown>,
): Promise<{ asked: number; computed: number }> {
  const a = asked.get(ws.tenantId) ?? 0;
  const c = computed.get(ws.tenantId) ?? 0;
  await fn();
  return {
    asked: (asked.get(ws.tenantId) ?? 0) - a,
    computed: (computed.get(ws.tenantId) ?? 0) - c,
  };
}

/** A deal created by `m` (another member than the one who asks for totals). */
async function createDeal(ws: Workspace, m: Member): Promise<void> {
  const made = await call(ws, m, 'records.create', {
    typeId: DEAL,
    values: { [NAME]: `totals ${Date.now()}`, [STAGE]: 'lead' },
  });
  expect(made.status, JSON.stringify(made.data)).toBe(200);
}

/**
 * A deal created by `m` through a store without the memory, as a job or another server process
 * writes: nothing of this process's totals memory is forgotten, only the feed's ticks tell.
 */
async function writeElsewhere(ws: Workspace, m: Member): Promise<void> {
  const access = await accessFor({
    tenantId: ws.tenantId,
    user: { id: m.userId },
    features: ['core'],
    db: ws.db,
    actor: { userId: m.userId, staffId: null, requestId: 'feed-totals-elsewhere' },
  });
  await access.store.create(DEAL, {
    values: { [NAME]: `elsewhere ${Date.now()}`, [STAGE]: 'lead' } as never,
  });
}

/**
 * Waits (at most `HORIZON_MS`) until a poll of `changes.since` refreshed the feed's heads past the
 * tenant's last write: the head the totals memory compares with is then that write's tick.
 */
async function settle(ws: Workspace): Promise<void> {
  const [row] = await ws.db.read((tx) =>
    tx.query<{ t: string | null }>(
      'select max(txid)::text as t from feed.ticks where tenant_id = $1::uuid',
      [ws.tenantId],
    ),
  );
  const tick = row?.t ? BigInt(row.t) : null;
  let cursor: string | null = null;
  await pollUntil(async () => {
    const res = await call(ws, ws.members.admin, 'changes.since', { cursor });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    cursor = res.data.cursor as string;
    const head = feedHeads.headOf(ws.tenantId);
    return tick === null || (head !== null && head >= tick);
  }, HORIZON_MS);
}

describe('records.totals on a tenant with changes.feed', () => {
  it(
    'computes a second equal request within 60 s nothing',
    async () => {
      await settle(w);
      const admin = w.members.admin;
      let first = 0;
      const one = await counting(w, async () => {
        first = await countAs(w, admin);
      });
      expect(one).toEqual({ asked: 1, computed: 1 });
      clock += 59_000;
      const two = await counting(w, async () => {
        expect(await countAs(w, admin)).toBe(first);
      });
      expect(two).toEqual({ asked: 1, computed: 0 });
      // Another member with the same rule and hidden fields shares the total.
      const three = await counting(w, async () => {
        expect(await countAs(w, w.members.sales)).toBe(first);
      });
      expect(three.computed).toBe(0);
      clock += 1_000;
    },
    CASE_MS,
  );

  it('shows a write by another member through this process in the next total at once', async () => {
    const admin = w.members.admin;
    const before = await countAs(w, admin, { fresh: true });
    await countAs(w, admin);
    await createDeal(w, w.members.sales);
    // The write through a request store forgot the tenant's kept totals in this process.
    const after = await counting(w, async () => {
      expect(await countAs(w, admin)).toBe(before + 1);
    });
    expect(after).toEqual({ asked: 1, computed: 1 });
  });

  it(
    'computes once 5 s passed after a write elsewhere and a poll saw the write',
    async () => {
      await settle(w);
      const admin = w.members.admin;
      const real = await countAs(w, admin, { fresh: true });
      const kept = await countAs(w, admin);
      await writeElsewhere(w, w.members.sales);
      // Younger than 5 s: still the kept total, however far the heads are.
      const young = await counting(w, async () => {
        expect(await countAs(w, admin)).toBe(kept);
      });
      expect(young).toEqual({ asked: 1, computed: 0 });
      clock += 5_000;
      await settle(w);
      const after = await counting(w, async () => {
        expect(await countAs(w, admin)).toBe(real + 1);
      });
      expect(after).toEqual({ asked: 1, computed: 1 });
    },
    CASE_MS,
  );

  it('computes with fresh: true and keeps the memory as it was', async () => {
    const admin = w.members.admin;
    const kept = await countAs(w, admin);
    const real = await countAs(w, admin, { fresh: true });
    await writeElsewhere(w, w.members.sales);
    const fresh = await counting(w, async () => {
      expect(await countAs(w, admin, { fresh: true })).toBe(real + 1);
    });
    // Not through the memory at all.
    expect(fresh).toEqual({ asked: 0, computed: 0 });
    // The kept total is still the one before the write (the clock did not move).
    const again = await counting(w, async () => {
      expect(await countAs(w, admin, { fresh: false })).toBe(kept);
    });
    expect(again).toEqual({ asked: 1, computed: 0 });
  });

  it('computes a preview request and keeps nothing for it', async () => {
    const admin = w.members.admin;
    const kept = await countAs(w, admin);
    const real = await countAs(w, admin, { fresh: true });
    await writeElsewhere(w, w.members.sales);
    const size = inner.size;
    for (const value of ['1', 'live']) {
      const preview = await counting(w, async () => {
        expect(await countAs(w, admin, {}, { 'x-config-preview': value })).toBe(real + 1);
      });
      expect(preview).toEqual({ asked: 0, computed: 0 });
    }
    expect(inner.size).toBe(size);
    // The published answer is still the kept one (the clock did not move).
    expect(await countAs(w, admin)).toBe(kept);
  });

  it('computes the next request after a configuration publish (a new version)', async () => {
    const admin = w.members.admin;
    await countAs(w, admin);
    const before = await countAs(w, admin, { fresh: true });
    const me = await call(w, admin, 'me.get', undefined);
    expect(me.status).toBe(200);
    const version = me.data.configVersion as number;
    await commitVersion(w.db, actor, {
      source: 'upgrade',
      expectedVersion: version,
      pins: [w.pin],
      doc: { schemaVersion: 1, objects: [] },
    });
    const after = await counting(w, async () => {
      // The publish wrote too, but no deal: the same count, computed again under the new version.
      expect(await countAs(w, admin)).toBe(before);
    });
    expect(after).toEqual({ asked: 1, computed: 1 });
    const again = await counting(w, () => countAs(w, admin));
    expect(again).toEqual({ asked: 1, computed: 0 });
  });
});

describe('records.totals on a tenant without changes.feed', () => {
  it('computes every time and never asks the memory', async () => {
    const admin = plain.members.admin;
    const used = await counting(plain, async () => {
      const before = await countAs(plain, admin);
      expect(await countAs(plain, admin)).toBe(before);
      await createDeal(plain, plain.members.sales);
      expect(await countAs(plain, admin)).toBe(before + 1);
    });
    expect(used).toEqual({ asked: 0, computed: 0 });
  });
});
