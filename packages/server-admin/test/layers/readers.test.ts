// The readers of a company's layers in the staff app get the composed text (Q48.804; docs/design/
// part-48.md D3): the plan of an upgrade in its three places, the roles a restore compares, and the
// names an import profile is judged by. The tenant is pinned to a base and a sample module, whose texts
// hold placeholders for words; it has no pack, so the words are the neutral ones.
// Version 2 changes one text: a plan against the raw version would list every object with a word.
import type { ChangeItem, Pin } from '@erp/config';
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  changed,
  emptyBase,
  objectOf,
  ownSamples,
  pinOf,
  publishLayer,
} from '../../../config/test/layers/publish.ts';
import { planTenantUpgrade } from '../../src/config/upgrade.ts';
import { createRollout, planRolloutPage } from '../../src/fleet/rollouts/index.ts';
import { publishedObjects } from '../../src/restore/roles.ts';
import { type StaffTestSession, signInStaff, staffApp } from '../../src/testing.ts';
import { bodyWith, newSignature, plantOffer } from '../intake-profiles/support.ts';

const app = staffApp();
const actor = { userId: null, staffId: newId(), requestId: 'layers-readers-test' };
const base = emptyBase();
const { alpha } = ownSamples();
const next = changed(alpha, 2, (copy) => {
  objectOf(copy, 'alpha_units').body.title.en = 'Every $t(words:unit.one)';
});
const target: Pin = pinOf(next);
/** The one change between the two versions, as people see it. */
const PAGE = { key: 'alpha_units', change: 'changed' };

let owner: StaffTestSession;
let tenantId = '';
let rolloutId = '';
let offerId = '';

const platform = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(async () => {
  owner = await signInStaff('owner');
  await publishLayer(base);
  await publishLayer(alpha);
  await publishLayer(next);
  ({ tenantId } = await createTestTenant());
  await commitVersion(getTenantDb(tenantId), actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [pinOf(base), pinOf(alpha)],
    doc: { schemaVersion: 2, objects: [] },
  });
});

afterAll(async () => {
  await platform('delete from platform.intake_profile_offers where id = $1::uuid', [
    offerId || newId(),
  ]);
  await platform('delete from platform.rollout_targets where rollout_id = $1::uuid', [
    rolloutId || newId(),
  ]);
  await platform('delete from platform.rollouts where id = $1::uuid', [rolloutId || newId()]);
  await purgeTenant(tenantId);
});

describe('the readers of the staff app', () => {
  it('reader: the plan of an upgrade compares composed texts', async () => {
    const { current, plan } = await planTenantUpgrade(tenantId, target);
    const shown = JSON.stringify([current.layers, plan.items]);
    expect(shown).toContain('All units');
    expect(shown).not.toContain('$t(words:');
    expect(plan.items).toMatchObject([PAGE]);
    expect(plan.pins).toEqual([pinOf(base), target]);
    expect(plan.issues).toEqual([]);
  });

  it('reader: upgrades.plan lists what people will see', async () => {
    const answer = await app.call('upgrades.plan', { tenantIds: [tenantId], target }, owner.cookie);
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    const [result] = (answer.data as { results: { items: ChangeItem[] }[] }).results;
    expect(result).toMatchObject({ ok: true, from: pinOf(alpha), to: target, issues: [] });
    expect(result?.items).toMatchObject([PAGE]);
  });

  it('reader: the plan of a rollout is made of the layers of each company', async () => {
    const made = await createRollout(
      { ...target, selector: { tenantIds: [tenantId] } } as Parameters<typeof createRollout>[0],
      actor,
    );
    rolloutId = made.id;
    const page = await planRolloutPage(made.id, {
      now: new Date(),
      holder: null,
      left: () => 1_000,
    });
    expect(page).toMatchObject({ planned: 1, blocked: 0, skipped: 0 });
    const [row] = await platform(
      'select state, summary from platform.rollout_targets where rollout_id = $1::uuid',
      [made.id],
    );
    const summary = { added: 0, changed: 1, removed: 0, kept: 0, merged: 0 };
    expect(row).toEqual({ state: 'planned', summary });
  });

  it('reader: a restore compares the roles as they are composed', async () => {
    const side = await publishedObjects(getTenantDb(tenantId));
    const clerk = side?.objects.find((o) => o.key === 'alpha_clerk');
    expect(clerk?.body).toMatchObject({ name: { en: 'Units clerk' } });
    // The rule for a type of a module that is not there is left out.
    const own = side?.objects.filter((o) => o.kind === 'record_type').map((o) => o.id);
    const { rules } = (clerk?.body ?? { rules: {} }) as { rules: object };
    expect(Object.keys(rules)).toEqual(own);
  });

  it('reader: the names of an intake profile are the ones people see', async () => {
    const signature = newSignature();
    const body = JSON.parse(
      JSON.stringify(bodyWith('name of the unit', signature, alpha.key))
        .replace('"visitor"', '"alpha_unit"')
        .replaceAll('"fieldKey":"name"', '"fieldKey":"alpha_title"')
        .replaceAll('"fieldKey":"badge"', '"fieldKey":"alpha_class"'),
    );
    offerId = await plantOffer({
      tenantId,
      offeredBy: newId(),
      signatures: [signature],
      body,
      unfamiliar: [],
    });
    const answer = await app.call('staff.intakeProfiles.offer', { offerId }, owner.cookie);
    expect(answer.status, JSON.stringify(answer.data)).toBe(200);
    // The header is the name of a field in the neutral words, so nobody has to confirm it.
    expect(answer.data).toMatchObject({ template: alpha.key, readable: true, unfamiliar: [] });
  });
});
