// A firing acts as the schedule's owner with the rights the owner has now (T09FS08,
// docs/design/part-09.md 2.43): who left or lost the grant pauses it, a lost right on the type or a
// field stops it before the outside call, and a right lost after it stops the import.
import { AUDIT_LOG_SOURCE } from '@erp/db';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRows } from '../datasources/workspace.ts';
import {
  F,
  type FireWorld,
  fireWorld,
  R,
  replyOf,
  rowsOf,
  type Scheduled,
  THING,
  tag,
} from './fire-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.setConfig({ testTimeout: 60_000 });

let x: FireWorld;
beforeAll(async () => {
  x = await fireWorld();
}, 180_000);
beforeEach(() => x.reset());
afterAll(() => x?.close(), 60_000);

const fresh = () => `f8o-${tag()}`;

/** Paused with this code by a firing that called nobody and imported nothing. */
async function expectPaused(s: Scheduled, code: string): Promise<void> {
  expect(await x.row(s.id)).toMatchObject({
    status: 'paused',
    lastCode: code,
    nextAt: null,
    outboxId: null,
    ownerUserId: x.anna.userId,
  });
  expect(await x.pending(s.id)).toEqual([]);
  expect(await x.imports(s.id)).toEqual([]);
  expect(s.requests()).toBe(0);
}

describe('the owner at the firing', () => {
  it('F8-14 lost the grant: paused, owner_no_grant, no request', async () => {
    const s = await x.schedule(replyOf(rowsOf(fresh(), 2)));
    await x.hold(x.anna, R.writer);
    expect(await x.fire(s.id)).toBe('done');
    await expectPaused(s, 'owner_no_grant');
  });

  for (const [what, role, code] of [
    ['the right to create', R.updater, 'forbidden'],
    ['the sight of a mapped field', R.hidden, 'unknown_field'],
    ['the right to write a mapped field', R.readonly, 'field_readonly'],
  ] as const) {
    it(`F8-15 lost ${what}: ${code}, no request, nothing written, armed`, async () => {
      const prefix = fresh();
      const s = await x.schedule(replyOf(rowsOf(prefix, 2)));
      await x.hold(x.anna, role);
      expect(await x.fire(s.id)).toBe('done');
      const row = await x.row(s.id);
      expect(row).toMatchObject({ status: 'active', lastCode: code });
      expect(await x.pending(s.id)).toEqual([{ id: row.outboxId, at: row.nextAt?.toISOString() }]);
      expect(await x.imports(s.id)).toEqual([]);
      expect(s.requests()).toBe(0);
      await x.work();
      expect(await x.things(prefix)).toEqual([]);

      // The right given back, the next firing imports.
      await x.hold(x.anna, R.editor);
      await x.fire(s.id);
      expect(await x.imports(s.id)).toHaveLength(1);
    });
  }

  it('F8-16 rights lost between the firing and the import: forbidden, nothing written', async () => {
    const prefix = fresh();
    const s = await x.schedule(replyOf(rowsOf(prefix, 2)));
    await x.fire(s.id);
    await x.hold(x.anna, R.updater);
    await x.work();
    const [found] = await x.imports(s.id);
    expect(found).toMatchObject({ status: 'failed', created: 0, updated: 0, chunks: 0 });
    expect(found?.errors.map((e) => e.message)).toEqual(['forbidden']);
    expect(await x.things(prefix)).toEqual([]);
  });

  it('F8-16 every record written has the owner as its creator, whoever asked for the firing', async () => {
    const prefix = fresh();
    const s = await x.schedule(replyOf(rowsOf(prefix, 3)), { matchFieldId: F.code });
    await x.fire(s.id);
    await x.work();
    s.answer(replyOf([...rowsOf(prefix, 3, 'changed'), ...rowsOf(`${prefix}-more`, 1)]));
    await x.queueManual(s.id);
    await x.work();
    const things = await x.things(prefix);
    expect(things).toHaveLength(4);
    const rows = await onRows(
      x.tenantId,
      `select a.action, a.actor_user_id::text as by from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.object_id = any($2::text[])`,
      [things.map((t) => t.id)],
    );
    expect(rows.filter((r) => r.action === 'record.create')).toHaveLength(4);
    expect(rows.filter((r) => r.action === 'record.update')).toHaveLength(3);
    expect(new Set(rows.map((r) => r.by))).toEqual(new Set([x.anna.userId]));
    expect((await x.imports(s.id)).map((i) => i.created_by)).toEqual([
      x.anna.userId,
      x.anna.userId,
    ]);
    expect(await x.row(s.id)).toMatchObject({ typeId: THING, ownerUserId: x.anna.userId });
  });

  // Last: the member does not come back.
  it('F8-13 removed from the workspace: paused, owner_gone, no request', async () => {
    const s = await x.schedule(replyOf(rowsOf(fresh(), 2)));
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        x.tenantId,
        x.anna.userId,
      ]),
    );
    expect(await x.fire(s.id)).toBe('done');
    await expectPaused(s, 'owner_gone');
  });
});
