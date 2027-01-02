// T11ES02b (autobuild/steps/T11E-contract.md sections 4 and 9, Q11.60): the rollback of a rollout.
// The shared `rollbackUpgrade` refuses `not_upgraded` for a newest version that is no upgrade and
// for one that is not `expectVersion`; `rollbackRollout` refuses a `running` rollout
// (`rollout_running`) and one whose lease is held (`rollout_busy`); a rollout of one applied tenant
// rolls it back to its previous pins and the target becomes `rolled_back`. Each tenant is a staff task (T12HS10),
// done by the pass the call starts; that two calls never take one tenant twice is in `one-off.test.ts`.
// One template of this file's own and one tenant pinned to it, made once; the rollout's states and
// its applied target are written directly (no tick runs). Everything written is deleted.
import type { DraftOp } from '@erp/config';
import {
  applyDraftOps,
  commitVersion,
  getDraft,
  getPublished,
  listVersions,
  publish,
} from '@erp/config/server';
import { getTenantDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { applyUpgrade, rollbackUpgrade } from '../../src/config/upgrade.ts';
import { createRollout, rollbackRollout } from '../../src/fleet/rollouts/index.ts';
import { useOwnDatabase } from '../staff-tasks/beside.ts';
import { addRolloutStaff, requestOf } from './staff.ts';

useOwnDatabase();

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const staff = { userId: null, staffId: newId(), requestId: 't11e-rollback-test' };

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));
const conflict = (reason: string) => expect.objectContaining({ reason });

let templateId = '';
let tenantId = '';

beforeAll(async () => {
  await addRolloutStaff(staff.staffId);
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    templateId = (
      await createTemplate(conn, staff, { key: `t11e_rollback_${SUFFIX}`, name: 'Rollback' })
    ).id;
    const type = newId();
    await saveTemplateDraft(conn, staff, templateId, [
      add(type, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
    await saveTemplateDraft(conn, staff, templateId, [
      add(newId(), 'field', 'code', {
        typeId: type,
        name: { en: 'Code' },
        type: 'text',
        order: 10,
      }),
    ]);
    await publishTemplateVersion(conn, staff, templateId);
  });
  tenantId = (await createTestTenant()).tenantId;
  await commitVersion(getTenantDb(tenantId), staff, {
    source: 'provision',
    expectedVersion: null,
    pins: [{ templateId, version: 1 }],
    doc: { schemaVersion: 1, objects: [] },
  });
}, 30_000);

afterAll(async () => {
  const ids = (
    await platform<{ id: string }>(
      'select id::text as id from platform.rollouts where template_id = $1::uuid',
      [templateId],
    )
  ).map((r) => r.id);
  await platform('delete from platform.rollout_targets where rollout_id = any($1::uuid[])', [ids]);
  await platform('delete from platform.rollouts where id = any($1::uuid[])', [ids]);
  if (tenantId) await purgeTenant(tenantId);
}, 30_000);

describe('rollback of a rollout', () => {
  it('rollbackUpgrade refuses not_upgraded without an upgrade on top or with another version', async () => {
    const db = getTenantDb(tenantId);
    // The newest version is the provision.
    await expect(rollbackUpgrade(tenantId, staff)).rejects.toEqual(conflict('not_upgraded'));
    const [upgraded] = await applyUpgrade([tenantId], { templateId, version: 2 }, staff);
    expect(upgraded).toMatchObject({ ok: true, version: 2 });
    const versions = await listVersions(db);
    // The newest version is an upgrade, but not the one expected.
    await expect(rollbackUpgrade(tenantId, staff, { expectVersion: 3 })).rejects.toEqual(
      conflict('not_upgraded'),
    );
    await expect(rollbackUpgrade(tenantId, staff, { expectVersion: 1 })).rejects.toEqual(
      conflict('not_upgraded'),
    );
    expect(await listVersions(db)).toEqual(versions);
  });

  // A publish that holds the store's lock while the rollback, which saw the upgrade as the newest
  // version, already waits for it: in both forms a tenant's configuration is stored in.
  it.each([1, 2] as const)(
    'rollbackUpgrade never takes back a version published after it looked, storage %i',
    async (storage) => {
      const { tenantId: own } = await createTestTenant();
      try {
        const db = getTenantDb(own);
        await commitVersion(db, staff, {
          source: 'provision',
          expectedVersion: null,
          storage,
          pins: [{ templateId, version: 1 }],
          doc: { schemaVersion: 1, objects: [] },
        });
        const [upgraded] = await applyUpgrade([own], { templateId, version: 2 }, staff);
        expect(upgraded).toMatchObject({ ok: true, version: 2 });
        const { baseVersion, rev: expectedRev } = await applyDraftOps(db, staff, {
          expectedRev: (await getDraft(db))?.rev as number,
          ops: [
            add(newId(), 'page', 'x_later', {
              title: { en: 'Published later' },
              params: [],
              vars: [],
              root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Later' } } },
            }),
          ],
        });
        let holds = (_pid: number) => {};
        const holder = new Promise<number>((resolve) => {
          holds = resolve;
        });
        let letGo = () => {};
        const gate = new Promise<void>((resolve) => {
          letGo = resolve;
        });
        // The caller's check runs last, under the lock.
        const publishing = publish(
          db,
          staff,
          { baseVersion, expectedRev },
          async ({ inTransaction }) => {
            const [row] = await inTransaction((tx) =>
              tx.query<{ pid: number }>('select pg_backend_pid() as pid'),
            );
            holds(Number(row?.pid));
            await gate;
          },
        );
        publishing.catch(() => {});
        const pid = await holder;
        const rolling = rollbackUpgrade(own, staff);
        rolling.catch(() => {});
        try {
          await vi.waitFor(
            async () =>
              expect(
                await withConn('migrator', 'tenant', (c) =>
                  c.query(
                    // Not an index built concurrently by another file, which waits for every open one.
                    `select 1 from pg_locks
                      where not granted and locktype <> 'virtualxid' and $1::int = any(pg_blocking_pids(pid))`,
                    [pid],
                  ),
                ),
              ).toHaveLength(1),
            { timeout: 4_000, interval: 20 },
          );
        } finally {
          letGo();
        }
        expect(await publishing).toMatchObject({ version: 3 });
        await expect(rolling).rejects.toEqual(conflict('not_upgraded'));
        const published = await getPublished(db);
        expect(published).toMatchObject({ version: 3, source: 'publish' });
        expect(published?.doc.objects.map((o) => o.key)).toContain('x_later');
      } finally {
        await purgeTenant(own);
      }
    },
  );

  it('running is rollout_running, a held lease rollout_busy; an applied tenant is rolled back', async () => {
    const db = getTenantDb(tenantId);
    const id = (
      await createRollout(
        { templateId, version: 2, selector: { tenantIds: [tenantId] }, observeMinutes: 0 },
        staff,
      )
    ).id;
    // Planning: nothing applied, nothing to roll back.
    expect(await rollbackRollout(requestOf(staff.staffId), id)).toEqual({
      rolledBack: 0,
      refused: [],
      left: 0,
    });
    await platform(
      `insert into platform.rollout_targets
         (rollout_id, tenant_id, wave, state, from_version, config_version, planned_at, applied_at)
       values ($1::uuid, $2::uuid, 1, 'applied', 1, 2, now(), now())`,
      [id, tenantId],
    );
    await platform(`update platform.rollouts set state = 'running' where id = $1::uuid`, [id]);
    await expect(rollbackRollout(requestOf(staff.staffId), id)).rejects.toEqual(
      conflict('rollout_running'),
    );
    const holder = newId();
    await platform(
      `update platform.rollouts set state = 'paused', lease_until = now() + interval '1 minute',
              cursor = jsonb_set(cursor, '{holder}', to_jsonb($2::text))
        where id = $1::uuid`,
      [id, holder],
    );
    await expect(rollbackRollout(requestOf(staff.staffId), id)).rejects.toEqual(
      conflict('rollout_busy'),
    );
    expect((await listVersions(db))[0]).toMatchObject({ version: 2, source: 'upgrade' });

    await platform(
      `update platform.rollouts set state = 'done', lease_until = null, cursor = cursor - 'holder'
        where id = $1::uuid`,
      [id],
    );
    expect(await rollbackRollout(requestOf(staff.staffId), id)).toEqual({
      rolledBack: 1,
      refused: [],
      left: 0,
    });
    expect(await getPublished(db)).toMatchObject({
      version: 3,
      source: 'rollback',
      pins: [{ templateId, version: 1 }],
    });
    expect((await listVersions(db))[0]).toMatchObject({
      version: 3,
      source: 'rollback',
      note: 'Rollback of the template upgrade',
    });
    const [target] = await platform<{ state: string }>(
      'select state from platform.rollout_targets where rollout_id = $1::uuid',
      [id],
    );
    expect(target?.state).toBe('rolled_back');
    const [rollout] = await platform<{ state: string; lease_until: Date | null; holder: unknown }>(
      `select state, lease_until, cursor -> 'holder' as holder from platform.rollouts
        where id = $1::uuid`,
      [id],
    );
    expect(rollout).toEqual({ state: 'done', lease_until: null, holder: null });
    // Nothing applied is left.
    expect(await rollbackRollout(requestOf(staff.staffId), id)).toEqual({
      rolledBack: 0,
      refused: [],
      left: 0,
    });
  });
});
