// T11ES02b (autobuild/steps/T11E-contract.md sections 4 and 9, Q11.60): the rollback of a rollout.
// The shared `rollbackUpgrade` refuses `not_upgraded` for a newest version that is no upgrade and
// for one that is not `expectVersion`; `rollbackRollout` refuses a `running` rollout
// (`rollout_running`) and one whose lease is held (`rollout_busy`); a rollout of one applied tenant
// rolls it back to its previous pins, the target becomes `rolled_back` and the lease is released.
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

  it('rollbackUpgrade never takes back what was written after it looked at the newest version', async () => {
    const { tenantId: own } = await createTestTenant();
    try {
      const db = getTenantDb(own);
      await commitVersion(db, staff, {
        source: 'provision',
        expectedVersion: null,
        pins: [{ templateId, version: 1 }],
        doc: { schemaVersion: 1, objects: [] },
      });
      const [upgraded] = await applyUpgrade([own], { templateId, version: 2 }, staff);
      expect(upgraded).toMatchObject({ ok: true, version: 2 });

      // Somebody publishes right after the versions were read, before the lock is taken.
      let looked = false;
      const between = getTenantDb(own);
      const read = between.read.bind(between);
      vi.spyOn(between, 'read').mockImplementation(async (fn) => {
        const answer = await read(fn);
        if (!looked) {
          looked = true;
          const draft = await getDraft(db);
          const ops = [
            add(newId(), 'page', 'x_later', {
              title: { en: 'Published later' },
              params: [],
              vars: [],
              root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Later' } } },
            }),
          ];
          const applied = await applyDraftOps(db, staff, {
            expectedRev: draft?.rev as number,
            ops,
          });
          await publish(db, staff, {
            baseVersion: applied.baseVersion,
            expectedRev: applied.rev,
          });
        }
        return answer;
      });
      await expect(
        rollbackUpgrade(own, staff, { expectVersion: 2, open: () => between }),
      ).rejects.toEqual(conflict('not_upgraded'));
      expect(looked).toBe(true);
      const published = await getPublished(db);
      expect(published).toMatchObject({ version: 3, source: 'publish' });
      expect(published?.doc.objects.map((o) => o.key)).toContain('x_later');
    } finally {
      await purgeTenant(own);
    }
  });

  it('running is rollout_running, a held lease rollout_busy; an applied tenant is rolled back', async () => {
    const db = getTenantDb(tenantId);
    const id = (
      await createRollout(
        { templateId, version: 2, selector: { tenantIds: [tenantId] }, observeMinutes: 0 },
        staff,
      )
    ).id;
    // Planning: nothing applied, nothing to roll back.
    expect(await rollbackRollout(id, staff)).toEqual({ rolledBack: 0, refused: [], left: 0 });
    await platform(
      `insert into platform.rollout_targets
         (rollout_id, tenant_id, wave, state, from_version, config_version, planned_at, applied_at)
       values ($1::uuid, $2::uuid, 1, 'applied', 1, 2, now(), now())`,
      [id, tenantId],
    );
    await platform(`update platform.rollouts set state = 'running' where id = $1::uuid`, [id]);
    await expect(rollbackRollout(id, staff)).rejects.toEqual(conflict('rollout_running'));
    const holder = newId();
    await platform(
      `update platform.rollouts set state = 'paused', lease_until = now() + interval '1 minute',
              cursor = jsonb_set(cursor, '{holder}', to_jsonb($2::text))
        where id = $1::uuid`,
      [id, holder],
    );
    await expect(rollbackRollout(id, staff)).rejects.toEqual(conflict('rollout_busy'));
    expect((await listVersions(db))[0]).toMatchObject({ version: 2, source: 'upgrade' });

    await platform(
      `update platform.rollouts set state = 'done', lease_until = null, cursor = cursor - 'holder'
        where id = $1::uuid`,
      [id],
    );
    expect(await rollbackRollout(id, staff)).toEqual({ rolledBack: 1, refused: [], left: 0 });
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
    expect(await rollbackRollout(id, staff)).toEqual({ rolledBack: 0, refused: [], left: 0 });
  });
});
