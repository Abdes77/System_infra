// `loadTheme` (design part 4, 4.1): the live theme of the tenant's published version, never of a
// draft; null without a configuration or a theme; kept with the published input and read again
// after a publish or a rollback; each tenant its own.
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DraftOp, ThemeBody } from '../../src/index.ts';
import {
  applyDraftOps,
  getDraft,
  loadTheme,
  publish,
  resetLoaderCaches,
  rollback,
} from '../../src/server/index.ts';
import {
  docOf,
  publishFixtures,
  purgeTenants,
  type Tenant,
  tenantWith,
  userActor,
} from '../contract/helpers.ts';

async function publishOps(t: Tenant, ops: DraftOp[]): Promise<number> {
  const draft = await getDraft(t.db);
  if (!draft) throw new Error('not provisioned');
  const after = await applyDraftOps(t.db, userActor, { expectedRev: draft.rev, ops });
  const info = await publish(t.db, userActor, {
    baseVersion: after.baseVersion,
    expectedRev: after.rev,
    note: 'theme',
  });
  return info.version;
}
const addTheme = (id: string, body: ThemeBody): DraftOp => ({
  op: 'add',
  object: { id, kind: 'theme', key: `x_theme_${id.slice(-8)}`, body },
});

beforeAll(async () => {
  await publishFixtures('crm-template-v1');
  resetLoaderCaches();
});
afterAll(async () => {
  resetLoaderCaches();
  await purgeTenants();
});

describe('loadTheme', () => {
  it('is null for a tenant without a configuration and for one without a theme', async () => {
    expect(await loadTheme((await tenantWith(null)).tenantId)).toBeNull();
    expect(await loadTheme((await tenantWith(docOf('tenant-empty'))).tenantId)).toBeNull();
  });

  it('gives the published theme only, never the draft, and follows publish and rollback', async () => {
    const t = await tenantWith(docOf('tenant-empty'));
    const id = newId();
    const first: ThemeBody = { appName: 'First', colors: { primary: '#111111' } };
    const v2 = await publishOps(t, [addTheme(id, first)]);
    expect(await loadTheme(t.tenantId)).toEqual(first);

    // A draft change is not seen.
    const draft = await getDraft(t.db);
    if (!draft) throw new Error('no draft');
    await applyDraftOps(t.db, userActor, {
      expectedRev: draft.rev,
      ops: [{ op: 'update', id, body: { appName: 'Draft only' } }],
    });
    expect(await loadTheme(t.tenantId)).toEqual(first);

    // Its publish is.
    const open = await getDraft(t.db);
    if (!open) throw new Error('no draft');
    await publish(t.db, userActor, { baseVersion: open.baseVersion, expectedRev: open.rev });
    expect(await loadTheme(t.tenantId)).toEqual({ appName: 'Draft only' });

    // A rollback brings the old theme back.
    await rollback(t.db, userActor, { toVersion: v2 });
    expect(await loadTheme(t.tenantId)).toEqual(first);

    // The kept value cannot be changed by whoever holds it.
    const kept = (await loadTheme(t.tenantId)) as ThemeBody;
    expect(Object.isFrozen(kept)).toBe(true);
  });

  it("never gives another tenant's theme", async () => {
    const a = await tenantWith(docOf('tenant-empty'));
    const b = await tenantWith(docOf('tenant-empty'));
    await publishOps(a, [addTheme(newId(), { appName: 'Of A' })]);
    await publishOps(b, [addTheme(newId(), { appName: 'Of B' })]);
    expect(await loadTheme(a.tenantId)).toEqual({ appName: 'Of A' });
    expect(await loadTheme(b.tenantId)).toEqual({ appName: 'Of B' });
  });
});
