// A workspace whose subscription ended is deleted by itself, without ever having been closed (track TUI26, step
// TUI26S04b; autobuild/SPEC.md D8): only with the key, told once 7 days before with words of its own, on the day
// that `platform_api.workspace_end` says, and never again once staff hold it. The line itself is in
// ended-line.test.ts. The ends are dated against the real now; the clocks of the hourly part and of the
// runner are set from there.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  DELETION_DUE_RULE,
  DELETION_STUCK_RULE,
  DELETION_UNTOLD_RULE,
  DELETION_WITHHELD_RULE,
} from '../../src/lifecycle/alert-rules.ts';
import { createAutoDeletions } from '../../src/lifecycle/auto.ts';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import { sendDeletionNotices } from '../../src/lifecycle/notice.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import {
  giveBillingUser,
  newTenant,
  plantInvoice,
  quietly,
  runToEnd,
  setAutoDelete,
  storeTenantFile,
  stubStores,
  unique,
  useFakeInbox,
} from './delete-support.ts';
import { endedSince, saveSubscription, sql, standing } from './ended-support.ts';

useFakeInbox();

const DAY = 86_400_000;
const HOUR = 3_600_000;
const PREFIX = unique('ended');
const app = staffApp();
const tenants: string[] = [];
let stores: ReturnType<typeof stubStores>;
let owner: StaffTestSession;

beforeAll(async () => {
  stores = stubStores();
  owner = await signInStaff('owner');
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await sql('delete from platform.tenant_operations where tenant_id = any($1::uuid[])', [tenants]);
});

interface Workspace {
  id: string;
  email: string;
  /** Since when it is gone. */
  gone: Date;
}
/** A workspace that ended so many days ago, with a stored file and a person to tell. */
async function workspace(days: number, key = true): Promise<Workspace> {
  const { tenantId: id } = await newTenant('end', 'active');
  tenants.push(id);
  await storeTenantFile(stores.objects, id, 'bytes');
  if (key) await setAutoDelete(id);
  const email = await giveBillingUser(id);
  await endedSince(id, days);
  const now = await standing(id);
  expect(now).toMatchObject({ status: 'active', closed_at: null, state: 'shut' });
  return { id, email, gone: new Date(String(now?.gone_at)) };
}
const on = (w: Workspace, days: number, ms = 0) => new Date(w.gone.getTime() + days * DAY + ms);

const hourly = async (now: Date, ...ids: string[]) => {
  const report = await createAutoDeletions()({
    now,
    left: () => 60_000,
    databaseNow: async () => now,
    cursorPrefix: PREFIX,
    tenantIds: ids,
  });
  return report.detail as Record<string, unknown>;
};
type Op = { id: string; state: string; error_code: string | null; day: Date; told: boolean };
const ops = (id: string) =>
  sql<Op>(
    `select id::text as id, state, error_code, notice_sent_at is not null as told, not_before as day
       from platform.tenant_operations where tenant_id = $1::uuid and kind = 'delete'
      order by created_at, id`,
    [id],
  );
const runAt = async (opId: string, now: Date) =>
  (
    await quietly(() =>
      runToEnd(opId, {
        runner: createDeleteRunner({ onlyTables: ['file_objects'], revenue: false }),
        // Its first run is 61 s after the base.
        base: new Date(now.getTime() - 61_000),
        databaseNow: async () => now,
      }),
    )
  ).state;
const untouched = async (id: string): Promise<boolean> =>
  (await sql('select 1 as one from platform.tenants where id = $1::uuid', [id])).length === 1 &&
  existsSync(join(stores.objectsDir, 't', id));
const dayOf = (t: Date): string => t.toISOString().slice(0, 10);

describe('without the key', () => {
  it('nothing is made and nobody is told, 200 days after the end', async () => {
    const w = await workspace(200, false);
    const since = Date.now();
    for (const now of [new Date(), on(w, 400)]) {
      expect(await hourly(now, w.id)).toMatchObject({ created: 0, noticesSent: 0 });
    }
    expect(await ops(w.id)).toEqual([]);
    expect(await readFakeInboxSince(w.email, since)).toEqual([]);
    for (const rule of [
      DELETION_DUE_RULE,
      DELETION_UNTOLD_RULE,
      DELETION_WITHHELD_RULE,
      DELETION_STUCK_RULE,
    ]) {
      expect(await rule.evaluate({ now: on(w, 400), tenantIds: [w.id] }), rule.code).toEqual([]);
    }
    expect(await untouched(w.id)).toBe(true);
  });
});

describe('with the key', () => {
  it('told once 7 days before with the right day, there on day 89, gone on day 90', async () => {
    const w = await workspace(1);
    const since = Date.now();
    expect(await hourly(on(w, 83, -60_000), w.id)).toMatchObject({ created: 0 });
    expect(await hourly(on(w, 83, 1), w.id)).toMatchObject({ created: 1, noticesSent: 1 });
    const [op] = await ops(w.id);
    expect(op).toMatchObject({ state: 'queued', told: true });
    const day = op?.day as Date;
    expect(Math.abs(day.getTime() - on(w, 90).getTime())).toBeLessThan(1_000);
    const [mail, ...more] = await readFakeInboxSince(w.email, since);
    expect(more).toEqual([]);
    expect(mail?.subject).toContain(dayOf(day));
    const text = JSON.stringify(mail);
    // Its own words: it is not closed, and a plan keeps it.
    expect(text).toContain('buy a plan');
    expect(text).toContain('/billing');
    expect(text).not.toContain('is closed.');
    expect(text).not.toContain('{{');
    expect(await hourly(on(w, 84), w.id)).toMatchObject({ created: 0, noticesSent: 0 });
    expect(await readFakeInboxSince(w.email, since)).toHaveLength(1);

    expect(await DELETION_DUE_RULE.evaluate({ now: on(w, 84), tenantIds: [w.id] })).toHaveLength(1);
    expect(await runAt(String(op?.id), on(w, 89))).toBe('queued');
    expect(await standing(w.id)).toMatchObject({ status: 'active', closed_at: null });
    expect(await untouched(w.id)).toBe(true);
    expect(await runAt(String(op?.id), on(w, 90, 60_000))).toBe('done');
    expect(await untouched(w.id)).toBe(false);
  });

  it('who pays after he was told keeps everything, and the waiting deletion is withdrawn', async () => {
    const w = await workspace(84);
    await hourly(new Date(), w.id);
    expect(await ops(w.id)).toMatchObject([{ state: 'queued', told: true }]);
    await saveSubscription(w.id, unique('sub_'), 'active');
    expect(await hourly(new Date(), w.id)).toMatchObject({ cancelled: 1, created: 0 });
    expect(await ops(w.id)).toMatchObject([{ state: 'cancelled', error_code: 'not_closed' }]);
    expect(await untouched(w.id)).toBe(true);
  });

  it('who pays right before his mail goes is not told that his workspace will be deleted', async () => {
    const w = await workspace(84);
    await hourly(new Date(), w.id);
    await sql(
      'update platform.tenant_operations set notice_sent_at = null where tenant_id = $1::uuid',
      [w.id],
    );
    const since = Date.now();
    const report = await sendDeletionNotices(
      { now: new Date(), left: () => 60_000, tenantIds: [w.id] },
      {},
      {
        failed: () => false,
        // The last question before the mail takes its time.
        ask: async () => {
          await saveSubscription(w.id, unique('sub_'), 'active');
          return false;
        },
      },
    );
    expect(report).toMatchObject({ sent: 0, failed: 0 });
    expect(await readFakeInboxSince(w.email, since)).toEqual([]);
  });

  it('one that owes is not gone, whatever its key and however long', async () => {
    const w = await workspace(200);
    await sql(
      `update platform.tenant_billing set past_due_since = now() - interval '230 days' where tenant_id = $1::uuid`,
      [w.id],
    );
    expect(await standing(w.id)).toMatchObject({ gone_at: null });
    expect(await hourly(new Date(), w.id)).toMatchObject({ created: 0, noBillingUser: 0 });
    expect(await ops(w.id)).toEqual([]);
  });

  it('the one that is gone longest comes first, closed or shut', async () => {
    const [late, early] = [await workspace(100), await workspace(120)];
    await sql(
      `update platform.tenants set status = 'closed', closed_at = now() - interval '110 days' where id = $1::uuid`,
      [late.id],
    );
    const between = await workspace(115);
    await hourly(new Date(), late.id, early.id, between.id);
    const rows = await sql<{ id: string }>(
      `select o.tenant_id::text as id from platform.tenant_operations o
        where o.tenant_id = any($1::uuid[]) order by o.id`,
      [[late.id, early.id, between.id]],
    );
    expect(rows.map((r) => r.id)).toEqual([early.id, between.id, late.id]);
  });
});

describe('what holds it', () => {
  /** Time passes: the deletions of it were made so many days earlier. */
  const earlier = (id: string, days: number) =>
    sql(
      `update platform.tenant_operations
          set created_at = created_at - make_interval(days => $2::int),
              finished_at = finished_at - make_interval(days => $2::int)
        where tenant_id = $1::uuid`,
      [id, days],
    );
  /** It paid, and ended anew 84 days ago: what held it was of the time before. */
  async function endsAnew(w: Workspace) {
    await earlier(w.id, 100);
    await endedSince(w.id, 84);
    expect(await hourly(new Date(), w.id)).toMatchObject({ created: 1, noticesSent: 1 });
    expect((await ops(w.id)).at(-1)).toMatchObject({ state: 'queued', told: true });
  }

  it('staff cancelled it: no hour makes another, until it ended anew', async () => {
    const w = await workspace(95);
    await hourly(new Date(), w.id);
    const [op] = await ops(w.id);
    const res = await app.call(
      'lifecycle.cancel',
      { operationId: op?.id, reason: 'asked by phone' },
      owner.cookie,
    );
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    for (const hours of [0, 1, 24 * 30]) {
      const now = new Date(Date.now() + hours * HOUR);
      expect(await hourly(now, w.id)).toMatchObject({ created: 0, noticesSent: 0 });
    }
    expect(await ops(w.id)).toMatchObject([{ state: 'cancelled', error_code: 'staff' }]);
    await endsAnew(w);
  });

  it('it has a posted document: held, named to staff, and not made again until it ended anew', async () => {
    const w = await workspace(95);
    await plantInvoice(w.id, 'posted');
    const since = Date.now();
    expect(await hourly(new Date(), w.id)).toMatchObject({ created: 0, withheld: 1 });
    for (const hours of [1, 24 * 30]) {
      const detail = await hourly(new Date(Date.now() + hours * HOUR), w.id);
      expect(detail).toMatchObject({ created: 0, noticesSent: 0 });
      expect(detail).not.toHaveProperty('withheld');
    }
    expect(await ops(w.id)).toMatchObject([{ state: 'cancelled', error_code: 'posted_documents' }]);
    expect(await readFakeInboxSince(w.email, since)).toEqual([]);
    const named = async () =>
      (await DELETION_WITHHELD_RULE.evaluate({ now: new Date(), tenantIds: [w.id] })).length;
    expect(await named()).toBe(1);
    await earlier(w.id, 100);
    await endedSince(w.id, 84);
    // Of the time before: a new one is made, and held for the same reason.
    expect(await named()).toBe(0);
    expect(await hourly(new Date(), w.id)).toMatchObject({ withheld: 1 });
    expect(await ops(w.id)).toHaveLength(2);
  });

  it('nobody can be told: staff are, once its day has passed', async () => {
    const w = await workspace(95);
    await sql(
      'update platform.tenant_billing set billing_user_id = null where tenant_id = $1::uuid',
      [w.id],
    );
    expect(await hourly(new Date(), w.id)).toMatchObject({ created: 0, noBillingUser: 1 });
    expect(
      await DELETION_UNTOLD_RULE.evaluate({ now: new Date(), tenantIds: [w.id] }),
    ).toMatchObject([{ subjectId: w.id, params: { day: dayOf(on(w, 90)) } }]);
  });
});
