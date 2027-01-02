// The sweep tells the workspace nothing (autobuild/SPEC.md Q47.9 and Q47.14): after a run that
// marked, deleted, forgot and stamped, an admin with every grant finds no row of it in `audit.list`
// or in its export, nor do staff who act as one, while the reader of the staff side has every row of it.
import {
  AUDIT_LOG_SOURCE,
  decodeAuditCursor,
  getTenantDb,
  type Json,
  readAuditPage,
} from '@erp/db';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { forgetPersonal } from '../../src/personal/forget.ts';
import { testApp } from '../../src/testing.ts';
import { rowsOf } from '../notifications/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { createPersonalWorld, type Person, type PersonalWorld } from './support.ts';
import {
  auditOf,
  daysAgo,
  didOf,
  dropQueue,
  leaver,
  openQueue,
  runSweep,
  type SweepTenant,
  seedUsers,
  stateOf,
  thingsPart,
} from './sweep-support.ts';

const HOUR = 3_600_000;
const DIDS = ['delete', 'delete', 'forget', 'forget', 'forget', 'mark', 'stamp'];

interface Item {
  id: string;
  action: string;
  objectId: string;
  detail: Json;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
}

let w: PersonalWorld;
let t: SweepTenant;
/** The users whose rows the sweep and the erasure touched. */
let users: string[];
/** The ids of every row of the log the sweep and an erasure wrote, as the table has them. */
let written: string[];

beforeAll(async () => {
  resetJobs();
  await openQueue();
  w = await createPersonalWorld(['audit.log']);
  const { tenantId, db } = w.a;
  t = { tenantId, db, member: w.colleague.userId };
  const parts = [thingsPart(2)];
  const left = await leaver(t);
  const gone = await leaver(t, { goneSince: daysAgo(40), things: ['a'] });
  await seedUsers(t, [t.member], { things: ['kept', 'lost', 'lost'] });
  users = [left, gone, t.member];
  expect(await runSweep(t, { parts })).toMatchObject({ outcome: 'done', commits: DIDS.length });
  // The control: the run did each of the four things.
  expect((await didOf(t)).sort()).toEqual(DIDS);
  await forgetPersonal(tenantId, left, { parts });
  expect(Object.keys(await stateOf(t))).toEqual([t.member]);
  written = (
    await rowsOf<{ id: string }>(
      tenantId,
      `select a.id from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = 'personal.changed'`,
      [tenantId],
    )
  ).map((row) => row.id);
  expect(written).toHaveLength(DIDS.length + 2);
}, 240_000);
afterAll(async () => {
  await dropQueue();
  resetJobs();
  await removeSupportStaff();
}, 60_000);

/** Every row of `ask`, page by page. */
async function walk(ask: (input: object) => Promise<{ status: number; data: unknown }>) {
  const seen: Item[] = [];
  let cursor: string | null = null;
  do {
    const res = await ask({ limit: 100, ...(cursor ? { cursor } : {}) });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const page = res.data as Page;
    seen.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return seen;
}

/** The reader has rows, none of them of the sweep or the erasure, and none that speaks of one. */
function expectNothing(seen: readonly Item[]): void {
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter((row) => written.includes(row.id))).toEqual([]);
  expect(seen.filter((row) => row.action.startsWith('personal.'))).toEqual([]);
  expect(seen.filter((row) => ['sweep', 'erasure'].includes(row.objectId))).toEqual([]);
}

describe('the audit log after a sweep and an erasure', () => {
  it('quiet sweep: audit.list shows the admin nothing, nor staff who act as one', async () => {
    for (const who of [w.owner, w.support]) {
      expectNothing(await walk((input) => w.call(who, 'audit.list', input)));
      const asked = await w.call(who, 'audit.list', { action: 'personal.changed', limit: 100 });
      expect(asked.data).toEqual({ items: [], nextCursor: null });
    }
  });

  it('quiet sweep: the export of the log holds nothing of it, in both formats', async () => {
    const app = testApp();
    const file = async (who: Person, format: string) => {
      const query = new URLSearchParams({
        from: new Date(Date.now() - 24 * HOUR).toISOString(),
        to: new Date(Date.now() + HOUR).toISOString(),
        format,
      });
      const res = await app.as(who, who.host).get(`/api/audit/export?${query}`);
      expect(res.status).toBe(200);
      return res.text();
    };
    for (const who of [w.owner, w.support]) {
      const lines = (await file(who, 'jsonl')).split('\n').filter(Boolean);
      expectNothing(lines.map((line) => JSON.parse(line) as Item));
      const csv = await file(who, 'csv');
      expect(csv).toContain(lines.length > 0 ? (JSON.parse(String(lines[0])) as Item).id : 'a row');
      for (const id of written) expect(csv).not.toContain(id);
      expect(csv).not.toContain('personal.changed');
    }
  });

  it('quiet sweep: the reader of the staff side has every row, and none says whom or how many', async () => {
    const all: { id: string; action: string; object_id: string; detail: unknown }[] = [];
    let cursor: string | null = null;
    do {
      const after = cursor === null ? null : decodeAuditCursor(cursor);
      const page: Awaited<ReturnType<typeof readAuditPage>> = await getTenantDb(
        t.tenantId,
        'admin',
      ).read((tx) => readAuditPage(tx, {}, after, 100, { reader: 'staff' }));
      all.push(...page.rows);
      cursor = page.nextCursor;
    } while (cursor !== null);
    const seen = all.filter((row) => row.action === 'personal.changed');
    expect(seen.map((row) => row.id).sort()).toEqual([...written].sort());
    const dids = seen.map((row) => (row.detail as { did: string }).did).sort();
    expect(dids).toEqual([...DIDS, 'forget', 'forget'].sort());
    expect(new Set(seen.map((row) => row.object_id))).toEqual(new Set(['sweep', 'erasure']));
    const text = JSON.stringify([seen, await auditOf(t)]);
    for (const user of users) expect(text).not.toContain(user);
  });
});
