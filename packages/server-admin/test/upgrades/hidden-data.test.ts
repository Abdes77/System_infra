// Staff undo nothing that would hide data (configuration.md §7.15, §10.7): the undo of an upgrade, the
// configuration of one tenant and the rollback of a rollout meet the same refusal, in words.
import type { RawLayer } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { insertRawRecord } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  changed,
  emptyBase,
  ownSamples,
  pinOf,
  publishLayer,
} from '../../../config/test/layers/publish.ts';
import { createRollout, rollbackRollout } from '../../src/fleet/rollouts/index.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';

const staff = { userId: null, staffId: newId(), requestId: 'hidden-data-test' };
const base = emptyBase();
const { alpha } = ownSamples();
const LATER = newId();
/** The upgrade brings one more type. */
const alpha2: RawLayer = changed(alpha, 2, (copy) => {
  // biome-ignore lint/suspicious/noExplicitAny: a test reaches into any JSON to change it.
  const { doc, manifest } = copy as any;
  const name = { en: 'Later' };
  const body = { name, pluralName: name, storage: 'json' };
  doc.objects.push({ id: LATER, kind: 'record_type', key: 'alpha_later', rev: 1, body });
  manifest.types[LATER] = 'later';
});
const SENTENCE =
  'You cannot go back to this version. It has no place for 1 entry of Alpha. Choose a later version.';
const REFUSED = {
  code: 'VALIDATION',
  data: { issues: [{ path: `pins.${alpha.key}`, code: 'layer_has_data', message: SENTENCE }] },
};

const app = staffApp();
let owner: StaffTestSession;
let tenantId = '';
let db: TenantDb;
const platform = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
let rolloutId = '';

beforeAll(async () => {
  for (const raw of [base, alpha, alpha2]) await publishLayer(raw);
  owner = await signInStaff('owner');
  tenantId = (await createTestTenant()).tenantId;
  db = getTenantDb(tenantId);
  const doc = { schemaVersion: 2, objects: [] };
  await commitVersion(db, staff, {
    ...{ source: 'provision', expectedVersion: null, pins: [pinOf(base), pinOf(alpha)], doc },
  });
  await commitVersion(db, staff, {
    ...{ source: 'upgrade', expectedVersion: 1, pins: [pinOf(base), pinOf(alpha2)], doc },
  });
  const type = { id: LATER, key: 'alpha_later', storage: 'json' as const, fields: [] };
  await insertRawRecord(db, LATER, {}, { schema: { types: [type] } });
}, 30_000);

afterAll(async () => {
  await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', [
    rolloutId || newId(),
  ]);
  await platform('delete from platform.rollouts where id = $1::uuid', [rolloutId || newId()]);
  if (tenantId) await purgeTenant(tenantId);
}, 30_000);

describe('data in what an upgrade brought', () => {
  it('upgrades.rollback is refused in words', async () => {
    const { status, data } = await app.call('upgrades.rollback', { tenantId }, owner.cookie);
    expect(status).toBe(422);
    expect(data).toMatchObject(REFUSED);
  });

  it('tenantConfig.rollback is refused in words', async () => {
    const input = { tenantId, toVersion: 1 };
    const { status, data } = await app.call('tenantConfig.rollback', input, owner.cookie);
    expect(status).toBe(422);
    expect(data).toMatchObject(REFUSED);
  });

  it('the rollback of a rollout lists the tenant with its sentence and changes nothing', async () => {
    const { id } = await createRollout(
      { ...pinOf(alpha2), selector: { tenantIds: [tenantId] }, observeMinutes: 0 },
      staff,
    );
    rolloutId = id;
    await platform(
      `insert into platform.rollout_targets
         (rollout_id, tenant_id, wave, state, from_version, config_version, planned_at, applied_at)
       values ($1::uuid, $2::uuid, 1, 'applied', 1, 2, now(), now())`,
      [id, tenantId],
    );
    await platform(`update platform.rollouts set state = 'done' where id = $1::uuid`, [id]);
    expect(await rollbackRollout(id, staff)).toEqual({
      rolledBack: 0,
      refused: [{ tenantId, code: 'layer_has_data', message: SENTENCE }],
      left: 0,
    });
    const targets = await platform(
      'select state from platform.rollout_targets where rollout_id = $1::uuid',
      [id],
    );
    expect(targets).toEqual([{ state: 'applied' }]);
    expect(await getPublished(db)).toMatchObject({ version: 2, source: 'upgrade' });
  });
});
