// T11DS01: the claims of the fleet tick on `platform.job_cursors` (contract section 2). Two
// processes are two real connections (`withConn`), never a lock taken by the test: `claimSlot`
// moves a slot for one caller only, two walks over the same pages take each page once, a lease
// is taken by one holder and released only by it, and a cursor that is not JSON starts afresh.
// The file's own cursor prefix and tenants; its cursor rows and tenants are removed afterwards.

import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  claimPage,
  claimSlot,
  readCursor,
  releaseLease,
  takeLease,
} from '../../src/fleet/cursors.ts';
import { FLEET_STOP_MARGIN_MS, type FleetPart, runFleetTick } from '../../src/fleet/tick.ts';

const PREFIX = `t11d_cur${newId().replaceAll('-', '').slice(-10)}`;
const NOW = new Date('2026-12-17T14:05:00.000Z');
const tenants: string[] = [];

/** Two connections of the admin role, as two processes would have. */
const twoConnections = <T>(fn: (a: SqlRunner, b: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('admin', 'platform', (a) => withConn('admin', 'platform', (b) => fn(a, b)));

beforeAll(async () => {
  for (let i = 0; i < 5; i++) tenants.push((await createTestTenant()).tenantId);
  tenants.sort();
}, 30_000);

afterAll(async () => {
  await withConn('admin', 'platform', (c) =>
    c.query(`delete from platform.job_cursors where name like $1`, [`${PREFIX}.%`]),
  );
  for (const id of tenants) await purgeTenant(id);
}, 30_000);

describe('claimSlot', () => {
  it('moves the cursor to a later slot once; the same or an earlier slot answers false', async () => {
    const name = `${PREFIX}.slot`;
    expect(await claimSlot(name, '2026-12-17T14')).toBe(true);
    expect(await claimSlot(name, '2026-12-17T14')).toBe(false);
    expect(await claimSlot(name, '2026-12-17T13')).toBe(false);
    expect(await claimSlot(name, '2026-12-17T15')).toBe(true);
    expect(await readCursor(name)).toEqual({ slot: '2026-12-17T15' });
  });

  it('for one hour answers true once among concurrent callers on two connections', async () => {
    const name = `${PREFIX}.isolation`;
    await twoConnections(async (a, b) => {
      for (let hour = 10; hour < 20; hour++) {
        const slot = `2026-12-18T${hour}`;
        const answers = await Promise.all([
          claimSlot(name, slot, { db: a }),
          claimSlot(name, slot, { db: b }),
          claimSlot(name, slot, { db: a }),
          claimSlot(name, slot, { db: b }),
        ]);
        expect(answers.filter(Boolean), slot).toHaveLength(1);
      }
    });
  });
});

describe('claimPage', () => {
  const opts = { now: NOW, everySeconds: 900, pageSize: 2 };

  it('walks the active tenants in pages ordered by id, then waits for the next pass', async () => {
    const name = `${PREFIX}.walk`;
    const pages: string[][] = [];
    for (;;) {
      const page = await claimPage(name, { ...opts, tenantIds: tenants });
      if (!page) break;
      pages.push(page);
    }
    expect(pages).toEqual([tenants.slice(0, 2), tenants.slice(2, 4), tenants.slice(4)]);
    // The pass is finished; the next is due 900 seconds after the start of this one.
    const early = new Date(NOW.getTime() + 899_000);
    expect(await claimPage(name, { ...opts, now: early, tenantIds: tenants })).toBeNull();
    const due = new Date(NOW.getTime() + 900_000);
    expect(await claimPage(name, { ...opts, now: due, tenantIds: tenants })).toEqual(
      tenants.slice(0, 2),
    );
  });

  it('a closed tenant is not walked', async () => {
    const closed = await createTestTenant({ status: 'closed' });
    try {
      const page = await claimPage(`${PREFIX}.closed`, {
        ...opts,
        pageSize: 10,
        tenantIds: [closed.tenantId, ...tenants],
      });
      expect(page).toEqual(tenants);
    } finally {
      await purgeTenant(closed.tenantId);
    }
  });

  it('two walkers on two connections take every page exactly once', async () => {
    const name = `${PREFIX}.pages`;
    const taken: string[][] = [];
    await twoConnections(async (a, b) => {
      const walk = async (db: SqlRunner) => {
        for (;;) {
          const page = await claimPage(name, { ...opts, pageSize: 1, tenantIds: tenants, db });
          if (!page) return;
          taken.push(page);
        }
      };
      await Promise.all([walk(a), walk(b), walk(a), walk(b)]);
    });
    expect(taken.flat().sort()).toEqual(tenants);
    expect(taken).toHaveLength(tenants.length);
  });

  it('two fleet ticks at once over the same page part refresh every page exactly once', async () => {
    const refreshed: string[] = [];
    await twoConnections(async (a, b) => {
      const pagePart = (db: SqlRunner): FleetPart => ({
        name: 'health',
        async run(ctx) {
          let units = 0;
          while (ctx.left() >= FLEET_STOP_MARGIN_MS) {
            const page = await claimPage(`${ctx.cursorPrefix}.health`, {
              now: ctx.now,
              everySeconds: 900,
              pageSize: 1,
              ...(ctx.tenantIds ? { tenantIds: ctx.tenantIds } : {}),
              db,
            });
            if (!page) break;
            refreshed.push(...page);
            units++;
          }
          return { ran: units > 0, units };
        },
      });
      const tick = (db: SqlRunner) =>
        runFleetTick({
          budgetMs: 20_000,
          now: NOW,
          cursorPrefix: PREFIX,
          tenantIds: tenants,
          parts: [pagePart(db)],
        });
      const [one, two] = await Promise.all([tick(a), tick(b)]);
      expect((one.parts.health?.units ?? 0) + (two.parts.health?.units ?? 0)).toBe(tenants.length);
    });
    expect([...refreshed].sort()).toEqual(tenants);
  });
});

describe('leases', () => {
  it('is taken by one holder, released only by it, and free again after its time', async () => {
    const name = `${PREFIX}.isolation.running`;
    const later = (s: number) => ({ now: new Date(NOW.getTime() + s * 1000), seconds: 60 });
    expect(await takeLease(name, 'holder-a', later(0))).toBe(true);
    expect(await takeLease(name, 'holder-b', later(1))).toBe(false);
    expect(await releaseLease(name, 'holder-b')).toBe(false);
    expect(await takeLease(name, 'holder-b', later(2))).toBe(false);
    expect(await releaseLease(name, 'holder-a')).toBe(true);
    expect(await releaseLease(name, 'holder-a')).toBe(false);
    expect(await takeLease(name, 'holder-b', later(3))).toBe(true);
    // Not released: free once its 60 seconds ran out.
    expect(await takeLease(name, 'holder-a', later(62))).toBe(false);
    expect(await takeLease(name, 'holder-a', later(64))).toBe(true);
  });

  it('two holders on two connections: one takes it', async () => {
    const name = `${PREFIX}.lease2`;
    await twoConnections(async (a, b) => {
      for (let round = 0; round < 8; round++) {
        const now = new Date(NOW.getTime() + round * 120_000);
        const answers = await Promise.all([
          takeLease(name, `a${round}`, { now, seconds: 60, db: a }),
          takeLease(name, `b${round}`, { now, seconds: 60, db: b }),
        ]);
        expect(answers.filter(Boolean), `round ${round}`).toHaveLength(1);
      }
    });
  });
});

describe('a cursor value that is not JSON', () => {
  it('starts afresh, never fails', async () => {
    const plant = (name: string, text: string) =>
      withConn('admin', 'platform', (c) =>
        c.query(`insert into platform.job_cursors (name, cursor) values ($1, $2)`, [name, text]),
      );
    await plant(`${PREFIX}.bad.slot`, 'not json {');
    expect(await claimSlot(`${PREFIX}.bad.slot`, '2026-12-17')).toBe(true);
    expect(await readCursor(`${PREFIX}.bad.slot`)).toEqual({ slot: '2026-12-17' });

    await plant(`${PREFIX}.bad.page`, '[1, 2]');
    expect(
      await claimPage(`${PREFIX}.bad.page`, {
        now: NOW,
        everySeconds: 900,
        pageSize: 2,
        tenantIds: tenants,
      }),
    ).toEqual(tenants.slice(0, 2));

    await plant(`${PREFIX}.bad.page2`, '{"start": "yesterday", "after": 7, "done": "no"}');
    expect(
      await claimPage(`${PREFIX}.bad.page2`, {
        now: NOW,
        everySeconds: 900,
        pageSize: 2,
        tenantIds: tenants,
      }),
    ).toEqual(tenants.slice(0, 2));

    await plant(`${PREFIX}.bad.lease`, '"held"');
    expect(await takeLease(`${PREFIX}.bad.lease`, 'h', { now: NOW, seconds: 10 })).toBe(true);
  });
});
